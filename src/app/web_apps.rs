//! Мини-приложения в панели рядом со страницей: открыть, спрятать, усыпить.
//! Список и живые страницы — в `crate::web_apps`, разметка панели — в ui/webapps.js.

use std::time::{Duration, Instant};

use anyhow::Result;
use wry::Rect;

use super::{App, display_title};
use crate::{
    events::{TICK, UserEvent},
    ipc::{ToUi, WebAppsView},
    tabs::{
        TabId, WinId,
        fullscreen::Owner,
        script,
        sleep::{self, PageState},
        sound::{self, Heard},
        webview::{self as tab_webview, TabSpec},
    },
    web_apps::{self, Idle, Live},
};

impl App {
    /// Открыть приложение `url` из списка или (`None`) закрыть панель. Закрытое
    /// приложение остаётся загруженным, пока не уснёт: музыка играет дальше.
    pub(super) fn web_app_open(&mut self, url: Option<&str>) -> Result<()> {
        let Some(url) = url else {
            self.web_apps_hide();
            return Ok(());
        };
        // Приложения живут в обычном профиле, а окно инкогнито ничего из него не берёт.
        if self.win().private {
            self.send(&ToUi::Toast {
                text: "В окне инкогнито нет мини-приложений",
            });
            return Ok(());
        }
        let known = web_apps::address(url)
            .filter(|url| self.settings.web_apps.iter().any(|app| app.url == *url));
        let Some(url) = known.filter(|_| self.settings.web_apps_on) else {
            return Ok(());
        };
        self.web_apps_move(self.cur);
        let id = match self.web_apps.by_url(&url) {
            Some(id) => id,
            None => self.web_app_load(url)?,
        };
        if self.web_apps.open != Some(id) {
            self.web_apps_hide();
            self.web_apps.open = Some(id);
        }
        if let Some(app) = self.web_apps.get_mut(id) {
            app.idle.shown();
        }
        self.web_apps_sync_memory();
        self.apply_layout();
        self.sync_holes();
        Ok(())
    }

    fn web_app_load(&mut self, url: String) -> Result<TabId> {
        let id = web_apps::next_id();
        let look = self.look();
        let at = self.wins.iter().position(|w| w.id == self.cur).unwrap_or(0);
        let webview = tab_webview::build_tab(
            &self.wins[at].window,
            &mut self.context,
            &self.events,
            TabSpec {
                id,
                url: &url,
                bounds: self.wins[at].web_apps_rect.unwrap_or_default(),
                // Покажет раскладка, когда панель выедет.
                visible: false,
                focus: false,
                look,
                ai: false,
                muted: false,
                zoom: 1.0,
                private: false,
            },
        )?;
        self.web_apps.live.push(Live {
            id,
            url,
            webview,
            idle: Idle::default(),
        });
        Ok(id)
    }

    /// Панель одна на все окна: открыли в другом — страницы переезжают туда живыми.
    fn web_apps_move(&mut self, to: WinId) {
        if self.web_apps_win == to {
            return;
        }
        self.web_apps_hide();
        self.web_apps_adopt(to);
    }

    /// Страницы приложений — в окно `to` (прежнее закрывается или панель открыли там).
    pub(super) fn web_apps_adopt(&mut self, to: WinId) {
        let Some(target) = self.wins.iter().position(|w| w.id == to) else {
            return;
        };
        let window = &self.wins[target].window;
        let lost: Vec<TabId> = self
            .web_apps
            .live
            .iter()
            .filter(|app| tab_webview::reparent(&app.webview, window).is_err())
            .map(|app| app.id)
            .collect();
        self.web_apps_win = to;
        for id in lost {
            self.web_app_drop(id);
        }
    }

    /// Прячет открытое приложение; страница живёт дальше.
    pub(super) fn web_apps_hide(&mut self) {
        let Some(id) = self.web_apps.open.take() else {
            return;
        };
        if let Some(app) = self.web_apps.get_mut(id) {
            app.idle.hidden(Instant::now());
            let _ = app.webview.set_visible(false);
        }
        self.web_apps_sync_memory();
        // Видео приложения на весь экран не должно остаться без приложения.
        let back = self.cur;
        self.enter(self.web_apps_win);
        if self.win().fullscreen.page == Some(Owner::WebApp(id)) {
            self.sync_fullscreen();
        }
        self.enter(back);
        // Его запрос разрешения подождёт следующего открытия.
        self.show_permission_ask();
    }

    /// Выгружает страницу приложения из памяти.
    fn web_app_drop(&mut self, id: TabId) {
        if self.web_apps.open == Some(id) {
            self.web_apps_hide();
        }
        let Some(at) = self.web_apps.live.iter().position(|app| app.id == id) else {
            return;
        };
        let app = self.web_apps.live.remove(at);
        self.permissions_tab_gone(id);
        crate::adblock::forget(id);
        // Идущая загрузка не обрывается: webview ждёт её конца спрятанным.
        if self.downloads.is_busy(id) {
            tab_webview::set_low_memory(&app.webview);
            self.parked.push((id, app.webview));
        }
    }

    pub(super) fn web_app_reload(&self) -> Result<()> {
        if let Some(app) = self.web_apps.shown() {
            app.webview.reload()?;
        }
        Ok(())
    }

    pub(super) fn web_app_back(&self) -> Result<()> {
        if let Some(app) = self.web_apps.shown() {
            app.webview.go_back()?;
        }
        Ok(())
    }

    /// Открытую страницу приложения — в обычную вкладку; в панели она выгружается,
    /// чтобы музыка не играла дважды.
    pub(super) fn web_app_pop_out(&mut self) {
        let Some((id, url)) = self.web_apps.shown().map(|app| {
            let now = app.webview.url().ok();
            let now = now.filter(|u| web_apps::address(u).is_some());
            (app.id, now.unwrap_or_else(|| app.url.clone()))
        }) else {
            return;
        };
        self.web_app_drop(id);
        let title = display_title(&url);
        let tab = self.tabs.add(self.cur, url, title, false, None);
        self.activate(tab);
    }

    /// Настройки сохранили: приложения выключили или убрали из списка — выгрузить их.
    pub(super) fn sync_web_apps(&mut self) {
        let on = self.settings.web_apps_on;
        let list = &self.settings.web_apps;
        let gone: Vec<TabId> = self
            .web_apps
            .live
            .iter()
            .filter(|app| !on || !list.iter().any(|a| a.url == app.url))
            .map(|app| app.id)
            .collect();
        if gone.is_empty() {
            return;
        }
        for id in gone {
            self.web_app_drop(id);
        }
        self.push_state();
    }

    // ---------- раскладка и память ----------

    /// Место приложения в окне. Под окнами интерфейса страница прячется, как вкладка.
    pub(super) fn web_app_bounds(&self) -> Option<Rect> {
        let win = self.win();
        win.web_apps_rect
            .filter(|_| !win.overlay || win.snapshot.holding())
    }

    pub(super) fn web_apps_sync_memory(&self) {
        let minimized = self
            .win_by(self.web_apps_win)
            .is_some_and(|win| win.minimized);
        self.web_apps.sync_memory(minimized);
    }

    /// Усыпляет спрятанные приложения, как фоновые вкладки: через то же время, кроме
    /// тех, где играет звук, идёт загрузка или остался недописанный текст, и кроме `keep`.
    pub(super) fn sleep_web_apps(&mut self, limit: Option<Duration>, keep: &[TabId]) {
        let now = Instant::now();
        // Страница не ответила за целый тик (зависла) — усыпляем без ответа.
        let stuck: Vec<TabId> = self
            .web_apps
            .live
            .iter()
            .filter(|app| app.idle.asked.is_some_and(|at| at.elapsed() >= TICK))
            .map(|app| app.id)
            .collect();
        for id in stuck {
            self.web_app_slept(id, false);
        }
        let Some(limit) = limit.filter(|_| self.settings.web_apps_sleep) else {
            return;
        };
        // Linux не говорит, чья загрузка: пока идёт хоть одна такая, не усыпляем.
        if self.downloads.busy_untracked() {
            return;
        }
        let mut dead = Vec::new();
        for app in &mut self.web_apps.live {
            if app.idle.asked.is_some()
                || keep.contains(&app.id)
                || !app.idle.may_sleep(limit, now)
                || tab_webview::is_playing_audio(&app.webview)
                || self.downloads.is_busy(app.id)
            {
                continue;
            }
            let (id, events) = (app.id, self.events.clone());
            let asked = script::ask(&app.webview, &sleep::probe(), move |raw| {
                let _ = events.send_event(UserEvent::SleepChecked(id, PageState::parse(&raw)));
            });
            if asked {
                app.idle.asked = Some(now);
            } else {
                dead.push(id);
            }
        }
        if !dead.is_empty() {
            for id in dead {
                self.web_app_drop(id);
            }
            self.push_state();
        }
    }

    /// Ответ страницы перед сном. Пока она отвечала, приложение могли открыть, в нём
    /// мог заиграть звук или начаться загрузка — тогда оно не спит.
    pub(super) fn web_app_slept(&mut self, id: TabId, draft: bool) {
        let Some(app) = self.web_apps.live.iter_mut().find(|app| app.id == id) else {
            return;
        };
        if app.idle.asked.take().is_none() {
            return;
        }
        app.idle.draft = draft;
        if app.idle.may_sleep(Duration::ZERO, Instant::now()) && !self.downloads.is_busy(id) {
            self.web_app_drop(id);
            self.push_state();
        }
    }

    // ---------- события страниц ----------

    pub(super) fn web_app_audio(&mut self, id: TabId, playing: bool) {
        let Some(app) = self.web_apps.get_mut(id) else {
            return;
        };
        match app.idle.sound.heard(playing, Instant::now()) {
            Heard::Lit => {
                self.web_apps_sync_memory();
                self.push_state();
            }
            Heard::Quiet => {
                let events = self.events.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(sound::HOLD);
                    let _ = events.send_event(UserEvent::TabQuiet(id));
                });
            }
            Heard::Same => {}
        }
        #[cfg(windows)]
        if playing {
            crate::system::mixer::label_soon();
        }
    }

    pub(super) fn web_app_quiet(&mut self, id: TabId) {
        let now = Instant::now();
        let Some(app) = self.web_apps.get_mut(id) else {
            return;
        };
        if app.idle.sound.settle(now) {
            app.idle.silent(now);
            self.web_apps_sync_memory();
            self.push_state();
        }
    }

    /// Состояние панели для интерфейса окна `win`: открыто приложение только в своём.
    pub(super) fn web_apps_view(&self, win: WinId) -> WebAppsView<'_> {
        let live = &self.web_apps.live;
        WebAppsView {
            open: self
                .web_apps
                .shown()
                .filter(|_| self.web_apps_win == win)
                .map(|app| app.url.as_str()),
            live: live.iter().map(|app| app.url.as_str()).collect(),
            sound: live
                .iter()
                .filter(|app| app.idle.sound.on())
                .map(|app| app.url.as_str())
                .collect(),
        }
    }
}
