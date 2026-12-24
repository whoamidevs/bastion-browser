//! Какой это браузер: обычный Bastion или отдельный Bastion Tor.
//!
//! Bastion Tor — тот же код с возможностью Cargo `tor` (`cargo build --features tor`):
//! всё, что он открывает, идёт только через сеть Tor (см. [`crate::net::tor`]), и
//! выключить это нельзя. Он ставится рядом с Bastion и не делит с ним ничего: свои
//! профиль, папка установки, ярлык, запись в реестре и файл обновления.

/// Сборка Bastion Tor.
pub const TOR: bool = cfg!(feature = "tor");

/// Имя программы: заголовок окна, папка профиля и установки, ярлык, реестр.
pub const NAME: &str = if TOR { "Bastion Tor" } else { "Bastion" };

/// Имя установленного exe без `.exe`.
pub const EXE: &str = if TOR { "bastion-tor" } else { "bastion" };

/// Что скачивает обновление внутри браузера. У Bastion Tor — установщик целиком: вместе
/// с браузером он обновляет и сам Tor.
#[cfg_attr(not(windows), allow(dead_code))]
pub const UPDATE_ASSET: &str = if TOR {
    "Bastion-Tor-Setup-x64.exe"
} else {
    "Bastion-windows-x64.exe"
};
