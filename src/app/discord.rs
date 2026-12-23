//! Что из открытого попадает в статус Discord (см. `crate::discord`).

use super::App;
use crate::{
    discord::{self, Activity, Show, State, Wanted},
    ipc::ToUi,
    settings::Settings,
};

/// Строка, когда сайт не показываем: так просили, его нет или это окно инкогнито.
const BROWSING: &str = "Сёрфит в интернете";

impl App {
    /// Приводит статус к настройкам и активной вкладке. Зовётся после каждого события:
    /// вкладку, адрес, заголовок и окно меняют десятки мест, а без перемен это дёшево.
    pub(super) fn sync_discord(&mut self) {
        let wanted = self
            .settings
            .discord
            .then(|| discord::app_id(&self.settings.discord_app_id))
            .flatten()
            .map(|id| Wanted {
                app_id: id.to_string(),
                activity: self.discord_activity(),
            });
        self.discord.set(wanted, &self.events);
    }

    fn discord_activity(&self) -> Activity {
        let win = self.known(self.last_win);
        let page = self
            .tabs
            .active_tab(win)
            .filter(|t| !t.private && !self.tabs.is_private_window(win))
            .map(|t| (t.url.as_str(), t.title.as_str()));
        let (details, state) = lines(&self.settings, page);
        Activity {
            details,
            state,
            start: self.settings.discord_time.then_some(self.launched_at),
        }
    }

    pub(super) fn on_discord(&mut self, state: State) {
        self.discord_state = state;
        self.push_discord();
    }

    pub(super) fn push_discord(&self) {
        let own = &self.settings.discord_app_id;
        let state = if !self.settings.discord {
            &State::Off
        } else if discord::app_id(own).is_none() {
            &State::NoId
        } else {
            &self.discord_state
        };
        self.send(&ToUi::Discord {
            status: state,
            builtin: discord::app_id("").is_some(),
        });
    }
}

/// Строки статуса. `page` — адрес и заголовок; в окне инкогнито его нет.
fn lines(settings: &Settings, page: Option<(&str, &str)>) -> (String, Option<String>) {
    let plain = || (BROWSING.to_string(), None);
    let site = || page.and_then(|(url, _)| discord::site(url));
    match settings.discord_show {
        Show::App => plain(),
        Show::Text => discord::line(&settings.discord_text).map_or_else(plain, |t| (t, None)),
        Show::Site => site().map_or_else(plain, |s| (s, None)),
        Show::Page => {
            let (Some((url, title)), Some(site)) = (page, site()) else {
                return plain();
            };
            // В заголовке страницы поиска — сам запрос, а его показывать не просили.
            let title = discord::line(title)
                .filter(|t| *t != site && settings.query(url).is_none() && !is_ai_mode(url));
            match title {
                Some(title) => (title, Some(site)),
                None => (site, None),
            }
        }
    }
}

/// Google AI Mode во вкладке: `Settings::query` его поиском не считает, но в заголовке тоже запрос.
fn is_ai_mode(url: &str) -> bool {
    url::Url::parse(url).is_ok_and(|u| {
        u.path() == "/search" && u.query_pairs().any(|(k, v)| k == "udm" && v == "50")
    })
}

#[cfg(test)]
#[allow(clippy::field_reassign_with_default)]
mod tests {
    use super::*;

    fn shown(show: Show, page: Option<(&str, &str)>) -> (String, Option<String>) {
        let mut settings = Settings::default();
        settings.discord_show = show;
        settings.discord_text = "Пишу курсовую".into();
        lines(&settings, page)
    }

    #[test]
    fn each_choice() {
        let page = Some(("https://www.youtube.com/watch?v=1", "Котики - YouTube"));
        let one = |s: &str| (s.to_string(), None);
        assert_eq!(shown(Show::App, page), one(BROWSING));
        assert_eq!(shown(Show::Text, page), one("Пишу курсовую"));
        assert_eq!(shown(Show::Site, page), one("youtube.com"));
        let full = ("Котики - YouTube".into(), Some("youtube.com".into()));
        assert_eq!(shown(Show::Page, page), full);
        // Инкогнито, свои страницы, домашняя сеть.
        for page in [
            None,
            Some(("bastion://settings", "Настройки")),
            Some(("http://192.168.0.1/", "Роутер")),
        ] {
            assert_eq!(shown(Show::Site, page), one(BROWSING));
            assert_eq!(shown(Show::Page, page), one(BROWSING));
        }
    }

    #[test]
    fn search_queries_stay_private() {
        for (url, site) in [
            ("https://duckduckgo.com/?q=secret", "duckduckgo.com"),
            ("https://www.google.com/search?q=secret", "google.com"),
            (
                "https://www.google.com/search?udm=50&q=secret",
                "google.com",
            ),
            ("https://ya.ru/search/?text=secret", "ya.ru"),
        ] {
            let got = shown(Show::Page, Some((url, "secret — поиск")));
            assert_eq!(got, (site.to_string(), None), "{url}");
        }
    }
}
