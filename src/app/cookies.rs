//! «Настройки → Данные → Cookie»: скопировать вход на сайт, вставить его или удалить,
//! забрать все входы из Firefox. Удаляет и кнопка в окошках замка и щита — у сайта
//! активной вкладки.
//!
//! Только по щелчку человека: сайтам команда недоступна (у вкладок нет IPC). Настройки
//! не открываются в окне инкогнито, поэтому там речь всегда о cookie обычных вкладок;
//! кнопка в окошке берёт cookie самой вкладки, так что в инкогнито удаляет только их.

use std::time::Duration;

use anyhow::Context;
use wry::WebView;

use crate::{
    events::UserEvent,
    ipc::ToUi,
    storage::import::{self, Browser},
    system::clipboard,
    tabs::{
        TabId, WinId,
        cookies::{self, Cookie},
    },
};

/// Сколько ждём, пока движок удалит cookie: 15 раз по 100 мс.
const GONE_TRIES: u32 = 15;
const GONE_WAIT: Duration = Duration::from_millis(100);

/// Зачем читали cookie профиля.
#[derive(Debug)]
enum Job {
    Copy,
    /// После вставки: всё ли движок принял. `left` — сколько отбросили ещё до него.
    Check {
        wanted: Vec<Cookie>,
        left: usize,
    },
    /// `tab` — удаляем из окошка этой вкладки, а не из настроек.
    Delete {
        tab: Option<TabId>,
    },
    /// После удаления: всё ли движок убрал. WebView2 удаляет не сразу и первым чтением
    /// отдаёт ещё старые cookie, поэтому перечитываем до `tries` раз.
    Gone {
        had: Vec<Cookie>,
        tab: Option<TabId>,
        tries: u32,
    },
    /// Пауза перед новым чтением прошла (`found` пуст).
    Again {
        had: Vec<Cookie>,
        tab: Option<TabId>,
        tries: u32,
    },
    /// После переноса из Firefox: то же, но про все сайты сразу.
    Moved {
        from: Browser,
        wanted: Vec<Cookie>,
    },
}

impl Job {
    fn tab(&self) -> Option<TabId> {
        match self {
            Self::Delete { tab } | Self::Gone { tab, .. } | Self::Again { tab, .. } => *tab,
            Self::Copy | Self::Check { .. } | Self::Moved { .. } => None,
        }
    }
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

    /// Webview, чьи cookie нужны: самой вкладки (у инкогнито они свои) или общие.
    pub(super) fn cookie_view(&mut self, tab: Option<TabId>) -> anyhow::Result<&WebView> {
        let Some(id) = tab else {
            return self.cookie_host();
        };
        self.tabs
            .get(id)
            .and_then(|tab| tab.webview.as_ref())
            .context("вкладка уже закрыта или спит")
    }

    fn cookies_read(&mut self, site: String, job: Job) {
        let (win, events, tab) = (self.cur, self.events.clone(), job.tab());
        let started = self.cookie_view(tab).and_then(|host| {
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
            self.cookies_failed(&err, tab);
        }
    }

    fn cookies_failed(&self, err: &anyhow::Error, tab: Option<TabId>) {
        eprintln!("cookie сайта: {err:#}");
        if tab.is_some() {
            self.send(&ToUi::Toast {
                text: "Не получилось удалить cookie",
            });
        } else {
            self.cookies_say(
                "Не получилось обратиться к cookie: перезапустите Bastion и повторите",
            );
        }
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
            Err(err) => self.cookies_failed(&err, None),
        }
    }

    pub(super) fn cookies_delete(&mut self, site: &str) {
        match cookies::site(site) {
            Some(site) => self.cookies_read(site, Job::Delete { tab: None }),
            None => self.cookies_say("Не похоже на адрес сайта"),
        }
    }

    pub(super) fn cookies_delete_here(&mut self) {
        let here = self
            .active_tab()
            .and_then(|tab| Some((tab.id, cookies::site(&tab.url)?)));
        match here {
            Some((id, site)) => self.cookies_read(site, Job::Delete { tab: Some(id) }),
            None => self.send(&ToUi::Toast {
                text: "У этой страницы нет cookie",
            }),
        }
    }

    /// Итог удаления: в настройках — строкой под кнопками, из окошка — в строке адреса.
    fn cookies_deleted(&mut self, site: &str, tab: Option<TabId>, had: usize, left: usize) {
        let Some(id) = tab else {
            self.cookies_say(&if had == 0 {
                format!("У {site} нет cookie")
            } else if left == 0 {
                format!("Cookie {site} удалены: {had}. Обновите страницу сайта")
            } else {
                format!("Cookie {site} удалены не все: осталось {left} из {had}")
            });
            return;
        };
        self.send(&ToUi::Toast {
            text: &if had == 0 {
                "У сайта нет cookie".to_owned()
            } else if left == 0 {
                format!("Cookie удалены: {had}")
            } else {
                format!("Удалены не все cookie: осталось {left}")
            },
        });
        // Открытая страница ещё считает, что вход есть.
        if had > left {
            self.reload_tab(id);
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
            Err(err) => self.cookies_failed(&err, None),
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
                self.cookies_failed(&err, job.tab());
                return;
            }
        };
        match job {
            Job::Delete { tab } if found.is_empty() => self.cookies_deleted(&site, tab, 0, 0),
            Job::Delete { tab } => {
                let removed = self
                    .cookie_view(tab)
                    .and_then(|host| cookies::remove(host, &found));
                match removed {
                    Ok(()) => self.cookies_read(
                        site,
                        Job::Gone {
                            had: found,
                            tab,
                            tries: GONE_TRIES,
                        },
                    ),
                    Err(err) => self.cookies_failed(&err, tab),
                }
            }
            // Открытая страница могла тут же поставить новые: считаем только прежние.
            Job::Gone { had, tab, tries } => {
                let left = cookies::stored(&had, &found);
                if left > 0 && tries > 0 {
                    let (win, events) = (self.cur, self.events.clone());
                    std::thread::spawn(move || {
                        std::thread::sleep(GONE_WAIT);
                        let _ = events.send_event(UserEvent::Cookies(Answer {
                            win,
                            site,
                            job: Job::Again {
                                had,
                                tab,
                                tries: tries - 1,
                            },
                            found: Ok(Vec::new()),
                        }));
                    });
                    return;
                }
                self.cookies_deleted(&site, tab, had.len(), left);
            }
            Job::Again { had, tab, tries } => {
                self.cookies_read(site, Job::Gone { had, tab, tries });
            }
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
