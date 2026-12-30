//! Страница для новой вкладки готовится, пока человек печатает.
//!
//! У пустой вкладки webview нет: её рисует интерфейс. Раньше webview создавался после
//! Enter, и сайт начинал грузиться только после этого, на 100–150 мс позже. Теперь его
//! создаёт первая набранная буква (или мышь над плиткой сайта), а Enter только даёт адрес.
//!
//! Готовая страница одна на весь браузер и живёт, пока её вкладка пуста и на экране, но не
//! дольше [`KEEP`]: это целый процесс движка. Когда памяти не хватает, её не заводим.

use std::time::{Duration, Instant};

use wry::WebView;

use super::App;
use crate::tabs::{TabId, webview as tab_webview, webview::TabSpec, zoom};

/// Сколько держать, если сайт так и не открыли.
const KEEP: Duration = Duration::from_secs(60);

pub(super) struct Warm {
    id: TabId,
    webview: WebView,
    since: Instant,
}

/// Чему годится готовая страница: обычному сайту. У исходного кода и страниц расширений
/// webview собирается под их адрес.
fn fits(spec: &TabSpec<'_>) -> bool {
    !spec.ai && (spec.url.starts_with("https://") || spec.url.starts_with("http://"))
}

impl App {
    pub(super) fn warm_up(&mut self) {
        let Some(id) = self.active() else {
            return;
        };
        if let Some(warm) = self.warm.as_mut().filter(|w| w.id == id) {
            warm.since = Instant::now();
            return;
        }
        self.warm = None;
        let Some(tab) = self
            .tabs
            .get(id)
            .filter(|t| t.is_newtab() && t.webview.is_none() && !t.ai)
        else {
            return;
        };
        if crate::system::memory::is_low() {
            return;
        }
        let spec = TabSpec {
            id,
            url: "about:blank",
            bounds: self.win().content.unwrap_or_default(),
            visible: false,
            focus: false,
            look: self.look(),
            ai: false,
            muted: false,
            zoom: 1.0,
            private: tab.private,
        };
        let win = self.wins.iter().position(|w| w.id == self.cur);
        let Some(win) = win.and_then(|at| self.wins.get(at)) else {
            return;
        };
        // Не вышло — вкладка соберёт страницу сама, как раньше.
        match tab_webview::build_blank(&win.window, &mut self.context, &self.events, spec) {
            Ok(webview) => {
                self.warm = Some(Warm {
                    id,
                    webview,
                    since: Instant::now(),
                });
            }
            Err(err) => eprintln!("страница заранее не готова: {err:#}"),
        }
    }

    /// Готовая страница вкладки `spec.id`, уже на своём месте и с адресом.
    pub(super) fn take_warm(&mut self, spec: &TabSpec<'_>) -> Option<WebView> {
        let warm = self.warm.take_if(|w| w.id == spec.id)?;
        if !fits(spec) {
            return None;
        }
        let webview = warm.webview;
        tab_webview::set_bounds(&webview, spec.bounds);
        if spec.muted {
            crate::tabs::tools::set_muted(&webview, true);
        }
        if !zoom::same(spec.zoom, 1.0) {
            zoom::set(&webview, spec.zoom);
        }
        webview.set_visible(spec.visible).ok()?;
        webview.load_url(spec.url).ok()?;
        Some(webview)
    }

    /// Вкладку закрыли, с неё ушли или в ней так ничего и не открыли.
    pub(super) fn drop_stale_warm(&mut self) {
        let tabs = &self.tabs;
        self.warm.take_if(|w| {
            !tabs.is_active(w.id)
                || !tabs.get(w.id).is_some_and(|t| t.is_newtab())
                || w.since.elapsed() > KEEP
        });
    }

    /// Готовой странице — те же перемены строки браузера и Referer, что живым вкладкам.
    pub(super) fn warm_webview(&self) -> Option<&WebView> {
        self.warm.as_ref().map(|w| &w.webview)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tabs::webview::Look;

    #[test]
    fn only_sites_take_the_ready_page() {
        let fits = |url: &str, ai: bool| {
            fits(&TabSpec {
                id: 1,
                url,
                bounds: Default::default(),
                visible: true,
                focus: true,
                look: Look {
                    background: (0, 0, 0, 255),
                    theme: wry::Theme::Dark,
                    force_dark: false,
                },
                ai,
                muted: false,
                zoom: 1.0,
                private: false,
            })
        };
        assert!(fits("https://example.com/", false));
        assert!(fits("http://localhost:8000/", false));
        assert!(!fits("https://example.com/", true));
        assert!(!fits("view-source:https://example.com/", false));
        assert!(!fits("chrome-extension://abc/page.html", false));
        assert!(!fits("data:text/html,x", false));
    }
}
