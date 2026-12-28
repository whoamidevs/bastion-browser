//! Пароль и cookie в буфер обмена: ненадолго и мимо журнала буфера. И чтение текста из
//! буфера — для вставки cookie.
//!
//! Windows: вместе с текстом кладём форматы, по которым система и программы-мониторы
//! пропускают содержимое: `ExcludeClipboardContentFromMonitorProcessing`,
//! `CanIncludeInClipboardHistory` = 0 (журнал Win+V) и `CanUploadToCloudClipboard` = 0
//! (буфер на других устройствах). Через [`CLEAR_AFTER`] буфер очищается, если в нём
//! всё ещё этот пароль (номер изменения буфера тот же), и при выходе из Bastion тоже.
//!
//! macOS: пометка `org.nspasteboard.ConcealedType` (её понимают программы-журналы
//! буфера), а текст остаётся на этом Mac: на другие устройства Apple он не уходит.
//!
//! Linux: буфер GTK с текстом и пометкой `x-kde-passwordManagerHint: secret` (её
//! понимает Klipper); через то же время очищается, если он всё ещё наш.

use std::time::Duration;

use tao::window::Window;
use zeroize::Zeroizing;

/// Через сколько пароль пропадает из буфера.
pub const CLEAR_AFTER: Duration = Duration::from_secs(30);

/// Через сколько пропадают cookie: их ещё нужно успеть вставить в другом браузере.
pub const CLEAR_COOKIES_AFTER: Duration = Duration::from_secs(120);

/// Кладёт пароль в буфер обмена (см. описание модуля); `false` — не получилось.
pub fn copy_secret(window: &Window, text: &str) -> bool {
    copy_secret_for(window, text, CLEAR_AFTER)
}

/// То же, но буфер очистится через `after`.
pub fn copy_secret_for(window: &Window, text: &str, after: Duration) -> bool {
    #[cfg(windows)]
    {
        use tao::platform::windows::WindowExtWindows;
        imp::copy_secret(window.hwnd(), text, after)
    }
    #[cfg(target_os = "linux")]
    {
        let _ = window;
        imp::copy_secret(text, after)
    }
    #[cfg(target_os = "macos")]
    {
        let _ = window;
        imp::copy_secret(text, after)
    }
}

/// Текст из буфера обмена не длиннее `max` байт UTF-8; `None` — текста нет или он длиннее.
pub fn read_text(window: &Window, max: usize) -> Option<Zeroizing<String>> {
    #[cfg(windows)]
    let text = {
        use tao::platform::windows::WindowExtWindows;
        imp::read_text(window.hwnd(), max)
    };
    #[cfg(target_os = "linux")]
    let text = {
        let _ = window;
        imp::read_text()
    };
    #[cfg(target_os = "macos")]
    let text = {
        let _ = window;
        imp::read_text()
    };
    text.filter(|text| !text.is_empty() && text.len() <= max)
}

/// Выход из Bastion: пароль, который ещё лежит в буфере, убираем сразу.
pub fn clear_now() {
    #[cfg(any(windows, target_os = "macos"))]
    imp::clear_now();
}

#[cfg(target_os = "macos")]
mod imp {
    use std::{cell::Cell, time::Duration};

    use objc2_app_kit::{NSPasteboard, NSPasteboardContentsOptions, NSPasteboardTypeString};
    use objc2_foundation::{NSArray, NSString, NSTimer};
    use zeroize::Zeroizing;

    thread_local! {
        /// Номер изменения буфера, когда в нём наш секрет; 0 — нашего там нет.
        static OURS: Cell<isize> = const { Cell::new(0) };
    }

    pub fn copy_secret(text: &str, after: Duration) -> bool {
        let board = NSPasteboard::generalPasteboard();
        let concealed = NSString::from_str("org.nspasteboard.ConcealedType");
        board.prepareForNewContentsWithOptions(NSPasteboardContentsOptions::CurrentHostOnly);
        // SAFETY: имена типов — строки-константы; хозяина у содержимого нет.
        let put = unsafe {
            board.addTypes_owner(
                &NSArray::from_slice(&[NSPasteboardTypeString, &*concealed]),
                None,
            );
            board.setString_forType(&NSString::from_str(text), NSPasteboardTypeString)
        };
        board.setString_forType(&NSString::from_str(""), &concealed);
        if !put {
            return false;
        }
        let mark = board.changeCount();
        OURS.set(mark);
        let clear = block2::RcBlock::new(move |_: std::ptr::NonNull<NSTimer>| {
            if OURS.get() == mark {
                clear_now();
            }
        });
        // SAFETY: таймер — в цикле главного потока, блок он держит сам.
        unsafe {
            NSTimer::scheduledTimerWithTimeInterval_repeats_block(
                after.as_secs_f64(),
                false,
                &clear,
            );
        }
        true
    }

    /// Убрать секрет, если в буфере всё ещё он.
    pub fn clear_now() {
        let mark = OURS.replace(0);
        let board = NSPasteboard::generalPasteboard();
        if mark != 0 && board.changeCount() == mark {
            board.clearContents();
        }
    }

    pub fn read_text() -> Option<Zeroizing<String>> {
        // SAFETY: имя типа — строка-константа.
        let kind = unsafe { NSPasteboardTypeString };
        NSPasteboard::generalPasteboard()
            .stringForType(kind)
            .map(|text| Zeroizing::new(text.to_string()))
    }
}

#[cfg(windows)]
mod imp {
    use std::{
        ffi::c_void,
        iter,
        sync::atomic::{AtomicU32, Ordering},
        time::Duration,
    };

    use zeroize::{Zeroize, Zeroizing};

    #[link(name = "user32")]
    unsafe extern "system" {
        fn OpenClipboard(owner: isize) -> i32;
        fn CloseClipboard() -> i32;
        fn EmptyClipboard() -> i32;
        fn GetClipboardData(format: u32) -> isize;
        fn SetClipboardData(format: u32, data: isize) -> isize;
        fn RegisterClipboardFormatW(name: *const u16) -> u32;
        fn GetClipboardSequenceNumber() -> u32;
    }
    #[link(name = "kernel32")]
    unsafe extern "system" {
        fn GlobalAlloc(flags: u32, bytes: usize) -> isize;
        fn GlobalLock(memory: isize) -> *mut c_void;
        fn GlobalSize(memory: isize) -> usize;
        fn GlobalUnlock(memory: isize) -> i32;
        fn GlobalFree(memory: isize) -> isize;
    }

    const CF_UNICODETEXT: u32 = 13;
    const GMEM_MOVEABLE: u32 = 0x0002;
    /// DWORD 0: «нельзя».
    const NO: [u8; 4] = [0; 4];

    /// Номер изменения буфера сразу после того, как в нём оказался пароль; 0 — пароля
    /// там нет (или он уже не наш).
    static OURS: AtomicU32 = AtomicU32::new(0);

    pub fn copy_secret(owner: isize, text: &str, after: Duration) -> bool {
        let mut bytes: Vec<u8> = text
            .encode_utf16()
            .chain(iter::once(0))
            .flat_map(u16::to_le_bytes)
            .collect();
        let done = open(owner) && {
            // SAFETY: буфер открыт этим потоком до `CloseClipboard` ниже.
            let mut ok = unsafe { EmptyClipboard() } != 0 && put(CF_UNICODETEXT, &bytes);
            for name in [
                "ExcludeClipboardContentFromMonitorProcessing",
                "CanIncludeInClipboardHistory",
                "CanUploadToCloudClipboard",
            ] {
                ok = ok && put(format(name), &NO);
            }
            // SAFETY: как выше. Пароль без пометок в буфере не оставляем.
            unsafe {
                if !ok {
                    EmptyClipboard();
                }
                CloseClipboard();
            }
            ok
        };
        bytes.zeroize();
        if !done {
            return false;
        }
        // SAFETY: без аргументов, только читает номер.
        let seq = unsafe { GetClipboardSequenceNumber() };
        OURS.store(seq, Ordering::SeqCst);
        if seq != 0 {
            let _ = std::thread::Builder::new()
                .name("bastion-clipboard".into())
                .spawn(move || {
                    std::thread::sleep(after);
                    clear_if_ours(seq);
                });
        }
        true
    }

    pub fn read_text(owner: isize, max: usize) -> Option<Zeroizing<String>> {
        if !open(owner) {
            return None;
        }
        // SAFETY: буфер открыт этим потоком; память принадлежит ему и не меняется, пока он
        // открыт, а читаем не дальше её размера.
        unsafe {
            let memory = GetClipboardData(CF_UNICODETEXT);
            let source = if memory == 0 {
                std::ptr::null_mut()
            } else {
                GlobalLock(memory)
            };
            let text = (!source.is_null()).then(|| {
                let units = (GlobalSize(memory) / 2).min(max + 1);
                let wide = std::slice::from_raw_parts(source.cast::<u16>(), units);
                let end = wide.iter().position(|&u| u == 0).unwrap_or(units);
                let text = Zeroizing::new(String::from_utf16_lossy(&wide[..end]));
                GlobalUnlock(memory);
                text
            });
            CloseClipboard();
            text
        }
    }

    pub fn clear_now() {
        let seq = OURS.load(Ordering::SeqCst);
        if seq != 0 {
            clear_if_ours(seq);
        }
    }

    /// Буфер с тех пор никто не менял — в нём наш пароль: очищаем.
    fn clear_if_ours(seq: u32) {
        // SAFETY: без аргументов, только читает номер.
        if OURS.load(Ordering::SeqCst) != seq || unsafe { GetClipboardSequenceNumber() } != seq {
            return;
        }
        if open(0) {
            // SAFETY: буфер открыт этим потоком.
            unsafe {
                EmptyClipboard();
                CloseClipboard();
            }
        }
        let _ = OURS.compare_exchange(seq, 0, Ordering::SeqCst, Ordering::SeqCst);
    }

    /// Буфер бывает ненадолго занят другой программой — несколько попыток.
    fn open(owner: isize) -> bool {
        for _ in 0..10 {
            // SAFETY: окно-владелец живое (или 0 — без владельца).
            if unsafe { OpenClipboard(owner) } != 0 {
                return true;
            }
            std::thread::sleep(Duration::from_millis(10));
        }
        false
    }

    fn format(name: &str) -> u32 {
        let name: Vec<u16> = name.encode_utf16().chain(iter::once(0)).collect();
        // SAFETY: строка с нулём в конце живёт до конца вызова.
        unsafe { RegisterClipboardFormatW(name.as_ptr()) }
    }

    /// Данные формата `format` в открытый буфер. Память после удачного
    /// `SetClipboardData` принадлежит системе.
    fn put(format: u32, bytes: &[u8]) -> bool {
        if format == 0 {
            return false;
        }
        // SAFETY: память выделена здесь же и не меньше `bytes`; при ошибке её
        // освобождаем сами, иначе её освободит система вместе с содержимым буфера.
        unsafe {
            let memory = GlobalAlloc(GMEM_MOVEABLE, bytes.len().max(1));
            if memory == 0 {
                return false;
            }
            let target = GlobalLock(memory);
            if target.is_null() {
                GlobalFree(memory);
                return false;
            }
            std::ptr::copy_nonoverlapping(bytes.as_ptr(), target.cast::<u8>(), bytes.len());
            GlobalUnlock(memory);
            if SetClipboardData(format, memory) == 0 {
                GlobalFree(memory);
                return false;
            }
        }
        true
    }
}

#[cfg(target_os = "linux")]
mod imp {
    use std::{cell::Cell, rc::Rc, time::Duration};

    use gtk::{SelectionData, TargetEntry, TargetFlags, gdk, glib};
    use zeroize::Zeroizing;

    const TEXT: u32 = 0;
    const HINT: u32 = 1;
    const HINT_TARGET: &str = "x-kde-passwordManagerHint";

    /// То, что отдаём в буфер. GTK держит его, пока буфер наш, и отпускает, когда
    /// там окажется что-то другое — тогда флаг `owned` опускается.
    struct Held {
        text: Zeroizing<String>,
        owned: Rc<Cell<bool>>,
    }

    impl Held {
        fn answer(&self, data: &SelectionData, info: u32) {
            if info == HINT {
                data.set(&gdk::Atom::intern(HINT_TARGET), 8, b"secret");
            } else {
                let _ = data.set_text(&self.text);
            }
        }
    }

    impl Drop for Held {
        fn drop(&mut self) {
            self.owned.set(false);
        }
    }

    pub fn read_text() -> Option<Zeroizing<String>> {
        gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD)
            .wait_for_text()
            .map(|text| Zeroizing::new(text.into()))
    }

    pub fn copy_secret(text: &str, after: Duration) -> bool {
        let clipboard = gtk::Clipboard::get(&gdk::SELECTION_CLIPBOARD);
        let targets = [
            TargetEntry::new("UTF8_STRING", TargetFlags::empty(), TEXT),
            TargetEntry::new("text/plain;charset=utf-8", TargetFlags::empty(), TEXT),
            TargetEntry::new("STRING", TargetFlags::empty(), TEXT),
            TargetEntry::new("TEXT", TargetFlags::empty(), TEXT),
            TargetEntry::new(HINT_TARGET, TargetFlags::empty(), HINT),
        ];
        let owned = Rc::new(Cell::new(true));
        let held = Held {
            text: Zeroizing::new(text.to_owned()),
            owned: Rc::clone(&owned),
        };
        if !clipboard.set_with_data(&targets, move |_, data, info| held.answer(data, info)) {
            return false;
        }
        let seconds = u32::try_from(after.as_secs()).unwrap_or(30);
        glib::timeout_add_seconds_local_once(seconds, move || {
            if owned.get() {
                clipboard.clear();
            }
        });
        true
    }
}
