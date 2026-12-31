//! Служебный webview интерфейса: раздача файлов `ui/` по протоколу `bastion://`
//! и проверка, что IPC пришёл именно отсюда.

pub mod hotkeys;
pub mod wallpaper;

use std::borrow::Cow;

use wry::http::{
    HeaderValue, Request, Response, StatusCode,
    header::{ACCEPT_RANGES, CONTENT_RANGE, CONTENT_TYPE, RANGE},
};

/// На Windows wry отдаёт свой протокол как `https://bastion.localhost/`.
#[cfg(windows)]
pub const ORIGIN: &str = "https://bastion.localhost/";
#[cfg(not(windows))]
pub const ORIGIN: &str = "bastion://localhost/";

/// Профиль WebView2 интерфейса (папка `webview/EBWebView/WV2Profile_ui`). Окружение у интерфейса
/// общее со вкладками — свой набор служебных процессов движка стоил бы ~60 МБ, — а
/// профиль свой: расширения ставятся только в профиль вкладок, и в интерфейс с
/// командами браузера им хода нет.
#[cfg(windows)]
pub const PROFILE: &str = "ui";

pub fn url() -> String {
    // Только для разработки: открыть нужный экран сразу (`BASTION_UI_HASH=settings:look`).
    #[cfg(debug_assertions)]
    if let Ok(hash) = std::env::var("BASTION_UI_HASH")
        && hash.bytes().all(|b| b.is_ascii_alphanumeric() || b == b':')
    {
        return format!("{ORIGIN}index.html#{hash}");
    }
    format!("{ORIGIN}index.html")
}

/// Интерфейс окна: у окна инкогнито — с пометкой, чтобы он с первого кадра выглядел
/// как окно инкогнито (см. `ui/app.js`).
pub fn url_for(private: bool) -> String {
    let url = url();
    if !private {
        return url;
    }
    match url.split_once('#') {
        Some((page, hash)) => format!("{page}?incognito#{hash}"),
        None => format!("{url}?incognito"),
    }
}

/// Источник сообщения — страница интерфейса, а не сайт.
pub fn is_ui_origin(url: &str) -> bool {
    url.starts_with(ORIGIN)
}

/// Картинки извне — только фавиконки сайтов (`<origin>/favicon.ico`): интерфейс
/// других картинок из сети не грузит, а свой CSS человека (тоже часть интерфейса)
/// не сможет ничего унести на чужой сервер под видом картинки по другому адресу.
/// Свой CSS ещё и чистится перед применением (`applyUserCss` в `ui/app.js`).
/// `blob:` — превью файлов, выбранных в «Сообщить о проблеме»: адреса `blob:`
/// создаёт только сама страница интерфейса.
const CSP: &str = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; \
                   img-src 'self' data: blob: https://*:*/favicon.ico http://*:*/favicon.ico; \
                   media-src 'self' blob:; \
                   font-src 'self'; connect-src 'self'; \
                   base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

struct Asset {
    path: &'static str,
    mime: &'static str,
    bytes: &'static [u8],
}

const JS: &str = "text/javascript; charset=utf-8";
const CSS: &str = "text/css; charset=utf-8";

/// Скрипты и стили склеивает build.rs (`interface`): два запроса вместо полусотни.
const ASSETS: &[Asset] = &[
    Asset {
        path: "/index.html",
        mime: "text/html; charset=utf-8",
        bytes: include_bytes!(concat!(env!("OUT_DIR"), "/ui/index.html")),
    },
    Asset {
        path: "/all.js",
        mime: JS,
        bytes: include_bytes!(concat!(env!("OUT_DIR"), "/ui/all.js")),
    },
    Asset {
        path: "/all.css",
        mime: CSS,
        bytes: include_bytes!(concat!(env!("OUT_DIR"), "/ui/all.css")),
    },
    Asset {
        path: "/moon.jpg",
        mime: "image/jpeg",
        bytes: include_bytes!("../../ui/moon.jpg"),
    },
];

pub fn serve(request: &Request<Vec<u8>>) -> Response<Cow<'static, [u8]>> {
    let path = match request.uri().path() {
        "/" | "" => "/index.html",
        p => p,
    };
    // Снимок страницы под окном. Этот протокол есть только у webview интерфейса,
    // поэтому сайты во вкладках снимок не запросят.
    if let Some((mime, bytes)) = crate::tabs::snapshot::serve(path) {
        return respond(StatusCode::OK, mime, Cow::Owned(bytes));
    }
    // Картинка страницы для обзора вкладок.
    if let Some((mime, bytes)) = crate::tabs::thumbs::serve(path) {
        return respond(StatusCode::OK, mime, Cow::Owned(bytes));
    }
    // Своя картинка или видео фона из профиля — тоже только интерфейсу.
    let range = request.headers().get(RANGE).and_then(|v| v.to_str().ok());
    if let Some(file) = wallpaper::serve(path, range) {
        let status = match file.range {
            Some(_) => StatusCode::PARTIAL_CONTENT,
            None => StatusCode::OK,
        };
        let mut answer = respond(status, file.mime, Cow::Owned(file.bytes));
        let headers = answer.headers_mut();
        headers.insert(ACCEPT_RANGES, HeaderValue::from_static("bytes"));
        if let Some(range) = file.range.and_then(|r| HeaderValue::from_str(&r).ok()) {
            headers.insert(CONTENT_RANGE, range);
        }
        return answer;
    }
    #[cfg(debug_assertions)]
    if let Some((mime, bytes)) = from_disk(path) {
        #[cfg(target_os = "macos")]
        let bytes = mac_keys(mime, &bytes).unwrap_or(bytes);
        return respond(StatusCode::OK, mime, Cow::Owned(bytes));
    }
    let Some(asset) = ASSETS.iter().find(|a| a.path == path) else {
        return respond(
            StatusCode::NOT_FOUND,
            "text/plain",
            Cow::Borrowed(b"not found"),
        );
    };
    #[cfg(target_os = "macos")]
    let bytes = mac_asset(asset);
    #[cfg(not(target_os = "macos"))]
    let bytes = asset.bytes;
    respond(StatusCode::OK, asset.mime, Cow::Borrowed(bytes))
}

/// Подсказки с сочетаниями клавиш пишутся в интерфейсе один раз, как на Windows, а на Mac
/// у них другие клавиши и знаки (сами сочетания — `mac::keys`). Порядок важен: сначала
/// те, что на Mac отличаются не только знаком.
#[cfg(any(target_os = "macos", test))]
const MAC_KEYS: &[(&str, &str)] = &[
    ("Ctrl+Tab", "⌃⇥"),
    ("Ctrl+`", "⌃`"),
    ("Ctrl+Alt+", "⌥⌘"),
    ("Ctrl+Shift+", "⇧⌘"),
    ("Ctrl+M", "⇧⌘M"),
    ("Ctrl+H", "⌘Y"),
    ("Ctrl+Enter", "⌘↩"),
    ("Ctrl+R", "⌘R"),
    ("Ctrl+", "⌘"),
    ("(Alt+←)", "(⌘[)"),
    ("(Alt+→)", "(⌘])"),
    ("(F5)", "(⌘R)"),
    ("<kbd>Ctrl</kbd>", "<kbd>⌘</kbd>"),
    ("['Ctrl Tab'", "['⌃ ⇥'"),
    ("['Ctrl Alt ← →'", "['⌥ ⌘ ← →'"),
    ("['Ctrl Shift ", "['⇧ ⌘ "),
    ("['Ctrl M'", "['⇧ ⌘ M'"),
    ("['Ctrl H'", "['⌘ Y'"),
    ("['Ctrl Enter'", "['⌘ ↩'"),
    ("['Ctrl ", "['⌘ "),
    ("['Alt Enter'", "['⌥ ↩'"),
    ("['Alt ← →'", "['⌘ [ ]'"),
    ("['F5'", "['⌘ R'"),
    ("['F12'", "['⌥ ⌘ I'"),
    ("['F11'", "['⌃ ⌘ F'"),
    ("['Shift Esc'", "['⇧ Esc'"),
    // И та же память, но в другой программе системы.
    ("в диспетчере задач Windows", "в «Мониторинге системы»"),
];

/// Файл интерфейса с клавишами Mac: переписывается один раз, а не для каждого окна.
#[cfg(target_os = "macos")]
fn mac_asset(asset: &'static Asset) -> &'static [u8] {
    use std::{collections::HashMap, sync::OnceLock};
    static READY: OnceLock<HashMap<&'static str, Vec<u8>>> = OnceLock::new();
    READY
        .get_or_init(|| {
            ASSETS
                .iter()
                .filter_map(|a| Some((a.path, mac_keys(a.mime, a.bytes)?)))
                .collect()
        })
        .get(asset.path)
        .map_or(asset.bytes, Vec::as_slice)
}

#[cfg(target_os = "macos")]
fn mac_keys(mime: &str, bytes: &[u8]) -> Option<Vec<u8>> {
    if mime != JS && !mime.starts_with("text/html") {
        return None;
    }
    let text = std::str::from_utf8(bytes).ok()?;
    Some(for_mac(text.to_owned()).into_bytes())
}

#[cfg(any(target_os = "macos", test))]
fn for_mac(text: String) -> String {
    MAC_KEYS
        .iter()
        .fold(text, |text, (keys, mac)| text.replace(keys, mac))
}

/// В debug-сборке файлы читаются с диска по одному: правки интерфейса видны без
/// пересборки, а в ошибках — имя и строка настоящего файла.
#[cfg(debug_assertions)]
fn from_disk(path: &str) -> Option<(&'static str, Vec<u8>)> {
    let name = path.strip_prefix('/')?;
    let (stem, ext) = name.rsplit_once('.')?;
    let plain = |s: &str| s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-');
    let mime = match ext {
        "js" => JS,
        "css" => CSS,
        "html" => "text/html; charset=utf-8",
        "jpg" => "image/jpeg",
        _ => return None,
    };
    let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/ui");
    plain(stem)
        .then(|| std::fs::read(format!("{folder}/{name}")).ok())?
        .map(|bytes| (mime, bytes))
}

fn respond(
    status: StatusCode,
    mime: &str,
    body: Cow<'static, [u8]>,
) -> Response<Cow<'static, [u8]>> {
    Response::builder()
        .status(status)
        .header(CONTENT_TYPE, mime)
        .header("Content-Security-Policy", CSP)
        // Значки сайтов (`/favicon.ico`) просит сам интерфейс: сайт не должен узнать, что это Bastion.
        .header("Referrer-Policy", "no-referrer")
        .header("X-Content-Type-Options", "nosniff")
        .header("Cache-Control", "no-store")
        .body(body)
        .unwrap_or_else(|_| Response::new(Cow::Borrowed(b"")))
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn sites_do_not_learn_about_bastion_from_icons() {
        let answer = respond(StatusCode::OK, "text/html", Cow::Borrowed(b""));
        assert_eq!(answer.headers()["Referrer-Policy"], "no-referrer");
    }

    #[test]
    fn mac_key_hints() {
        assert_eq!(for_mac("Закрыть (Ctrl+W)".into()), "Закрыть (⌘W)");
        assert_eq!(for_mac("k: 'Ctrl+Shift+T'".into()), "k: '⇧⌘T'");
        assert_eq!(for_mac("История (Ctrl+H)".into()), "История (⌘Y)");
        assert_eq!(for_mac("['Ctrl Shift R', 'x']".into()), "['⇧ ⌘ R', 'x']");
        // В коде и текстах интерфейса не остаётся сочетаний с Ctrl.
        for asset in ASSETS.iter().filter(|a| a.path.ends_with(".js")) {
            let text = for_mac(String::from_utf8_lossy(asset.bytes).into_owned());
            assert!(!text.contains("Ctrl+"), "{}", asset.path);
        }
    }

    #[test]
    fn origin_check() {
        assert!(is_ui_origin(&url()));
        assert!(is_ui_origin(&url_for(true)));
        assert!(url_for(true).contains("index.html?incognito"));
        assert!(!url_for(false).contains("incognito"));
        assert!(!is_ui_origin("https://evil.example/bastion.localhost/"));
        assert!(!is_ui_origin("https://bastion.localhost.evil.example/"));
    }

    #[test]
    fn images_only_favicons() {
        let img = CSP
            .split(';')
            .map(str::trim)
            .find(|d| d.starts_with("img-src"))
            .unwrap_or_default();
        // Ни `https:` целиком, ни `*`: из сети — только /favicon.ico. `blob:` — не сеть,
        // а файлы, которые сама страница выбрала для «Сообщить о проблеме».
        for source in img.split_whitespace().skip(1) {
            assert!(
                matches!(source, "'self'" | "data:" | "blob:") || source.ends_with("/favicon.ico"),
                "{source}"
            );
        }
        let media = CSP
            .split(';')
            .map(str::trim)
            .find(|d| d.starts_with("media-src"));
        assert_eq!(media, Some("media-src 'self' blob:"));
        // Запросы скриптов — только к своим же файлам (видео обоев), в сеть их нет.
        let connect = CSP
            .split(';')
            .map(str::trim)
            .find(|d| d.starts_with("connect-src"));
        assert_eq!(connect, Some("connect-src 'self'"));
    }

    #[test]
    fn serves_known_files_only() {
        let req = |p: &str| {
            Request::builder()
                .uri(format!("{ORIGIN}{p}"))
                .body(Vec::new())
        };
        let ok = req("app.js").map(|r| serve(&r).status());
        assert_eq!(ok.ok(), Some(StatusCode::OK));
        let missing = req("../Cargo.toml").map(|r| serve(&r).status());
        assert_eq!(missing.ok(), Some(StatusCode::NOT_FOUND));
    }

    /// Всё, что просит вшитая страница, вшито, и ни один скрипт или стиль не потерян.
    #[test]
    fn bundle_holds_every_file() {
        let text = |path: &str| {
            let asset = ASSETS.iter().find(|a| a.path == path).unwrap();
            String::from_utf8_lossy(asset.bytes).replace("\r\n", "\n")
        };
        let (page, js, css) = (text("/index.html"), text("/all.js"), text("/all.css"));
        assert_eq!(page.matches("<script").count(), 1);
        assert_eq!(page.matches("rel=\"stylesheet\"").count(), 1);
        assert!(page.contains("src=\"all.js\"") && page.contains("href=\"all.css\""));
        let folder = concat!(env!("CARGO_MANIFEST_DIR"), "/ui");
        let mut files = 0;
        for file in std::fs::read_dir(folder).unwrap() {
            let path = file.unwrap().path();
            let name = path.file_name().unwrap().to_string_lossy().into_owned();
            let all = match path.extension().and_then(|e| e.to_str()) {
                Some("js") => &js,
                Some("css") => &css,
                _ => continue,
            };
            let source = std::fs::read_to_string(&path)
                .unwrap()
                .replace("\r\n", "\n");
            assert!(all.contains(&source), "{name} нет в index.html");
            files += 1;
        }
        assert!(files > 10, "не нашлись скрипты и стили");
    }
}
