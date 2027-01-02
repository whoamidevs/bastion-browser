//! Забывать сайты и менять личность (см. `tabs::forget`).
//!
//! «Забывать после закрытия»: пока сайт открыт хоть в одной вкладке, он работает как
//! обычно; закрыли последнюю — через несколько секунд стираем его cookie и данные. Ушли с
//! сайта в той же вкладке — ждём дольше: он мог отправить на чужую страницу входа. Список
//! того, что ещё предстоит забыть, лежит на диске: закрыли Bastion раньше — доделаем при
//! следующем запуске. Инкогнито сюда не попадает, оно и так ничего не хранит.

use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    time::{Duration, Instant},
};

use wry::WebView;

use super::App;
use crate::{
    adblock::domain,
    events::UserEvent,
    ipc::ToUi,
    tabs::{
        TabId,
        forget::{self, Which},
        shield,
    },
};

const FILE: &str = "forget.json";
/// Столько сайт ещё помним после закрытия: вкладку можно вернуть Ctrl+Shift+T.
const GRACE: Duration = Duration::from_secs(20);
/// Столько сайт помним, если вкладка ушла с него дальше и ещё открыта.
const LEFT: Duration = Duration::from_secs(10 * 60);
/// Сколько имён из истории берём, когда стираем всё (Windows: своего списка у движка нет).
const RECENT: usize = 600;

#[derive(Debug, Default)]
pub(super) struct State {
    /// Сайты, открытые с тех пор, как их забывали: основное имя → имена, где были.
    seen: BTreeMap<String, BTreeSet<String>>,
    /// Закрыты, ждут [`GRACE`].
    closed: HashMap<String, Instant>,
    /// Где вкладка была недавно: сайт → когда его там видели в последний раз.
    trails: HashMap<TabId, HashMap<String, Instant>>,
    /// Проверка по истечении [`GRACE`] уже заказана.
    waking: bool,
    dirty: bool,
}

/// Имя сервера (с портом, если он особый) и сайт страницы; свои страницы, localhost и IP — `None`.
fn names(url: &str) -> Option<(String, String)> {
    let url = url::Url::parse(url).ok()?;
    let (url::Host::Domain(host), "http" | "https") = (url.host()?, url.scheme()) else {
        return None;
    };
    let host = host.trim_end_matches('.').to_ascii_lowercase();
    if !host.contains('.') {
        return None;
    }
    let site = domain::site(&host).to_owned();
    // У сайта на особом порту хранилище своё.
    let host = match url.port() {
        Some(port) => format!("{host}:{port}"),
        None => host,
    };
    Some((host, site))
}

impl State {
    /// Во вкладке открыт `url`.
    fn see(&mut self, url: &str) {
        if let Some((host, site)) = names(url) {
            self.closed.remove(&site);
            self.dirty |= self.seen.entry(site).or_default().insert(host);
        }
    }

    /// Во вкладке `id` сейчас сайт `site`.
    fn stay(&mut self, id: TabId, site: &str, now: Instant) {
        let trail = self.trails.entry(id).or_default();
        trail.retain(|_, at| now.duration_since(*at) < LEFT);
        trail.insert(site.to_owned(), now);
    }

    /// Сайты, на которых открытые вкладки `tabs` стоят или были недавно.
    fn open(&mut self, tabs: &BTreeSet<TabId>, now: Instant) -> BTreeSet<String> {
        self.trails.retain(|id, _| tabs.contains(id));
        self.trails
            .values()
            .flatten()
            .filter(|(_, at)| now.duration_since(**at) < LEFT)
            .map(|(site, _)| site.clone())
            .collect()
    }

    /// Какие сайты пора забыть: нигде не открыты дольше [`GRACE`] и не в исключениях.
    fn due(
        &mut self,
        open: &BTreeSet<String>,
        kept: &BTreeSet<String>,
        now: Instant,
    ) -> BTreeMap<String, BTreeSet<String>> {
        let before = self.seen.len();
        self.seen
            .retain(|site, _| open.contains(site) || !kept.contains(site));
        self.dirty |= self.seen.len() != before;
        self.closed.retain(|site, _| !open.contains(site));
        let mut due = BTreeMap::new();
        for site in self.seen.keys().filter(|site| !open.contains(*site)) {
            let since = *self.closed.entry(site.clone()).or_insert(now);
            if now.duration_since(since) >= GRACE {
                due.insert(site.clone(), BTreeSet::new());
            }
        }
        for (site, hosts) in &mut due {
            *hosts = self.seen.remove(site).unwrap_or_default();
            self.closed.remove(site);
            self.dirty = true;
        }
        due
    }
}

impl App {
    fn forgetting(&self) -> bool {
        self.settings.shield && self.settings.shield_forget
    }

    /// При запуске: что не успели забыть в прошлый раз.
    pub(super) fn forget_load(&mut self) {
        if self.forgetting() {
            self.forget.seen =
                crate::storage::read_json(&self.paths.root.join(FILE)).unwrap_or_default();
        }
    }

    /// Во вкладке открылась страница.
    pub(super) fn forget_seen(&mut self, id: TabId) {
        if self.forgetting() && self.tabs.get(id).is_some_and(|tab| !tab.private) {
            self.forget_tick();
        }
    }

    /// Сайты, которые не забываем: исключения и мини-приложения, открытые сбоку.
    fn remembered(&self) -> BTreeSet<String> {
        let listed = self
            .settings
            .shield_remember
            .iter()
            .map(|site| domain::site(site).to_owned());
        let apps = self
            .web_apps
            .live
            .iter()
            .filter_map(|app| names(&app.url).map(|(_, site)| site));
        listed.chain(apps).collect()
    }

    /// Webview обычных вкладок: через него видны их cookie и хранилища.
    pub(super) fn forget_host(&mut self) -> anyhow::Result<&WebView> {
        let live = self
            .tabs
            .iter()
            .find(|tab| !tab.private && tab.webview.is_some())
            .map(|tab| tab.id);
        self.cookie_view(live)
    }

    /// Подошёл срок закрытых сайтов.
    pub(super) fn forget_due(&mut self) {
        self.forget.waking = false;
        self.forget_tick();
    }

    /// Вкладка закрылась, ушла на другую страницу или прошёл тик: сайты, закрытые давно, —
    /// забыть.
    pub(super) fn forget_tick(&mut self) {
        if self.forgetting() {
            let now = Instant::now();
            let mut tabs = BTreeSet::new();
            for tab in self.tabs.iter().filter(|tab| !tab.private) {
                tabs.insert(tab.id);
                self.forget.see(&tab.url);
                if let Some((_, site)) = names(&tab.url) {
                    self.forget.stay(tab.id, &site, now);
                }
            }
            let open = self.forget.open(&tabs, now);
            let kept = self.remembered();
            let due = self.forget.due(&open, &kept, now);
            if !self.forget.closed.is_empty() && !self.forget.waking {
                self.forget.waking = true;
                let events = self.events.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(GRACE + Duration::from_millis(500));
                    let _ = events.send_event(UserEvent::Forget);
                });
            }
            if !due.is_empty() {
                let hosts: BTreeSet<String> = due.values().flatten().cloned().collect();
                let which = Which::Only(due.into_keys().collect());
                let started = self
                    .forget_host()
                    .and_then(|host| forget::forget(host, which, hosts, || ()));
                if let Err(err) = started {
                    eprintln!("сайты не забыты: {err:#}");
                }
            }
        } else if !self.forget.seen.is_empty() {
            // Выключили: что было открыто, больше не наше дело.
            self.forget = State {
                dirty: true,
                waking: self.forget.waking,
                ..State::default()
            };
        }
        if std::mem::take(&mut self.forget.dirty) {
            let path = self.paths.root.join(FILE);
            let saved = if self.forget.seen.is_empty() {
                std::fs::remove_file(&path).or_else(|err| {
                    (err.kind() == std::io::ErrorKind::NotFound)
                        .then_some(())
                        .ok_or(err)
                })
            } else {
                crate::storage::write_json(&path, &self.forget.seen).map_err(std::io::Error::other)
            };
            if let Err(err) = saved {
                eprintln!("список сайтов, которые надо забыть, не сохранён: {err}");
            }
        }
    }

    /// «Не забывать этот сайт»: в исключения или из них.
    pub(super) fn remember_site(&mut self, site: &str, on: bool) {
        let mut list = self.settings.shield_remember.clone();
        if on {
            let Some(site) = crate::tabs::sleep::site(site) else {
                self.send(&ToUi::Toast {
                    text: "Это не похоже на адрес сайта",
                });
                return;
            };
            list.push(site);
            list = crate::tabs::sleep::clean_sites(&list);
        } else {
            list.retain(|s| s != site);
        }
        if list != self.settings.shield_remember {
            self.settings.shield_remember = list;
            self.persist_settings();
            self.push_shield();
        }
    }

    /// «Сменить личность»: сайты видят другой отпечаток, а с `data` — и человека, которого
    /// никогда не видели: их cookie и данные стёрты.
    pub(super) fn new_face(&mut self, data: bool) {
        shield::new_seed();
        self.reapply_identity();
        if crate::net::tor_on() {
            self.net.new_circuit();
        }
        if !data {
            self.face_changed(false);
            return;
        }
        let hosts: BTreeSet<String> = self
            .history
            .visited("", 0, u64::MAX, 0)
            .into_iter()
            .map(|entry| entry.url.as_str())
            .chain(self.tabs.iter().map(|tab| tab.url.as_str()))
            .filter_map(|url| names(url).map(|(host, _)| host))
            .fold((BTreeSet::new(), 0), |(mut set, mut n), host| {
                if n < RECENT && set.insert(host) {
                    n += 1;
                }
                (set, n)
            })
            .0;
        let which = Which::Except(self.remembered());
        let events = self.events.clone();
        let started = self.forget_host().and_then(|host| {
            forget::forget(host, which, hosts, move || {
                let _ = events.send_event(UserEvent::NewFace);
            })
        });
        match started {
            Ok(()) => self.send(&ToUi::Toast {
                text: "Меняю личность: стираю данные сайтов",
            }),
            Err(err) => {
                eprintln!("личность сменилась без данных сайтов: {err:#}");
                self.send(&ToUi::Toast {
                    text: "Отпечаток сменился, а данные сайтов стереть не получилось",
                });
                self.reload_faces();
            }
        }
    }

    pub(super) fn face_changed(&mut self, data: bool) {
        if data {
            self.forget.seen.clear();
            self.forget.closed.clear();
            self.forget.dirty = true;
        }
        self.reload_faces();
        self.send(&ToUi::Toast {
            text: if data {
                "Личность сменилась: для сайтов вы новый человек"
            } else {
                "Отпечаток сменился, входы на сайты остались"
            },
        });
    }

    /// Открытые страницы помнят прежний отпечаток: обновляем их.
    fn reload_faces(&self) {
        for webview in self.tabs.iter().filter_map(|tab| tab.webview.as_ref()) {
            let _ = webview.reload();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(sites: &[&str]) -> BTreeSet<String> {
        sites.iter().map(|s| (*s).to_owned()).collect()
    }

    #[test]
    fn forgets_only_closed_and_not_kept() {
        let mut state = State::default();
        for url in [
            "https://www.news.example/a",
            "https://m.news.example/b",
            "https://bank.example/",
            "https://open.example/",
            "http://m.news.example:8080/",
            "bastion://settings",
            "http://localhost:3000/",
            "http://192.168.0.1/",
        ] {
            state.see(url);
        }
        assert_eq!(state.seen.len(), 3);
        let (open, kept) = (set(&["open.example"]), set(&["bank.example"]));
        let start = Instant::now();
        // Только что закрыли — вкладку ещё можно вернуть.
        assert!(state.due(&open, &kept, start).is_empty());
        assert!(!state.seen.contains_key("bank.example"));
        let due = state.due(&open, &kept, start + GRACE);
        assert_eq!(due.len(), 1);
        assert_eq!(
            due.get("news.example"),
            Some(&set(&[
                "www.news.example",
                "m.news.example",
                "m.news.example:8080"
            ]))
        );
        assert!(state.due(&open, &kept, start + GRACE * 3).is_empty());
        assert_eq!(state.seen.len(), 1);
    }

    /// Вход через чужую страницу: сайт, который туда отправил, ещё нужен.
    #[test]
    fn site_left_in_the_same_tab_waits_longer() {
        let mut state = State::default();
        let start = Instant::now();
        state.stay(1, "shop.example", start);
        state.stay(1, "login.example", start + GRACE);
        state.stay(2, "news.example", start);
        let tabs = |ids: &[TabId]| ids.iter().copied().collect::<BTreeSet<_>>();
        assert_eq!(state.open(&tabs(&[1, 2]), start + GRACE).len(), 3);
        // Вторую вкладку закрыли: её сайт закрыт сразу.
        assert_eq!(
            state.open(&tabs(&[1]), start + GRACE),
            set(&["login.example", "shop.example"])
        );
        state.stay(1, "login.example", start + LEFT);
        assert_eq!(
            state.open(&tabs(&[1]), start + LEFT),
            set(&["login.example"])
        );
    }

    #[test]
    fn reopened_site_waits_again() {
        let mut state = State::default();
        state.see("https://a.example/");
        let (none, start) = (BTreeSet::new(), Instant::now());
        assert!(state.due(&none, &none, start).is_empty());
        state.see("https://a.example/again");
        assert!(
            state
                .due(&set(&["a.example"]), &none, start + GRACE)
                .is_empty()
        );
        assert!(state.due(&none, &none, start + GRACE * 2).is_empty());
        assert_eq!(state.due(&none, &none, start + GRACE * 3).len(), 1);
    }
}
