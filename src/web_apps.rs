//! Мини-приложения: сайты в узкой панели рядом со страницей (Telegram, музыка).
//!
//! Здесь — список приложений из настроек и живые webview панели; команды интерфейса
//! и события страниц разбирает `app/web_apps.rs`.
//!
//! Страница приложения — в профиле вкладок: вошли в Telegram во вкладке — он открыт и
//! в панели. До первого открытия панели у приложений нет ни webview, ни запросов в сеть.

use std::{
    sync::atomic::{AtomicU64, Ordering},
    time::{Duration, Instant},
};

use serde::{Deserialize, Deserializer, Serialize};
use url::Url;
use wry::{Rect, WebView};

use crate::tabs::{TabId, sound::Sound, webview};

/// Сколько приложений можно держать в списке.
pub const MAX: usize = 24;
/// Длина названия, символов.
const MAX_NAME: usize = 40;
/// Длина адреса, байт.
pub const MAX_URL: usize = 2048;

/// Приложение из списка: название и адрес, с которого оно начинается.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WebApp {
    #[serde(default)]
    pub name: String,
    pub url: String,
}

/// Готовый список: что чаще всего держат рядом со страницей.
pub fn defaults() -> Vec<WebApp> {
    [
        ("Telegram", "https://web.telegram.org/"),
        ("Яндекс Музыка", "https://music.yandex.ru/"),
        ("YouTube Music", "https://music.youtube.com/"),
    ]
    .into_iter()
    .map(|(name, url)| WebApp {
        name: name.into(),
        url: url.into(),
    })
    .collect()
}

/// Адрес приложения в одном виде: только http(s) и без логина с паролем внутри.
pub fn address(raw: &str) -> Option<String> {
    let raw = raw.trim();
    if raw.is_empty() || raw.len() > MAX_URL {
        return None;
    }
    let url = Url::parse(raw).ok()?;
    let ok = matches!(url.scheme(), "http" | "https")
        && url.host_str().is_some_and(|h| !h.is_empty())
        && url.username().is_empty()
        && url.password().is_none();
    ok.then(|| url.to_string()).filter(|u| u.len() <= MAX_URL)
}

/// Список из файла настроек или от интерфейса: негодные адреса и повторы выброшены,
/// без названия — название по сайту. Порядок — как был.
pub fn clean(list: &[WebApp]) -> Vec<WebApp> {
    let mut out: Vec<WebApp> = Vec::new();
    for app in list {
        if out.len() == MAX {
            break;
        }
        let Some(url) = address(&app.url) else {
            continue;
        };
        if out.iter().any(|a| a.url == url) {
            continue;
        }
        let name: String = app.name.trim().chars().take(MAX_NAME).collect();
        let name = if name.is_empty() { site(&url) } else { name };
        out.push(WebApp { name, url });
    }
    out
}

fn site(url: &str) -> String {
    Url::parse(url)
        .ok()
        .and_then(|u| u.host_str().map(str::to_string))
        .map(|h| h.strip_prefix("www.").map(str::to_string).unwrap_or(h))
        .unwrap_or_default()
        .chars()
        .take(MAX_NAME)
        .collect()
}

/// Список в файле настроек: испорченная запись пропускается, а не отменяет все настройки.
/// Не список вовсе — готовый набор.
pub fn lenient<'de, D: Deserializer<'de>>(d: D) -> Result<Vec<WebApp>, D::Error> {
    Ok(match serde_json::Value::deserialize(d)? {
        serde_json::Value::Array(items) => items
            .into_iter()
            .filter_map(|v| serde_json::from_value(v).ok())
            .collect(),
        _ => defaults(),
    })
}

/// Номера страниц приложений — далеко и от вкладок (с 1), и от окон сайтов (с 2^40):
/// события страниц приходят с номером, как у вкладок.
static NEXT: AtomicU64 = AtomicU64::new(1 << 41);

pub fn next_id() -> TabId {
    NEXT.fetch_add(1, Ordering::Relaxed)
}

/// Живое приложение: страница загружена, на экране она или спрятана.
pub struct Live {
    pub id: TabId,
    /// Адрес из списка — по нему приложение узнаёт интерфейс.
    pub url: String,
    pub webview: WebView,
    pub idle: Idle,
}

/// Когда спрятанное приложение можно усыпить.
#[derive(Debug, Default)]
pub struct Idle {
    pub sound: Sound,
    /// С какого момента приложение не нужно: спрятано и молчит. `None` — на экране.
    pub since: Option<Instant>,
    /// Страницу спросили, нет ли недописанного текста.
    pub asked: Option<Instant>,
    /// Есть недописанный текст: до следующего открытия не спит.
    pub draft: bool,
}

impl Idle {
    /// Приложение снова на экране.
    pub fn shown(&mut self) {
        self.since = None;
        self.asked = None;
        self.draft = false;
    }

    /// Приложение спрятали.
    pub fn hidden(&mut self, now: Instant) {
        self.since.get_or_insert(now);
    }

    /// Музыка кончилась: время до сна считается с этого момента, а не с того, когда
    /// панель закрыли, — пауза между песнями не усыпит плеер.
    pub fn silent(&mut self, now: Instant) {
        if self.since.is_some() {
            self.since = Some(now);
        }
    }

    /// Можно усыпить: спрятано дольше `limit`, молчит, без недописанного текста.
    pub fn may_sleep(&self, limit: Duration, now: Instant) -> bool {
        !self.sound.on()
            && !self.draft
            && self
                .since
                .is_some_and(|t| now.saturating_duration_since(t) >= limit)
    }
}

/// Панель: какое приложение на экране и какие ещё загружены.
#[derive(Default)]
pub struct WebApps {
    pub open: Option<TabId>,
    pub live: Vec<Live>,
}

impl WebApps {
    pub fn get(&self, id: TabId) -> Option<&Live> {
        self.live.iter().find(|a| a.id == id)
    }

    pub fn get_mut(&mut self, id: TabId) -> Option<&mut Live> {
        self.live.iter_mut().find(|a| a.id == id)
    }

    pub fn has(&self, id: TabId) -> bool {
        self.get(id).is_some()
    }

    pub fn shown(&self) -> Option<&Live> {
        self.open.and_then(|id| self.get(id))
    }

    pub fn by_url(&self, url: &str) -> Option<TabId> {
        self.live.iter().find(|a| a.url == url).map(|a| a.id)
    }

    /// Ставит открытое приложение на место `rect`; `None` — его сейчас не видно
    /// (панель ещё выезжает, поверх окно интерфейса, другое видео на весь экран).
    pub fn place(&self, rect: Option<Rect>) {
        for app in &self.live {
            match rect.filter(|_| Some(app.id) == self.open) {
                Some(rect) => {
                    webview::set_bounds(&app.webview, rect);
                    let _ = app.webview.set_visible(true);
                }
                None => {
                    let _ = app.webview.set_visible(false);
                }
            }
        }
    }

    /// Экономный режим памяти: спрятанным и всем в свёрнутом окне, кроме звучащих —
    /// как у фоновых вкладок (`App::sync_memory_level`).
    pub fn sync_memory(&self, minimized: bool) {
        for app in &self.live {
            let on_screen = Some(app.id) == self.open && !minimized;
            webview::set_background(&app.webview, !on_screen && !app.idle.sound.on());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn app(name: &str, url: &str) -> WebApp {
        WebApp {
            name: name.into(),
            url: url.into(),
        }
    }

    #[test]
    fn only_web_addresses() {
        assert_eq!(
            address(" https://Web.Telegram.org ").as_deref(),
            Some("https://web.telegram.org/")
        );
        assert!(address("http://localhost:3000/a").is_some());
        for bad in [
            "",
            "telegram.org",
            "javascript:alert(1)",
            "file:///C:/a.html",
            "bastion://localhost/",
            "https://user:pass@example.com/",
        ] {
            assert_eq!(address(bad), None, "{bad}");
        }
        assert_eq!(address(&format!("https://a.b/{}", "x".repeat(3000))), None);
    }

    #[test]
    fn list_is_cleaned() {
        let list = clean(&[
            app("  Чат ", "https://web.telegram.org"),
            app("Повтор", "https://web.telegram.org/"),
            app("", "https://www.example.com/x"),
            app("Плохой", "tg://resolve"),
        ]);
        assert_eq!(
            list,
            [
                app("Чат", "https://web.telegram.org/"),
                app("example.com", "https://www.example.com/x"),
            ]
        );
        let many: Vec<_> = (0..40)
            .map(|i| app("a", &format!("https://a{i}.example/")))
            .collect();
        assert_eq!(clean(&many).len(), MAX);
        // Готовый список уже в чистом виде: иначе адреса интерфейса и Rust разошлись бы.
        assert_eq!(clean(&defaults()), defaults());
    }

    #[test]
    fn broken_entry_does_not_lose_the_rest() -> serde_json::Result<()> {
        #[derive(Deserialize)]
        struct File {
            #[serde(default = "defaults", deserialize_with = "lenient")]
            apps: Vec<WebApp>,
        }
        let read = |json: &str| serde_json::from_str::<File>(json).map(|f| f.apps);
        assert_eq!(
            read(r#"{"apps":[{"name":"A","url":"https://a.b/"},5,{"name":"нет адреса"}]}"#)?,
            [app("A", "https://a.b/")]
        );
        assert_eq!(read(r#"{"apps":[]}"#)?, []);
        assert_eq!(read(r#"{"apps":7}"#)?, defaults());
        assert_eq!(read("{}")?, defaults());
        Ok(())
    }

    #[test]
    fn hidden_app_sleeps_only_in_silence() {
        let limit = Duration::from_secs(300);
        let start = Instant::now();
        let at = |s| start + Duration::from_secs(s);
        let mut idle = Idle::default();
        // На экране не спит никогда.
        assert!(!idle.may_sleep(limit, at(9999)));
        idle.hidden(start);
        assert!(!idle.may_sleep(limit, at(299)));
        assert!(idle.may_sleep(limit, at(300)));
        // Играет музыка — не спит, а замолчала — ещё целый срок.
        idle.sound.heard(true, at(10));
        assert!(!idle.may_sleep(limit, at(5000)));
        idle.sound.heard(false, at(5000));
        assert!(idle.sound.settle(at(5003)));
        idle.silent(at(5003));
        assert!(!idle.may_sleep(limit, at(5300)));
        assert!(idle.may_sleep(limit, at(5303)));
        // Недописанное сообщение держит до следующего открытия.
        idle.draft = true;
        assert!(!idle.may_sleep(limit, at(9999)));
        idle.shown();
        idle.hidden(at(10_000));
        assert!(idle.may_sleep(limit, at(10_300)));
    }
}
