//! Окна браузера на Mac: родные кнопки, скругление и тень системы, а полоса заголовка
//! прозрачна — под ней вкладки Bastion.

use objc2_app_kit::{NSAppearance, NSAppearanceNameAqua, NSAppearanceNameDarkAqua, NSApplication};
use tao::{dpi::LogicalPosition, platform::macos::WindowBuilderExtMacOS, window::WindowBuilder};

/// Где стоят кнопки окна: по середине полосы вкладок (см. `#top` в `ui/index.html`).
const BUTTONS: LogicalPosition<f64> = LogicalPosition { x: 14.0, y: 20.0 };

/// Вид окна браузера.
pub fn style(builder: WindowBuilder) -> WindowBuilder {
    builder
        .with_decorations(true)
        .with_title_hidden(true)
        .with_titlebar_transparent(true)
        .with_fullsize_content_view(true)
        .with_traffic_light_inset(BUTTONS)
        // Вкладки у Bastion свои: системные собрали бы его окна в одно.
        .with_automatic_window_tabbing(false)
}

/// Светлый или тёмный вид всей программы: меню, диалоги и `prefers-color-scheme` сайтов.
pub fn set_theme(dark: bool) {
    let Some(mtm) = super::main_thread() else {
        return;
    };
    // SAFETY: имена — строки-константы AppKit.
    let name = unsafe {
        if dark {
            NSAppearanceNameDarkAqua
        } else {
            NSAppearanceNameAqua
        }
    };
    NSApplication::sharedApplication(mtm)
        .setAppearance(NSAppearance::appearanceNamed(name).as_deref());
}
