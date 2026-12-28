//! macOS: Bastion — браузер по умолчанию.

use objc2_app_kit::NSWorkspace;
use objc2_foundation::{NSBundle, NSString, NSURL, ns_string};

/// Ссылки `https:` система открывает этой программой.
pub fn is_default_browser() -> bool {
    let Some(ours) = NSBundle::mainBundle().bundleIdentifier() else {
        return false;
    };
    NSURL::URLWithString(ns_string!("https://example.com"))
        .and_then(|url| NSWorkspace::sharedWorkspace().URLForApplicationToOpenURL(&url))
        .and_then(|app| NSBundle::bundleWithURL(&app))
        .and_then(|app| app.bundleIdentifier())
        .is_some_and(|id| id == ours)
}

/// Просит систему открывать ссылки в Bastion. Согласие macOS спрашивает своим окошком,
/// поэтому ответ всегда «выбор за человеком».
pub fn make_default() -> anyhow::Result<bool> {
    let bundle = NSBundle::mainBundle();
    // Запущен не из Bastion.app (сборка из исходников): выбрать его система не сможет.
    anyhow::ensure!(
        bundle.bundleIdentifier().is_some(),
        "установите Bastion в «Программы» и запустите оттуда"
    );
    let app: objc2::rc::Retained<NSURL> = bundle.bundleURL();
    for scheme in ["http", "https"] {
        NSWorkspace::sharedWorkspace()
            .setDefaultApplicationAtURL_toOpenURLsWithScheme_completionHandler(
                &app,
                &NSString::from_str(scheme),
                None,
            );
    }
    Ok(false)
}
