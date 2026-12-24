//! Пакет MSIX из Microsoft Store (Windows).
//!
//! Пакет ставит, обновляет и удаляет сам магазин, а папка с программой закрыта
//! от записи. Поэтому Bastion в пакете не обновляет и не регистрирует себя сам,
//! а программы для WARP берёт из пакета, а не скачивает.

use std::{path::PathBuf, sync::OnceLock};

#[link(name = "kernel32")]
unsafe extern "system" {
    fn GetCurrentPackageFamilyName(len: *mut u32, name: *mut u16) -> i32;
    fn GetCurrentApplicationUserModelId(len: *mut u32, id: *mut u16) -> i32;
}

/// Семейство пакета (`Имя_хешиздателя`); `None` — Bastion запущен не из пакета.
fn family() -> Option<&'static str> {
    static FAMILY: OnceLock<Option<String>> = OnceLock::new();
    FAMILY
        .get_or_init(|| identity(GetCurrentPackageFamilyName))
        .as_deref()
}

/// Имя приложения для Windows (`Семейство!Bastion`).
pub fn app_id() -> Option<String> {
    identity(GetCurrentApplicationUserModelId)
}

fn identity(ask: unsafe extern "system" fn(*mut u32, *mut u16) -> i32) -> Option<String> {
    // Семейство — до 64 знаков, имя приложения — до 129.
    let mut buf = [0u16; 256];
    let mut len = buf.len() as u32;
    // SAFETY: буфер и его длина — локальные переменные.
    if unsafe { ask(&mut len, buf.as_mut_ptr()) } != 0 {
        return None;
    }
    // Длина вместе с нулём на конце.
    String::from_utf16(buf.get(..(len as usize).checked_sub(1)?)?).ok()
}

pub fn active() -> bool {
    family().is_some()
}

/// Папка профиля внутри данных пакета. Обычную `%LOCALAPPDATA%\Bastion` Windows
/// для пакета подменяет: файлы оказались бы не там, где их ждут другие программы.
/// Эту она не подменяет и сама убирает при удалении Bastion.
pub fn profile() -> Option<PathBuf> {
    let base = directories::BaseDirs::new()?;
    Some(
        base.data_local_dir()
            .join("Packages")
            .join(family()?)
            .join("LocalState")
            .join("data"),
    )
}

/// Программа, которая лежит в пакете рядом с `bastion.exe`.
pub fn bundled(name: &str) -> Option<PathBuf> {
    if !active() {
        return None;
    }
    let path = std::env::current_exe().ok()?.with_file_name(name);
    path.is_file().then_some(path)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plain_exe_is_not_a_package() {
        assert!(!active());
        assert_eq!(app_id(), None);
        assert_eq!(profile(), None);
        assert_eq!(bundled("usque.exe"), None);
    }
}
