//! macOS: общая прослойка над WebKit и AppKit.
//!
//! wry ставит webview свои делегаты, но знает не обо всём, что нужно браузеру: ход
//! загрузки, ошибки, окна `alert`, вопрос о камере, полный экран, звук. Поэтому
//! делегатом каждого webview становится наш объект [`Hooks`]: что умеет wry, он
//! передаёт дальше, остальное раздаёт модулям вкладок — их функции `install` на
//! macOS просто добавляют сюда свой обработчик.
//!
//! Всё здесь работает только в главном потоке: AppKit и WebKit другого не допускают.

pub mod dialogs;
pub mod download;
pub mod hooks;
pub mod keys;
pub mod menu;
pub mod rules;
pub mod view;
pub mod window;

use objc2::{MainThreadMarker, rc::Retained, runtime::AnyObject};
use objc2_foundation::{NSObjectNSKeyValueCoding, NSString};
use objc2_web_kit::{WKWebView, WKWebsiteDataStore};
use wry::{WebView, WebViewExtMacOS};

pub use hooks::hooks;

/// Webview WebKit за webview wry.
pub fn raw(webview: &WebView) -> Retained<WKWebView> {
    webview.webview().into_super()
}

/// Адрес страницы (пока идёт переход — уже новый).
pub fn url(view: &WKWebView) -> String {
    // SAFETY: чтение свойства живого webview в главном потоке.
    unsafe { view.URL() }
        .and_then(|url| url.absoluteString())
        .map(|url| url.to_string())
        .unwrap_or_default()
}

/// Метка главного потока. `None` — позвали из фонового.
pub fn main_thread() -> Option<MainThreadMarker> {
    MainThreadMarker::new()
}

/// Закрытое свойство webview (`_isPlayingAudio`…): `None`, если в этой версии macOS
/// его нет — обращение к несуществующему ключу уронило бы программу.
pub fn private_bool(view: &WKWebView, getter: &str) -> Option<bool> {
    use objc2::runtime::Sel;
    let name = std::ffi::CString::new(getter).ok()?;
    let selector = Sel::register(&name);
    // SAFETY: `respondsToSelector:` есть у любого NSObject.
    let known: bool = unsafe { objc2::msg_send![view, respondsToSelector: selector] };
    if !known {
        return None;
    }
    // Свойство есть (проверено выше), а KVC вернёт его числом.
    let value: Option<Retained<AnyObject>> = view.valueForKey(&NSString::from_str(getter));
    let number = value?.downcast::<objc2_foundation::NSNumber>().ok()?;
    Some(number.boolValue())
}

/// Процесс, в котором живёт страница webview (закрытое свойство WebKit; нет его — `None`).
pub fn page_process(webview: &WebView) -> Option<u32> {
    let view = raw(webview);
    let selector = objc2::sel!(_webProcessIdentifier);
    // SAFETY: `respondsToSelector:` есть у любого NSObject.
    let known: bool = unsafe { objc2::msg_send![&*view, respondsToSelector: selector] };
    if !known {
        return None;
    }
    let value: Option<Retained<AnyObject>> =
        view.valueForKey(objc2_foundation::ns_string!("_webProcessIdentifier"));
    let number = value?.downcast::<objc2_foundation::NSNumber>().ok()?;
    u32::try_from(number.intValue()).ok().filter(|pid| *pid > 0)
}

/// Хранилища данных сайтов. У WebKit на Mac это не папка, а имя: у каждого профиля
/// Bastion — свои, чтобы тестовый профиль не видел cookies настоящего.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Store {
    Tabs,
    Ui,
    Ai,
}

static PROFILE: std::sync::OnceLock<String> = std::sync::OnceLock::new();

/// Запомнить папку профиля. Звать до первого webview.
pub fn set_profile(root: &std::path::Path) {
    let _ = PROFILE.set(root.to_string_lossy().into_owned());
}

/// Папка скомпилированных правил блокировки WebKit.
pub fn rules_dir() -> std::path::PathBuf {
    std::path::Path::new(PROFILE.get().map_or("", String::as_str)).join("adblock/webkit")
}

/// Имя хранилища для wry: из папки профиля, поэтому между запусками одно и то же.
pub fn store_id(store: Store) -> [u8; 16] {
    use sha2::{Digest, Sha256};
    let kind = match store {
        Store::Tabs => "tabs",
        Store::Ui => "ui",
        Store::Ai => "ai",
    };
    let root = PROFILE.get().map_or("", String::as_str);
    let hash = Sha256::digest(format!("bastion:{kind}:{root}"));
    let mut id = [0u8; 16];
    id.copy_from_slice(&hash[..16]);
    // Вид UUID — «случайный» (версия 4): система проверяет эти биты.
    id[6] = (id[6] & 0x0F) | 0x40;
    id[8] = (id[8] & 0x3F) | 0x80;
    id
}

/// Хранилище webview: его cookies, кэш и прокси.
pub fn data_store(view: &WKWebView) -> Retained<WKWebsiteDataStore> {
    // SAFETY: чтение свойств живого webview в главном потоке.
    unsafe { view.configuration().websiteDataStore() }
}
