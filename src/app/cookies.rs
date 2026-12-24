//! «Настройки → Данные → Cookie»: скопировать вход на сайт и вставить его, забрать
//! все входы из Firefox.
//!
//! Только по щелчку человека в настройках: сайтам команда
//! недоступна (у вкладок нет IPC). Настройки не открываются в окне инкогнито, поэтому
//! речь всегда о cookie обычных вкладок.

use wry::WebView;

use crate::{
    events::UserEvent,
    ipc::ToUi,
    storage::import::{self, Browser},
    system::clipboard,
    tabs::{
        WinId,
        cookies::{self, Cookie},
    },
};

/// Зачем читали cookie профиля.
#[derive(Debug)]
enum Job {
    Copy,
    /// После вставки: всё ли движок принял. `left` — сколько отбросили ещё до него.
    Check {
        wanted: Vec<Cookie>,
        left: usize,
    },
    /// После переноса из Firefox: то же, но про все сайты сразу.
    Moved {
        from: Browser,
        wanted: Vec<Cookie>,
    },
}

/// Входы, прочитанные из другого браузера (`UserEvent::CookiesFrom`).
#[derive(Debug)]
pub struct Read {
    pub win: WinId,
    from: Browser,
    found: Result<Vec<Cookie>, String>,
}

/// Ответ движка (`UserEvent::Cookies`).
#[derive(Debug)]
pub struct Answer {
    pub win: WinId,
    /// Пусто — нужны cookie всех сайтов.
    site: String,
    job: Job,
    found: anyhow::Result<Vec<Cookie>>,
}

impl super::App {
    /// Webview, через который видны cookie обычных вкладок, даже если все они спят.
    #[cfg(windows)]
    fn cookie_host(&mut self) -> anyhow::Result<&WebView> {
        self.extension_host()
    }

    /// На Linux интерфейс и вкладки — в одном окружении WebKitGTK.
    #[cfg(not(windows))]
    fn cookie_host(&mut self) -> anyhow::Result<&WebView> {
        Ok(&self.win().ui)
    }

    fn cookies_read(&mut self, site: String, job: Job) {
        let (win, events) = (self.cur, self.events.clone());
        let started = self.cookie_host().and_then(|host| {
            cookies::read(host, move |found| {
                let _ = events.send_event(UserEvent::Cookies(Answer {
                    win,
                    site,
                    job,
                    found,
                }));
            })
        });
        if let Err(err) = started {
            self.cookies_failed(&err);
        }
    }

    fn cookies_failed(&self, err: &anyhow::Error) {
        eprintln!("cookie сайта: {err:#}");
        self.cookies_say("Не получилось обратиться к cookie: перезапустите Bastion и повторите");
    }

    fn cookies_say(&self, text: &str) {
        self.send(&ToUi::CookiesDone { text });
    }

    pub(super) fn cookies_copy(&mut self, site: &str) {
        match cookies::site(site) {
            Some(site) => self.cookies_read(site, Job::Copy),
            None => self.cookies_say("Не похоже на адрес сайта"),
        }
    }

    pub(super) fn cookies_paste(&mut self, site: &str) {
        let Some(site) = cookies::site(site) else {
            self.cookies_say("Не похоже на адрес сайта");
            return;
        };
        let parsed = clipboard::read_text(&self.win().window, cookies::MAX_TEXT)
            .and_then(|text| cookies::parse(&text, &site));
        let Some(parsed) = parsed else {
            self.cookies_say("В буфере обмена нет cookie: сначала скопируйте их");
            return;
        };
        if parsed.cookies.is_empty() {
            self.cookies_say(&if parsed.foreign > 0 {
                format!("В буфере cookie другого сайта, не {site}")
            } else {
                "Эти cookie уже просрочены: скопируйте их заново".to_owned()
            });
            return;
        }
        let written = self
            .cookie_host()
            .and_then(|host| cookies::write(host, &parsed.cookies));
        match written {
            Ok(()) => self.cookies_read(
                site,
                Job::Check {
                    wanted: parsed.cookies,
                    left: parsed.foreign + parsed.skipped,
                },
            ),
            Err(err) => self.cookies_failed(&err),
        }
    }

    /// Базу Firefox читаем в фоне, чтобы окно не подвисало.
    pub(super) fn cookies_from(&self, from: Browser) {
        let (win, paths, events) = (self.cur, self.paths.clone(), self.events.clone());
        std::thread::spawn(move || {
            let found = import::cookies(from, &paths).map_err(|e| format!("{e:#}"));
            let _ = events.send_event(UserEvent::CookiesFrom(Read { win, from, found }));
        });
    }

    pub(super) fn on_cookies_from(&mut self, read: Read) {
        let from = read.from;
        let wanted = match read.found {
            Ok(wanted) if wanted.is_empty() => {
                self.cookies_say(&format!("В {} нет сохранённых входов", from.from()));
                return;
            }
            Ok(wanted) => wanted,
            Err(err) => {
                self.cookies_say(&format!("Не получилось: {err}"));
                return;
            }
        };
        let written = self
            .cookie_host()
            .and_then(|host| cookies::write(host, &wanted));
        match written {
            Ok(()) => self.cookies_read(String::new(), Job::Moved { from, wanted }),
            Err(err) => self.cookies_failed(&err),
        }
    }

    pub(super) fn on_cookies(&mut self, answer: Answer) {
        let Answer {
            site, job, found, ..
        } = answer;
        let found = match found {
            Ok(found) if site.is_empty() => found,
            Ok(found) => cookies::of_site(found, &site),
            Err(err) => {
                self.cookies_failed(&err);
                return;
            }
        };
        match job {
            Job::Copy if found.is_empty() => {
                self.cookies_say(&format!("У {site} нет cookie: сначала войдите на сайт"));
            }
            Job::Copy => {
                let text = cookies::to_text(&found);
                let minutes = clipboard::CLEAR_COOKIES_AFTER.as_secs() / 60;
                let copied = clipboard::copy_secret_for(
                    &self.win().window,
                    &text,
                    clipboard::CLEAR_COOKIES_AFTER,
                );
                self.cookies_say(&if copied {
                    format!(
                        "Cookie {site} скопированы: {}. Буфер очистится через {minutes} мин",
                        found.len()
                    )
                } else {
                    "Не удалось скопировать cookie".to_owned()
                });
            }
            Job::Moved { from, wanted } => {
                let stored = cookies::stored(&wanted, &found);
                self.cookies_say(&if stored == 0 {
                    format!("Bastion не смог перенести входы из {}", from.from())
                } else {
                    format!(
                        "Готово: из {} перенесены cookie: {stored} из {}, сайтов: {}. Обновите открытые страницы",
                        from.from(),
                        wanted.len(),
                        cookies::sites(&wanted),
                    )
                });
            }
            Job::Check { wanted, left } => {
                let stored = cookies::stored(&wanted, &found);
                let all = wanted.len() + left;
                self.cookies_say(&if stored == 0 {
                    format!("Bastion не смог вставить cookie {site}")
                } else if stored == all {
                    format!("Cookie {site} вставлены: {stored}. Обновите страницу сайта")
                } else {
                    format!("Cookie {site} вставлены: {stored} из {all}. Обновите страницу сайта")
                });
            }
        }
    }
}
