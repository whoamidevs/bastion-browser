//! Смена страницы на экране без тёмного кадра (Windows).
//!
//! Спрятанный WebView2 кадров не рисует, и первый кадр показанной страницы приходит через
//! 30–50 мс. Если прежнюю страницу убрать сразу, всё это время на её месте виден почти
//! чёрный фон окна: он мигал при каждом закрытии и переключении вкладки. Поэтому прежняя
//! страница остаётся сверху, пока под ней не нарисуется новая (или заглушка интерфейса,
//! если вкладка спит), и только потом прячется, а у закрытой вкладки — уничтожается.
//!
//! WebKitGTK и WebKit на Mac прячут и показывают страницу по-своему, там всё как было.

use std::{
    thread,
    time::{Duration, Instant},
};

use wry::WebView;

use super::App;
use crate::{
    events::UserEvent,
    tabs::{TabId, WinId, script, tools, webview as tab_webview, zoom},
};

/// Дольше прежнюю страницу не держим: новая зависла или окно не рисуется вовсе.
const LIMIT: Duration = Duration::from_millis(250);

/// Вкладки закрывают одну за другой, и каждая следующая не успевает нарисоваться:
/// столько на экране может пробыть самая первая.
const CHAIN: Duration = Duration::from_millis(500);

/// Когда страница просит третий кадр, первый уже на экране.
const PAGE_DRAWN: &str = "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))))";

/// То же для интерфейса: сначала он должен узнать о новой вкладке и раскрыть её картинку.
fn ui_drawn(id: TabId) -> String {
    format!(
        "(async () => {{
  const frame = () => new Promise((done) => requestAnimationFrame(done));
  for (let i = 0; i < 12 && document.documentElement.dataset.shown !== '{id}'; i++) await frame();
  const shot = document.getElementById('wakeShot');
  if (shot && shot.getAttribute('src')) await shot.decode().catch(() => 0);
  await frame(); await frame(); await frame();
  return true;
}})()"
    )
}

/// Страница, которая уходит с экрана.
pub(super) enum Page {
    /// Вкладка открыта: страницу спрячем.
    Tab(TabId),
    /// Вкладку закрыли: страницу уничтожим.
    Closed(Box<WebView>),
}

/// Прежняя страница окна поверх новой.
pub(super) struct Leaving {
    win: WinId,
    token: u64,
    since: Instant,
    page: Page,
}

impl App {
    /// Страница вкладки, которую закрывают, ещё послужит, пока рисуется следующая.
    /// Без этого она уничтожается сразу. Зовут до того, как вкладку уберут из списка.
    pub(super) fn can_linger(&self, id: TabId) -> bool {
        cfg!(windows)
            && self.tabs.is_active(id)
            && self.tabs.partner(id).is_none()
            && !self.covered()
            && !self.win().fullscreen.is_on()
            && !self.win().window.is_minimized()
            && self
                .tabs
                .get(id)
                .is_some_and(|t| t.webview.is_some() && !t.is_waking())
    }

    /// Вместо страницы `page` на экране будет вкладка `next`. Прежняя встаёт поверх всего.
    /// Зовут до того, как новую покажут; ждать её — [`App::await_drawn`].
    pub(super) fn begin_handover(&mut self, page: Page, next: TabId) {
        let win = self.cur;
        if let Some(at) = self.leaving.iter().position(|l| l.win == win) {
            let back = matches!(self.leaving[at].page, Page::Tab(id) if id == next);
            if !back && self.leaving[at].since.elapsed() < CHAIN {
                // Самая первая всё ещё сверху, а эту под ней и не видно.
                self.put_away(page);
                return;
            }
            let old = self.leaving.remove(at);
            if back {
                // Вернулись на страницу, которая ещё на экране и нарисована: ждать нечего.
                self.put_away(page);
                return;
            }
            self.raise_leaving(&page);
            self.put_away(old.page);
        } else {
            self.raise_leaving(&page);
        }
        self.leaving.push(Leaving {
            win,
            token: 0,
            since: Instant::now(),
            page,
        });
    }

    fn raise_leaving(&self, page: &Page) {
        if let Some(webview) = self.leaving_webview(page) {
            tab_webview::raise(webview);
        }
        if let Page::Closed(webview) = page {
            // Звук закрытой вкладки смолкает сразу.
            tools::set_muted(webview, true);
        }
    }

    fn leaving_webview<'a>(&'a self, page: &'a Page) -> Option<&'a WebView> {
        match page {
            Page::Tab(id) => self.tabs.get(*id).and_then(|t| t.webview.as_ref()),
            Page::Closed(webview) => Some(webview.as_ref()),
        }
    }

    /// Новый webview встаёт поверх остальных: вернуть уходящую страницу наверх.
    pub(super) fn keep_leaving_on_top(&self) {
        if let Some(old) = self.leaving.iter().find(|l| l.win == self.cur)
            && let Some(webview) = self.leaving_webview(&old.page)
        {
            tab_webview::raise(webview);
        }
    }

    /// В текущем окне ещё видна прежняя страница.
    pub(super) fn has_leaving(&self) -> bool {
        self.leaving.iter().any(|l| l.win == self.cur)
    }

    /// Новая страница показана (под прежней): узнать, когда она нарисуется.
    pub(super) fn await_drawn(&mut self, next: TabId) {
        let win = self.cur;
        let Some(at) = self.leaving.iter().position(|l| l.win == win) else {
            return;
        };
        self.leaving_token += 1;
        let token = self.leaving_token;
        self.leaving[at].token = token;
        let events = self.events.clone();
        let done = move |_| {
            let _ = events.send_event(UserEvent::Drawn(token));
        };
        let page = self
            .tabs
            .get(next)
            .filter(|t| !t.is_waking())
            .and_then(|t| t.webview.as_ref());
        match page {
            Some(webview) => script::ask_after(webview, PAGE_DRAWN, done),
            None => script::ask_after(&self.win().ui, &ui_drawn(next), done),
        };
        let events = self.events.clone();
        thread::spawn(move || {
            thread::sleep(LIMIT);
            let _ = events.send_event(UserEvent::Drawn(token));
        });
    }

    /// Новая страница нарисовалась или ждать надоело.
    pub(super) fn on_drawn(&mut self, token: u64) {
        if let Some(at) = self.leaving.iter().position(|l| l.token == token) {
            let old = self.leaving.remove(at);
            self.put_away(old.page);
        }
    }

    /// Прежняя страница окна больше не нужна: поверх встаёт окно интерфейса, страница
    /// разворачивается на весь экран, окно закрывается.
    pub(super) fn end_handover(&mut self, win: WinId) {
        while let Some(at) = self.leaving.iter().position(|l| l.win == win) {
            let old = self.leaving.remove(at);
            self.put_away(old.page);
        }
    }

    /// Убирает страницу с экрана. Закрытая уничтожается здесь же.
    fn put_away(&mut self, page: Page) {
        let Page::Tab(id) = page else {
            return;
        };
        // На неё уже вернулись или из неё выехал островок с видео.
        if self.tabs.is_shown(id) || self.mini.as_ref().is_some_and(|s| s.id == id) {
            return;
        }
        if let Some(webview) = self.tabs.get(id).and_then(|t| t.webview.as_ref()) {
            let _ = webview.set_visible(false);
        }
        self.clear_holes(id);
        if let Some(webview) = self.tabs.get(id).and_then(|t| t.webview.as_ref()) {
            // Вырезы уходящей страницы в общий список не попадают (см. `cut_leaving`).
            zoom::set_holes(webview, &[]);
        }
        self.sync_memory_level(id);
    }

    /// Уходящая страница окна — с теми же вырезами под меню и подсказками, что и новая.
    pub(super) fn cut_leaving(&self, win: WinId, holes: &[zoom::Hole]) {
        if let Some(old) = self.leaving.iter().find(|l| l.win == win)
            && let Some(webview) = self.leaving_webview(&old.page)
        {
            zoom::set_holes(webview, holes);
        }
    }

    /// Вкладка ещё на экране как уходящая: память ей пока не урезаем.
    pub(super) fn is_leaving(&self, id: TabId) -> bool {
        self.leaving
            .iter()
            .any(|l| matches!(l.page, Page::Tab(t) if t == id))
    }
}
