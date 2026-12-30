//! Cookie одного сайта: текст для буфера обмена и обратно, чтение, запись в профиль и удаление.
//!
//! Текст — JSON, который понимают и расширения вроде Cookie-Editor, так что cookie
//! переносятся и между Bastion и другим браузером. Вставлять можно ещё и строку
//! заголовка `имя=значение; имя2=значение2`.
//!
//! Cookie — это вход в аккаунт без пароля, поэтому значения не попадают ни в журнал,
//! ни в `Debug`, ни на диск, ни в интерфейс: ему уходит только итог.

use serde_json::{Map, Value, json};
use wry::WebView;
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

/// Текст длиннее из буфера не разбираем: у сайта столько cookie не бывает.
pub const MAX_TEXT: usize = 1024 * 1024;
const MAX_COOKIES: usize = 1000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Zeroize)]
pub enum SameSite {
    None,
    Lax,
    Strict,
}

#[derive(Clone, PartialEq, Zeroize, ZeroizeOnDrop)]
pub struct Cookie {
    name: String,
    value: String,
    /// С точкой в начале — и для поддоменов, без неё — только для этого имени.
    pub(super) domain: String,
    path: String,
    secure: bool,
    http_only: bool,
    same_site: Option<SameSite>,
    /// Секунды Unix; `None` — до закрытия браузера.
    expires: Option<f64>,
}

impl std::fmt::Debug for Cookie {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Cookie([redacted])")
    }
}

/// Что нашлось в тексте из буфера.
#[derive(Debug, Default)]
pub struct Parsed {
    pub cookies: Vec<Cookie>,
    /// Cookie других сайтов: не вставляем.
    pub foreign: usize,
    /// Просроченные и испорченные.
    pub skipped: usize,
}

/// Сайт из строки интерфейса: домен вместе со всеми поддоменами (`mail.google.com` →
/// `google.com`). `None` — это не сайт.
pub fn site(text: &str) -> Option<String> {
    let text = text.trim();
    let url = if text.contains("://") {
        url::Url::parse(text)
    } else {
        url::Url::parse(&format!("https://{text}"))
    }
    .ok()
    .filter(|url| matches!(url.scheme(), "http" | "https"))?;
    let host = url.host_str()?.trim_end_matches('.');
    let single = !host.contains('.') && host != "localhost" && !host.starts_with('[');
    if host.is_empty() || single {
        return None;
    }
    Some(crate::adblock::domain::site(host).to_owned())
}

/// Cookie домена `domain` принадлежит сайту `site`.
fn belongs(domain: &str, site: &str) -> bool {
    let host = domain.strip_prefix('.').unwrap_or(domain);
    host == site
        || host
            .strip_suffix(site)
            .is_some_and(|rest| rest.ends_with('.') && rest.len() > 1)
}

/// У адреса (`127.0.0.1`, `localhost`) поддоменов нет.
fn exact(site: &str) -> bool {
    !site.contains('.') || site.starts_with('[') || site.parse::<std::net::IpAddr>().is_ok()
}

/// «Без ограничений» движок принимает только вместе с Secure, а cookie, где сайт ничего
/// не указал, показывает так же: без Secure это она и есть.
fn unrestricted(secure: bool) -> Option<SameSite> {
    secure.then_some(SameSite::None)
}

fn now() -> f64 {
    crate::storage::now_secs() as f64
}

/// Только cookie сайта `site`.
pub fn of_site(mut all: Vec<Cookie>, site: &str) -> Vec<Cookie> {
    all.retain(|c| belongs(&c.domain, site));
    all
}

pub fn to_text(cookies: &[Cookie]) -> Zeroizing<String> {
    let list: Vec<Value> = cookies
        .iter()
        .map(|c| {
            let mut item = json!({
                "domain": c.domain,
                "hostOnly": !c.domain.starts_with('.'),
                "httpOnly": c.http_only,
                "name": c.name,
                "path": c.path,
                "sameSite": match c.same_site {
                    Some(SameSite::None) => "no_restriction",
                    Some(SameSite::Lax) => "lax",
                    Some(SameSite::Strict) => "strict",
                    None => "unspecified",
                },
                "secure": c.secure,
                "session": c.expires.is_none(),
                "value": c.value,
            });
            if let Some(at) = c.expires {
                item["expirationDate"] = json!(at);
            }
            item
        })
        .collect();
    Zeroizing::new(serde_json::to_string_pretty(&list).unwrap_or_default())
}

/// Разбирает текст из буфера. `None` — в нём нет cookie.
pub fn parse(text: &str, site: &str) -> Option<Parsed> {
    let text = text.trim();
    if text.is_empty() || text.len() > MAX_TEXT {
        return None;
    }
    if text.starts_with(['[', '{']) {
        let list = match serde_json::from_str(text).ok()? {
            Value::Array(list) => list,
            // Выгрузка Playwright: `{"cookies": […]}`.
            Value::Object(mut map) => match map.remove("cookies") {
                Some(Value::Array(list)) => list,
                _ => return None,
            },
            _ => return None,
        };
        if list.is_empty() || list.len() > MAX_COOKIES {
            return None;
        }
        let mut out = Parsed::default();
        for item in &list {
            match item.as_object().and_then(|item| from_json(item, site)) {
                Some(c) if !belongs(&c.domain, site) => out.foreign += 1,
                Some(c) if c.expires.is_none_or(|at| at > now()) => out.cookies.push(c),
                _ => out.skipped += 1,
            }
        }
        return Some(out);
    }
    from_header(text, site)
}

fn from_json(item: &Map<String, Value>, site: &str) -> Option<Cookie> {
    let text = |key: &str| item.get(key).and_then(Value::as_str);
    let flag = |key: &str| item.get(key).and_then(Value::as_bool);
    let mut domain = match text("domain") {
        Some(domain) => domain.trim().to_ascii_lowercase(),
        None => default_domain(site, text("name")?),
    };
    match flag("hostOnly") {
        Some(true) => domain = domain.trim_start_matches('.').to_owned(),
        Some(false) if !domain.starts_with('.') && !exact(&domain) => domain.insert(0, '.'),
        _ => {}
    }
    let expires = item
        .get("expirationDate")
        .or_else(|| item.get("expires"))
        .and_then(Value::as_f64)
        // −1 — «до закрытия браузера» у Playwright и Puppeteer.
        .filter(|at| at.is_finite() && *at >= 0.0 && flag("session") != Some(true));
    let secure = flag("secure").unwrap_or(false);
    let same_site = match text("sameSite").map(str::to_ascii_lowercase).as_deref() {
        Some("no_restriction" | "none") => unrestricted(secure),
        Some("lax") => Some(SameSite::Lax),
        Some("strict") => Some(SameSite::Strict),
        _ => None,
    };
    checked(Cookie {
        name: text("name")?.to_owned(),
        value: text("value")?.to_owned(),
        domain,
        path: text("path").unwrap_or("/").to_owned(),
        secure,
        http_only: flag("httpOnly").unwrap_or(false),
        same_site,
        expires,
    })
}

/// `Cookie: a=1; b=2`. Чьи они, в строке не сказано — значит, выбранного сайта.
fn from_header(text: &str, site: &str) -> Option<Parsed> {
    let text = match text.get(..7) {
        Some(head) if head.eq_ignore_ascii_case("cookie:") => &text[7..],
        _ => text,
    };
    if text.contains(['\n', '\r']) {
        return None;
    }
    let mut out = Parsed::default();
    for part in text.split(';').map(str::trim).filter(|p| !p.is_empty()) {
        let (name, value) = part.split_once('=')?;
        // Обычный текст или ссылка со знаком «=» — не cookie.
        if name.is_empty() || name.contains([' ', '/', ':', '?', '<', '"']) {
            return None;
        }
        let cookie = checked(Cookie {
            name: name.to_owned(),
            value: value.to_owned(),
            domain: default_domain(site, name),
            path: "/".to_owned(),
            secure: !exact(site),
            http_only: false,
            same_site: None,
            expires: None,
        });
        match cookie {
            Some(cookie) if out.cookies.len() < MAX_COOKIES => out.cookies.push(cookie),
            _ => out.skipped += 1,
        }
    }
    (!out.cookies.is_empty()).then_some(out)
}

/// `__Host-…` движок принимает только без поддоменов.
fn default_domain(site: &str, name: &str) -> String {
    if exact(site) || name.starts_with("__Host-") {
        site.to_owned()
    } else {
        format!(".{site}")
    }
}

fn checked(cookie: Cookie) -> Option<Cookie> {
    let bad = |s: &str| s.contains(|c: char| c.is_control() || c == ';');
    let ok = !(cookie.name.is_empty() && cookie.value.is_empty())
        && !cookie.name.contains('=')
        && !bad(&cookie.name)
        && !bad(&cookie.value)
        && !bad(&cookie.path)
        && cookie.path.starts_with('/')
        && !cookie.domain.is_empty()
        && !bad(&cookie.domain);
    ok.then_some(cookie)
}

/// Строка таблицы `moz_cookies` из Firefox.
pub struct FirefoxRow {
    pub name: String,
    pub value: String,
    /// С точкой в начале — и для поддоменов.
    pub host: String,
    pub path: String,
    /// Секунды Unix, в новых версиях Firefox — миллисекунды.
    pub expiry: i64,
    pub secure: bool,
    pub http_only: bool,
    pub same_site: i64,
}

/// Cookie из Firefox. `None` — просрочена или движок её всё равно не примет.
pub fn from_firefox(row: FirefoxRow) -> Option<Cookie> {
    /// Столько секунд наступит в 5138 году: число больше — это миллисекунды.
    const MAX_SECS: i64 = 100_000_000_000;
    let expires = if row.expiry > MAX_SECS {
        row.expiry / 1000
    } else {
        row.expiry
    } as f64;
    let cookie = checked(Cookie {
        name: row.name,
        value: row.value,
        domain: row.host,
        path: row.path,
        secure: row.secure,
        http_only: row.http_only,
        same_site: match row.same_site {
            0 => unrestricted(row.secure),
            1 => Some(SameSite::Lax),
            2 => Some(SameSite::Strict),
            // 256 — сайт ничего не указал.
            _ => None,
        },
        expires: Some(expires),
    })?;
    (expires > now()).then_some(cookie)
}

/// Сколько разных сайтов у этих cookie.
pub fn sites(cookies: &[Cookie]) -> usize {
    cookies
        .iter()
        .map(|c| crate::adblock::domain::site(c.domain.trim_start_matches('.')))
        .collect::<std::collections::HashSet<_>>()
        .len()
}

/// Сколько из `wanted` на самом деле лежит в профиле: движок молча отбрасывает cookie,
/// которые не по правилам.
pub fn stored(wanted: &[Cookie], now: &[Cookie]) -> usize {
    let same = |a: &Cookie, b: &Cookie| {
        a.name == b.name
            && a.value == b.value
            && a.path == b.path
            && a.domain.trim_start_matches('.') == b.domain.trim_start_matches('.')
    };
    wanted
        .iter()
        .filter(|w| now.iter().any(|n| same(w, n)))
        .count()
}

/// Все cookie профиля этого webview. Ответ WebView2 приходит позже, в потоке интерфейса.
#[cfg(windows)]
pub fn read(
    webview: &WebView,
    done: impl FnOnce(anyhow::Result<Vec<Cookie>>) + 'static,
) -> anyhow::Result<()> {
    use webview2_com::GetCookiesCompletedHandler;
    use windows_core::PCWSTR;

    let handler = GetCookiesCompletedHandler::create(Box::new(move |result, list| {
        let read = || -> windows_core::Result<Vec<Cookie>> {
            result?;
            let Some(list) = list else {
                return Ok(Vec::new());
            };
            let mut count = 0;
            // SAFETY: список живой до конца обработчика, вызовы идут в потоке интерфейса.
            unsafe {
                list.Count(&mut count)?;
                (0..count)
                    .map(|at| from_engine(&list.GetValueAtIndex(at)?))
                    .collect()
            }
        };
        done(read().map_err(Into::into));
        Ok(())
    }));
    // SAFETY: webview живой, вызов в потоке интерфейса; обработчик COM держит сам.
    unsafe { manager(webview)?.GetCookies(PCWSTR::null(), &handler)? };
    Ok(())
}

#[cfg(windows)]
pub(super) fn manager(
    webview: &WebView,
) -> windows_core::Result<webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2CookieManager>
{
    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2_2;
    use windows_core::Interface;
    use wry::WebViewExtWindows;
    // SAFETY: ядро webview живое, вызов идёт в потоке интерфейса.
    unsafe { webview.webview().cast::<ICoreWebView2_2>()?.CookieManager() }
}

#[cfg(windows)]
fn from_engine(
    cookie: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Cookie,
) -> windows_core::Result<Cookie> {
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::{
            COREWEBVIEW2_COOKIE_SAME_SITE_KIND_LAX, COREWEBVIEW2_COOKIE_SAME_SITE_KIND_STRICT,
        },
        take_pwstr,
    };
    use windows_core::{BOOL, PWSTR};

    // SAFETY: cookie живой; строки COM отдаёт во владение, `take_pwstr` их освобождает.
    unsafe {
        let text = |get: &dyn Fn(*mut PWSTR) -> windows_core::Result<()>| {
            let mut raw = PWSTR::null();
            get(&mut raw).map(|()| take_pwstr(raw))
        };
        let flag = |get: &dyn Fn(*mut BOOL) -> windows_core::Result<()>| {
            let mut on = BOOL::default();
            get(&mut on).map(|()| on.as_bool())
        };
        let mut same_site = Default::default();
        cookie.SameSite(&mut same_site)?;
        let mut expires = 0.0;
        cookie.Expires(&mut expires)?;
        let session = flag(&|on| cookie.IsSession(on))?;
        let secure = flag(&|on| cookie.IsSecure(on))?;
        Ok(Cookie {
            name: text(&|raw| cookie.Name(raw))?,
            value: text(&|raw| cookie.Value(raw))?,
            domain: text(&|raw| cookie.Domain(raw))?,
            path: text(&|raw| cookie.Path(raw))?,
            secure,
            http_only: flag(&|on| cookie.IsHttpOnly(on))?,
            same_site: match same_site {
                COREWEBVIEW2_COOKIE_SAME_SITE_KIND_LAX => Some(SameSite::Lax),
                COREWEBVIEW2_COOKIE_SAME_SITE_KIND_STRICT => Some(SameSite::Strict),
                _ => unrestricted(secure),
            },
            expires: (!session && expires >= 0.0).then_some(expires),
        })
    }
}

/// Кладёт cookie в профиль этого webview. Что движок отбросил, видно только при чтении.
#[cfg(windows)]
pub fn write(webview: &WebView, cookies: &[Cookie]) -> anyhow::Result<()> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_COOKIE_SAME_SITE_KIND_LAX, COREWEBVIEW2_COOKIE_SAME_SITE_KIND_NONE,
        COREWEBVIEW2_COOKIE_SAME_SITE_KIND_STRICT,
    };
    use windows_core::HSTRING;

    let manager = manager(webview)?;
    for c in cookies {
        // SAFETY: объекты живые, строки живут до конца вызовов.
        let added = unsafe {
            manager
                .CreateCookie(
                    &HSTRING::from(&c.name),
                    &HSTRING::from(&c.value),
                    &HSTRING::from(&c.domain),
                    &HSTRING::from(&c.path),
                )
                .and_then(|cookie| {
                    cookie.SetIsSecure(c.secure)?;
                    cookie.SetIsHttpOnly(c.http_only)?;
                    match c.same_site {
                        Some(SameSite::None) => {
                            cookie.SetSameSite(COREWEBVIEW2_COOKIE_SAME_SITE_KIND_NONE)?;
                        }
                        Some(SameSite::Lax) => {
                            cookie.SetSameSite(COREWEBVIEW2_COOKIE_SAME_SITE_KIND_LAX)?;
                        }
                        Some(SameSite::Strict) => {
                            cookie.SetSameSite(COREWEBVIEW2_COOKIE_SAME_SITE_KIND_STRICT)?;
                        }
                        None => {}
                    }
                    if let Some(at) = c.expires {
                        cookie.SetExpires(at)?;
                    }
                    manager.AddOrUpdateCookie(&cookie)
                })
        };
        // Одна испорченная cookie не мешает остальным; недостачу покажет `stored`.
        if let Err(err) = added {
            eprintln!("cookie не принята движком: {}", err.code());
        }
    }
    Ok(())
}

/// Удаляет cookie из профиля этого webview. Что осталось, видно только при чтении.
#[cfg(windows)]
pub fn remove(webview: &WebView, cookies: &[Cookie]) -> anyhow::Result<()> {
    remove_from(&manager(webview)?, cookies);
    Ok(())
}

#[cfg(windows)]
pub(super) fn remove_from(
    manager: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2CookieManager,
    cookies: &[Cookie],
) {
    use windows_core::HSTRING;

    for c in cookies {
        // SAFETY: объекты живые, строки живут до конца вызовов.
        let removed = unsafe {
            manager
                .CreateCookie(
                    &HSTRING::from(&c.name),
                    &HSTRING::from(&c.value),
                    &HSTRING::from(&c.domain),
                    &HSTRING::from(&c.path),
                )
                .and_then(|cookie| manager.DeleteCookie(&cookie))
        };
        // Одна неудача не мешает остальным; остаток покажет `stored`.
        if let Err(err) = removed {
            eprintln!("cookie не удалена движком: {}", err.code());
        }
    }
}

/// Менеджер cookie того окружения WebKitGTK, где живёт webview.
#[cfg(target_os = "linux")]
pub(super) fn manager(webview: &WebView) -> anyhow::Result<webkit2gtk::CookieManager> {
    use anyhow::Context;
    use webkit2gtk::{WebViewExt, WebsiteDataManagerExt};
    use wry::WebViewExtUnix;
    webview
        .webview()
        .website_data_manager()
        .and_then(|data| data.cookie_manager())
        .context("у WebKitGTK нет менеджера cookie")
}

/// Все cookie профиля этого webview. Ответ WebKitGTK приходит позже, в главном потоке.
///
/// Не `wry::WebView::cookies`: тот теряет точку в начале домена, а без неё вход,
/// общий для поддоменов, вставился бы только на один адрес.
#[cfg(target_os = "linux")]
pub fn read(
    webview: &WebView,
    done: impl FnOnce(anyhow::Result<Vec<Cookie>>) + 'static,
) -> anyhow::Result<()> {
    use gtk::glib::{
        self,
        ffi::{GError, GList, gpointer},
        gobject_ffi::GObject,
        translate::{FromGlibPtrContainer, ToGlibPtr, from_glib_full},
    };
    use webkit2gtk::ffi::WebKitCookieManager;

    // Этих двух функций (WebKitGTK 2.42) в крейте webkit2gtk ещё нет.
    unsafe extern "C" {
        fn webkit_cookie_manager_get_all_cookies(
            manager: *mut WebKitCookieManager,
            cancellable: gpointer,
            callback: unsafe extern "C" fn(*mut GObject, gpointer, gpointer),
            data: gpointer,
        );
        fn webkit_cookie_manager_get_all_cookies_finish(
            manager: *mut WebKitCookieManager,
            result: gpointer,
            error: *mut *mut GError,
        ) -> *mut GList;
    }

    type Done = Box<dyn FnOnce(anyhow::Result<Vec<Cookie>>)>;

    unsafe extern "C" fn finished(source: *mut GObject, result: gpointer, data: gpointer) {
        // SAFETY: `data` — коробка, отданная ниже, WebKit возвращает её один раз и в том
        // же потоке; список и ошибка переходят нам во владение.
        unsafe {
            let done = *Box::from_raw(data.cast::<Done>());
            let mut error = std::ptr::null_mut();
            let list =
                webkit_cookie_manager_get_all_cookies_finish(source.cast(), result, &mut error);
            if error.is_null() {
                let list: Vec<soup::Cookie> = FromGlibPtrContainer::from_glib_full(list);
                done(Ok(list.into_iter().map(from_engine).collect()));
            } else {
                let error: glib::Error = from_glib_full(error);
                done(Err(error.into()));
            }
        }
    }

    let manager = manager(webview)?;
    let done: Box<Done> = Box::new(Box::new(done));
    // SAFETY: менеджер живой, вызов в главном потоке; коробку заберёт `finished`.
    unsafe {
        webkit_cookie_manager_get_all_cookies(
            manager.to_glib_none().0,
            std::ptr::null_mut(),
            finished,
            Box::into_raw(done).cast(),
        );
    }
    Ok(())
}

#[cfg(target_os = "linux")]
fn from_engine(mut c: soup::Cookie) -> Cookie {
    let text = |s: Option<gtk::glib::GString>| s.map(String::from).unwrap_or_default();
    Cookie {
        name: text(c.name()),
        value: text(c.value()),
        domain: text(c.domain()),
        path: text(c.path()),
        secure: c.is_secure(),
        http_only: c.is_http_only(),
        same_site: match c.same_site_policy() {
            soup::SameSitePolicy::Lax => Some(SameSite::Lax),
            soup::SameSitePolicy::Strict => Some(SameSite::Strict),
            _ => unrestricted(c.is_secure()),
        },
        expires: c.expires().map(|at| at.to_unix() as f64),
    }
}

/// Кладёт cookie в профиль этого webview. Что движок отбросил, видно только при чтении.
#[cfg(target_os = "linux")]
pub fn write(webview: &WebView, cookies: &[Cookie]) -> anyhow::Result<()> {
    use webkit2gtk::CookieManagerExt;
    let manager = manager(webview)?;
    for c in cookies {
        let mut cookie = soup::Cookie::new(&c.name, &c.value, &c.domain, &c.path, -1);
        cookie.set_secure(c.secure);
        cookie.set_http_only(c.http_only);
        if let Some(same_site) = c.same_site {
            cookie.set_same_site_policy(match same_site {
                SameSite::None => soup::SameSitePolicy::None,
                SameSite::Lax => soup::SameSitePolicy::Lax,
                SameSite::Strict => soup::SameSitePolicy::Strict,
            });
        }
        if let Some(at) = c.expires
            && let Ok(at) = gtk::glib::DateTime::from_unix_utc(at as i64)
        {
            cookie.set_expires(&at);
        }
        // Недостачу покажет `stored`: чтение встаёт в очередь за этими записями.
        manager.add_cookie(&mut cookie, None::<&gtk::gio::Cancellable>, |_| {});
    }
    Ok(())
}

/// Удаляет cookie из профиля этого webview. Что осталось, видно только при чтении.
#[cfg(target_os = "linux")]
pub fn remove(webview: &WebView, cookies: &[Cookie]) -> anyhow::Result<()> {
    use webkit2gtk::CookieManagerExt;
    let manager = manager(webview)?;
    for c in cookies {
        let mut cookie = soup::Cookie::new(&c.name, &c.value, &c.domain, &c.path, -1);
        manager.delete_cookie(&mut cookie, None::<&gtk::gio::Cancellable>, |_| {});
    }
    Ok(())
}

/// Все cookie профиля этого webview. Ответ WebKit приходит позже, в главном потоке.
///
/// Не `wry::WebView::cookies`: тот ждёт ответа, не отпуская главный поток.
#[cfg(target_os = "macos")]
pub fn read(
    webview: &WebView,
    done: impl FnOnce(anyhow::Result<Vec<Cookie>>) + 'static,
) -> anyhow::Result<()> {
    use objc2_foundation::{NSArray, NSHTTPCookie};

    let done = std::cell::Cell::new(Some(done));
    let handler = block2::RcBlock::new(move |list: std::ptr::NonNull<NSArray<NSHTTPCookie>>| {
        // SAFETY: WebKit передаёт живой список на время вызова.
        let list = unsafe { list.as_ref() };
        if let Some(done) = done.take() {
            done(Ok(list.iter().map(|c| from_engine(&c)).collect()));
        }
    });
    let store = crate::mac::data_store(&crate::mac::raw(webview));
    // SAFETY: хранилище живое, вызов в главном потоке; обработчик WebKit держит сам.
    unsafe { store.httpCookieStore().getAllCookies(&handler) };
    Ok(())
}

#[cfg(target_os = "macos")]
fn from_engine(c: &objc2_foundation::NSHTTPCookie) -> Cookie {
    use objc2_foundation::{NSHTTPCookieSameSiteLax, NSHTTPCookieSameSiteStrict};
    // SAFETY: строки-константы Foundation.
    let (lax, strict) = unsafe { (NSHTTPCookieSameSiteLax, NSHTTPCookieSameSiteStrict) };
    Cookie {
        name: c.name().to_string(),
        value: c.value().to_string(),
        domain: c.domain().to_string(),
        path: c.path().to_string(),
        secure: c.isSecure(),
        http_only: c.isHTTPOnly(),
        same_site: match c.sameSitePolicy() {
            Some(policy) if *policy == *lax => Some(SameSite::Lax),
            Some(policy) if *policy == *strict => Some(SameSite::Strict),
            _ => unrestricted(c.isSecure()),
        },
        expires: c.expiresDate().map(|at| at.timeIntervalSince1970()),
    }
}

/// Наша запись → cookie движка; `None` — движок такую не примет.
#[cfg(target_os = "macos")]
fn to_engine(c: &Cookie) -> Option<objc2::rc::Retained<objc2_foundation::NSHTTPCookie>> {
    use objc2::{rc::Retained, runtime::AnyObject};
    use objc2_foundation::{
        NSCopying, NSDate, NSDictionary, NSHTTPCookie, NSHTTPCookieDomain, NSHTTPCookieExpires,
        NSHTTPCookieName, NSHTTPCookiePath, NSHTTPCookieSameSiteLax, NSHTTPCookieSameSitePolicy,
        NSHTTPCookieSameSiteStrict, NSHTTPCookieSecure, NSHTTPCookieValue, NSString,
    };

    let object = |text: &str| -> Retained<AnyObject> { NSString::from_str(text).into() };
    // SAFETY: ключи — строки-константы Foundation, значения — тех типов, что описаны
    // у ключей (строка или дата).
    unsafe {
        let http_only = NSString::from_str("HttpOnly");
        let mut fields: Vec<(&NSString, Retained<AnyObject>)> = vec![
            (NSHTTPCookieName, object(&c.name)),
            (NSHTTPCookieValue, object(&c.value)),
            (NSHTTPCookieDomain, object(&c.domain)),
            (NSHTTPCookiePath, object(&c.path)),
        ];
        if c.secure {
            fields.push((NSHTTPCookieSecure, object("TRUE")));
        }
        if c.http_only {
            fields.push((&http_only, object("TRUE")));
        }
        match c.same_site {
            Some(SameSite::Lax) => {
                fields.push((
                    NSHTTPCookieSameSitePolicy,
                    NSHTTPCookieSameSiteLax.copy().into(),
                ));
            }
            Some(SameSite::Strict) => {
                fields.push((
                    NSHTTPCookieSameSitePolicy,
                    NSHTTPCookieSameSiteStrict.copy().into(),
                ));
            }
            Some(SameSite::None) | None => {}
        }
        if let Some(at) = c.expires {
            fields.push((
                NSHTTPCookieExpires,
                NSDate::dateWithTimeIntervalSince1970(at).into(),
            ));
        }
        let (keys, values): (Vec<_>, Vec<_>) = fields.into_iter().unzip();
        NSHTTPCookie::cookieWithProperties(&NSDictionary::from_retained_objects(&keys, &values))
    }
}

/// Кладёт cookie в профиль этого webview. Что движок отбросил, видно только при чтении:
/// оно встаёт в очередь за этими записями.
#[cfg(target_os = "macos")]
pub fn write(webview: &WebView, cookies: &[Cookie]) -> anyhow::Result<()> {
    let store = crate::mac::data_store(&crate::mac::raw(webview));
    // SAFETY: чтение свойства живого хранилища.
    let store = unsafe { store.httpCookieStore() };
    for cookie in cookies.iter().filter_map(to_engine) {
        // SAFETY: хранилище и cookie живые, вызов в главном потоке.
        unsafe { store.setCookie_completionHandler(&cookie, None) };
    }
    Ok(())
}

/// Удаляет cookie из профиля этого webview. Что осталось, видно только при чтении.
#[cfg(target_os = "macos")]
pub fn remove(webview: &WebView, cookies: &[Cookie]) -> anyhow::Result<()> {
    let store = crate::mac::data_store(&crate::mac::raw(webview));
    // SAFETY: чтение свойства живого хранилища.
    let store = unsafe { store.httpCookieStore() };
    for cookie in cookies.iter().filter_map(to_engine) {
        // SAFETY: хранилище и cookie живые, вызов в главном потоке.
        unsafe { store.deleteCookie_completionHandler(&cookie, None) };
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cookie(name: &str, domain: &str) -> Cookie {
        Cookie {
            name: name.into(),
            value: "secret-value".into(),
            domain: domain.into(),
            path: "/".into(),
            secure: true,
            http_only: true,
            same_site: Some(SameSite::Lax),
            expires: None,
        }
    }

    #[test]
    fn sites() {
        for (text, want) in [
            ("https://mail.google.com/mail/u/0", Some("google.com")),
            ("www.YouTube.com", Some("youtube.com")),
            ("news.bbc.co.uk", Some("bbc.co.uk")),
            ("http://localhost:8000/x", Some("localhost")),
            ("127.0.0.1:8000", Some("127.0.0.1")),
            ("youtube", None),
            ("", None),
            ("bastion://settings", None),
            ("file:///etc/passwd", None),
        ] {
            assert_eq!(site(text).as_deref(), want, "{text}");
        }
    }

    #[test]
    fn only_this_site() {
        let all = vec![
            cookie("a", ".example.com"),
            cookie("b", "example.com"),
            cookie("c", "accounts.example.com"),
            cookie("d", "notexample.com"),
            cookie("e", ".example.com.evil.ru"),
            cookie("f", ".com"),
        ];
        let names: Vec<_> = of_site(all, "example.com")
            .iter()
            .map(|c| c.name.clone())
            .collect();
        assert_eq!(names, ["a", "b", "c"]);
    }

    #[test]
    fn copied_text_comes_back_the_same() {
        let mut lasting = cookie("lasting", ".example.com");
        lasting.expires = Some(now() + 1000.0);
        lasting.same_site = None;
        let list = vec![cookie("__Host-id", "example.com"), lasting];
        let parsed = parse(&to_text(&list), "example.com").unwrap_or_default();
        assert_eq!(parsed.cookies.len(), 2);
        assert!(parsed.cookies == list);
    }

    #[test]
    fn foreign_expired_and_broken_are_left_out() {
        let text = r#"[
            {"name":"ok","value":"1","domain":".example.com","path":"/"},
            {"name":"other","value":"1","domain":".other.com","path":"/"},
            {"name":"old","value":"1","domain":".example.com","path":"/","expirationDate":1},
            {"name":"split","value":"1;2","domain":".example.com","path":"/"},
            {"value":"1"}, 5
        ]"#;
        let parsed = parse(text, "example.com").unwrap_or_default();
        assert_eq!(parsed.cookies.len(), 1);
        assert_eq!((parsed.foreign, parsed.skipped), (1, 4));
    }

    #[test]
    fn other_programs_format() {
        let text = r#"{"cookies":[{"name":"s","value":"1","domain":"example.com","path":"/",
            "expires":-1,"httpOnly":true,"secure":true,"sameSite":"None"}]}"#;
        let parsed = parse(text, "example.com").unwrap_or_default();
        assert_eq!(parsed.cookies.len(), 1);
        assert_eq!(parsed.cookies[0].expires, None);
        assert_eq!(parsed.cookies[0].same_site, Some(SameSite::None));
    }

    #[test]
    fn header_line() {
        let parsed = parse("Cookie: a=1; __Host-b=x=y", "example.com").unwrap_or_default();
        assert_eq!(parsed.cookies.len(), 2);
        assert_eq!(parsed.cookies[0].domain, ".example.com");
        assert_eq!(parsed.cookies[1].domain, "example.com");
        assert_eq!(parsed.cookies[1].value, "x=y");
        for text in [
            "",
            "привет",
            "https://example.com/?a=1",
            "[]",
            "{}",
            "[1",
            "a=1\nb=2",
        ] {
            assert!(parse(text, "example.com").is_none(), "{text}");
        }
    }

    #[test]
    fn values_never_reach_debug_output() {
        let parsed = parse("session=secret-value", "example.com");
        assert!(!format!("{parsed:?}").contains("secret-value"));
    }
}
