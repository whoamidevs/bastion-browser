//! Установка в систему и браузер по умолчанию.
//!
//! Windows: копия exe в профиль, ярлык в «Пуске» и регистрация в HKCU — права
//! администратора не нужны. Сделать браузер основным Windows разрешает только
//! пользователю, поэтому открываем нужную страницу параметров.
//!
//! Linux: Bastion ставится пакетом (.deb, pacman), а основным браузером
//! становится через `xdg-settings`.

pub mod clipboard;
pub mod dialog;
pub mod game;
pub mod gpu;
pub mod handoff;
pub mod leftover;
#[cfg(target_os = "linux")]
mod linux;
#[cfg(target_os = "macos")]
mod mac;
pub mod memory;
#[cfg(windows)]
pub mod mixer;
#[cfg(windows)]
mod package;
#[cfg(windows)]
mod refresh;
#[cfg(windows)]
pub mod webview2;
#[cfg(windows)]
mod windows;

#[cfg(windows)]
pub use windows::strip_web_mark;

use std::path::PathBuf;

use serde::Serialize;

/// Этот процесс стал главным окном профиля: отмечаем версию в профиле
/// и в фоне подтягиваем устаревшую установленную копию (Windows).
/// Возвращает прежнюю версию, если Bastion с неё обновился.
pub fn started(paths: &crate::storage::Paths) -> Option<crate::update::Version> {
    let before = handoff::record(paths);
    #[cfg(windows)]
    if !in_store() {
        refresh::spawn();
    }
    before
}

/// Что интерфейс показывает в разделе «Система» и на экране приветствия.
#[derive(Debug, Clone, Serialize)]
pub struct Status {
    pub platform: &'static str,
    pub installed: bool,
    pub default_browser: bool,
    /// Браузеры, из которых можно перенести закладки и историю.
    pub browsers: Vec<crate::storage::import::Found>,
    /// Можно ли установить из самого приложения (на Linux — через пакетный менеджер).
    pub can_install: bool,
    /// Этот запуск — в режиме Tor.
    pub tor: bool,
    /// `tor` стоит вместе с Bastion: режим можно включить.
    pub tor_ready: bool,
    /// Поставлен из Microsoft Store: обновляет его магазин.
    pub store: bool,
    pub version: &'static str,
    /// Что увидят сайты с каждым пресетом User-Agent (`default` — строка движка).
    pub agents: Vec<(crate::tabs::identity::Agent, String)>,
}

pub fn status() -> Status {
    Status {
        platform: std::env::consts::OS,
        installed: is_installed(),
        default_browser: is_default_browser(),
        browsers: crate::storage::import::detect(),
        can_install: cfg!(windows) && !in_store(),
        tor: crate::net::tor_on(),
        tor_ready: crate::net::tor::home().is_some(),
        store: in_store(),
        version: crate::update::current_string(),
        agents: crate::tabs::identity::presets(),
    }
}

/// Bastion запущен из пакета Microsoft Store.
#[cfg(windows)]
pub fn in_store() -> bool {
    package::active()
}

#[cfg(not(windows))]
pub fn in_store() -> bool {
    false
}

/// Папка профиля в пакете Microsoft Store.
#[cfg(windows)]
pub fn store_profile() -> Option<PathBuf> {
    package::profile()
}

#[cfg(not(windows))]
pub fn store_profile() -> Option<PathBuf> {
    None
}

/// Программа из пакета Microsoft Store: там её не скачивают.
#[cfg(windows)]
pub fn bundled(name: &str) -> Option<PathBuf> {
    package::bundled(name)
}

#[cfg(not(windows))]
pub fn bundled(_name: &str) -> Option<PathBuf> {
    None
}

/// `%LOCALAPPDATA%\Programs\Bastion\bastion.exe`
#[cfg_attr(not(windows), allow(dead_code))]
pub fn install_path() -> Option<PathBuf> {
    let base = directories::BaseDirs::new()?;
    Some(
        base.data_local_dir()
            .join("Programs")
            .join("Bastion")
            .join("bastion.exe"),
    )
}

#[cfg(windows)]
pub fn is_installed() -> bool {
    if in_store() {
        return true;
    }
    let (Ok(current), Some(target)) = (std::env::current_exe(), install_path()) else {
        return false;
    };
    same_file(&current, &target)
}

/// На Mac «установлен» — значит лежит в «Программах», а не запущен из образа .dmg.
#[cfg(target_os = "macos")]
pub fn is_installed() -> bool {
    let home = std::env::var_os("HOME").map(|home| PathBuf::from(home).join("Applications"));
    std::env::current_exe().is_ok_and(|exe| {
        exe.starts_with("/Applications") || home.is_some_and(|home| exe.starts_with(home))
    })
}

/// На Linux «установлен» — значит лежит там, куда его кладёт пакет.
#[cfg(target_os = "linux")]
pub fn is_installed() -> bool {
    std::env::current_exe().is_ok_and(|p| p.starts_with("/usr") || p.starts_with("/opt"))
}

fn same_file(a: &std::path::Path, b: &std::path::Path) -> bool {
    match (a.canonicalize(), b.canonicalize()) {
        (Ok(a), Ok(b)) => a == b,
        _ => false,
    }
}

#[cfg(windows)]
pub use self::windows::{install, is_default_browser, uninstall};

/// Делает Bastion браузером по умолчанию. `Ok(true)` — готово сразу,
/// `Ok(false)` — открыты системные параметры, выбор за пользователем.
#[cfg(windows)]
pub fn make_default() -> anyhow::Result<bool> {
    self::windows::open_default_apps()?;
    Ok(false)
}

#[cfg(target_os = "linux")]
pub use self::linux::{is_default_browser, make_default};

#[cfg(not(windows))]
pub fn install() -> anyhow::Result<PathBuf> {
    anyhow::bail!("на этой системе Bastion ставится через пакетный менеджер")
}

#[cfg(not(windows))]
pub fn uninstall() -> anyhow::Result<()> {
    anyhow::bail!("на этой системе Bastion удаляется через пакетный менеджер")
}

#[cfg(target_os = "macos")]
pub use self::mac::{is_default_browser, make_default};
