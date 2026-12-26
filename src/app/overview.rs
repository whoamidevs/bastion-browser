//! Обзор вкладок (`ui/overview.js`): все вкладки окна сеткой с картинками страниц.
//! Сетку рисует интерфейс, здесь — когда снимать страницы и какие картинки ему отдать
//! (сами картинки — `tabs::thumbs`).

use super::App;
use crate::{
    ipc::ToUi,
    tabs::{
        TabId, WinId,
        thumbs::{self, Event},
    },
    ui::hotkeys::{self, OverviewKey},
};

impl App {
    fn overview_flag(&self, key: &str) -> bool {
        self.settings
            .appearance
            .get(key)
            .and_then(serde_json::Value::as_bool)
            != Some(false)
    }

    /// Обзор включён, и карточки — с картинками страниц («Настройки → Раскладка → Обзор
    /// вкладок»). Нет — страницы не снимаются вовсе.
    fn thumbs_on(&self) -> bool {
        self.overview_flag("overview") && self.overview_flag("overviewShots")
    }

    /// Настройки поменяли: сочетание клавиш — перехватчикам, лишние картинки — прочь.
    pub(super) fn sync_overview_setting(&self) {
        let key = self
            .settings
            .appearance
            .get("overviewKey")
            .and_then(serde_json::Value::as_str)
            .map_or_else(OverviewKey::default, OverviewKey::parse);
        hotkeys::set_overview_key(self.overview_flag("overview").then_some(key));
        if !self.thumbs_on() {
            thumbs::retain(|_| false);
        }
    }

    /// Обзор открыли или закрыли. `open` приходит раньше, чем окно закроет страницу.
    pub(super) fn set_overview(&mut self, open: bool) {
        self.win_mut().overview = open;
        if !open || !self.thumbs_on() {
            return;
        }
        // На Windows страницу под окном и так снимают (`tabs::snapshot`): её картинка —
        // из того же снимка (`thumbs_from_snapshot`).
        #[cfg(not(windows))]
        if let Some(id) = self.active() {
            self.take_thumb(id);
        }
        self.push_thumbs();
    }

    /// Картинки вкладок окна — открытому обзору.
    fn push_thumbs(&self) {
        let items = self
            .tabs
            .in_window(self.cur)
            .filter_map(|t| thumbs::view(t.id, &t.url))
            .collect();
        self.send(&ToUi::Thumbs { items });
    }

    /// Страницу загрузили или на вкладку перешли: снять, когда дорисуется.
    pub(super) fn thumb_soon(&self, id: TabId) {
        if self.thumbs_on() && self.tabs.is_shown(id) {
            thumbs::later(id, &self.events);
        }
    }

    pub(super) fn on_thumb(&mut self, event: Event) {
        match event {
            Event::Due(id) => {
                if self.thumbs_on()
                    && self
                        .tabs
                        .get(id)
                        .is_some_and(|t| !t.loading && thumbs::wants(id, &t.url))
                {
                    self.take_thumb(id);
                }
            }
            Event::Taken { tab, url, jpeg } => {
                // Пока снимали, вкладку закрыли, увели на другой сайт или картинки выключили.
                let Some(jpeg) = jpeg.filter(|_| self.thumbs_on()) else {
                    return;
                };
                let Some((win, now)) = self.tabs.get(tab).map(|t| (t.win, t.url.clone())) else {
                    return;
                };
                if !thumbs::same_site(&url, &now) {
                    return;
                }
                thumbs::put(tab, url, jpeg);
                if self.wins.iter().any(|w| w.id == win && w.overview) {
                    self.enter(win);
                    self.push_thumbs();
                }
            }
        }
    }

    /// Снять страницу, если она сейчас на экране: спрятанную движок не рисует.
    fn take_thumb(&self, id: TabId) {
        let Some(tab) = self.tabs.get(id) else {
            return;
        };
        let visible = self
            .wins
            .iter()
            .any(|w| w.id == tab.win && w.shown && !w.minimized && !w.covered());
        if let Some(webview) = &tab.webview
            && visible
            && self.tabs.is_shown(id)
            && !tab.is_waking()
        {
            thumbs::capture(webview, id, tab.url.clone(), &self.events);
        }
    }

    /// Раз в тик: страница окна впереди давно на экране — обновить её картинку. Видео на весь
    /// экран не трогаем. Заодно — забыть картинки закрытых вкладок.
    pub(super) fn thumbs_tick(&self) {
        if !self.thumbs_on() {
            return;
        }
        thumbs::retain(|id| self.tabs.get(id).is_some());
        let front: Vec<WinId> = self
            .wins
            .iter()
            .filter(|w| w.window.is_focused() && !w.fullscreen.is_on())
            .map(|w| w.id)
            .collect();
        for tab in self.tabs.iter() {
            if front.contains(&tab.win)
                && self.tabs.is_shown(tab.id)
                && !tab.loading
                && thumbs::is_stale(tab.id, &tab.url)
            {
                self.take_thumb(tab.id);
            }
        }
    }

    /// Под обзором сняли страницу целиком: из этого же снимка — её свежая картинка.
    #[cfg(windows)]
    pub(super) fn thumbs_from_snapshot(&self, event: &crate::tabs::snapshot::Event) {
        if !self.win().overview || !self.thumbs_on() {
            return;
        }
        if let Some((id, image)) = self.win().snapshot.picture(event)
            && let Some(tab) = self.tabs.get(id)
        {
            thumbs::shrink(id, tab.url.clone(), image, &self.events);
        }
    }
}
