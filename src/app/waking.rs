//! Пробуждение вкладки. До первой отрисовки WebView2 показывает только фон,
//! и тяжёлый сайт подолгу стоял бы пустым. Поэтому, пока уснувшая страница
//! грузится, на её месте заглушка интерфейса с иконкой и названием сайта
//! («Просыпается…»), а страница появляется, когда в ней есть что показать
//! (см. `tabs::waking`).

use std::{sync::Arc, thread, time::Duration};

use super::App;
use crate::{
    events::UserEvent,
    tabs::{
        TabId, script,
        waking::{self, Event, LIMIT, Waking},
        webview as tab_webview,
    },
};

impl App {
    /// Webview уснувшей вкладки только что создан спрятанным.
    pub(super) fn begin_waking(&mut self, id: TabId) {
        let covered = self.covered();
        let Some(tab) = self.tabs.get_mut(id) else {
            return;
        };
        let waking = Waking::begin();
        let alive = Arc::downgrade(&waking.alive);
        tab.waking = Some(waking);
        if let Some(webview) = &tab.webview {
            tab_webview::set_behind(webview, true);
            // Фокус — как у открытой страницы: адресная строка не остаётся
            // в фокусе, а клавиши после пробуждения уходят странице.
            if !covered {
                let _ = webview.focus();
            }
        }
        // Под окном интерфейса страница «видима» и грузится как открытая.
        self.apply_layout();
        let events = self.events.clone();
        thread::spawn(move || {
            let mut waited = Duration::ZERO;
            while waited < LIMIT {
                let step = waking::step(waited);
                thread::sleep(step);
                waited += step;
                // Вкладка уже проснулась, закрыта или усыплена.
                if alive.strong_count() == 0 {
                    return;
                }
                if events
                    .send_event(UserEvent::Waking(id, Event::Check))
                    .is_err()
                {
                    return;
                }
            }
        });
    }

    /// Страница нарисовалась, её сменили или ждать надоело: показываем webview
    /// вместо заглушки.
    pub(super) fn end_waking(&mut self, id: TabId) {
        let Some(tab) = self.tabs.get_mut(id) else {
            return;
        };
        if tab.waking.take().is_none() {
            return;
        }
        if let Some(webview) = &tab.webview {
            tab_webview::set_behind(webview, false);
        }
        if self.tabs.is_active(id) {
            self.apply_layout();
        }
        self.push_state();
    }

    pub(super) fn on_waking(&mut self, id: TabId, event: Event) {
        let Some(tab) = self.tabs.get_mut(id).filter(|t| t.is_waking()) else {
            return;
        };
        let (Some(waking), Some(webview)) = (&mut tab.waking, &tab.webview) else {
            return;
        };
        match event {
            Event::Check if waking.too_long() => self.end_waking(id),
            Event::Check => {
                if !waking.ask() {
                    return;
                }
                let events = self.events.clone();
                // Вопросы частые: с жестом (`evaluate_script`) просыпающаяся страница
                // всё это время считалась бы «кликнутой» (см. `tabs::script`).
                script::ask(webview, waking::PROBE, move |raw| {
                    let ready = waking::parse(&raw);
                    let _ = events.send_event(UserEvent::Waking(id, Event::Probed(ready)));
                });
            }
            Event::Probed(true) => self.end_waking(id),
            Event::Probed(false) => waking.may_ask(),
        }
    }
}
