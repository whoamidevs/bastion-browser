//! Горячие клавиши на macOS.
//!
//! WebKit не сообщает о клавишах до страницы, а строка меню узнаёт о них после неё.
//! Поэтому сочетания ловит монитор событий самого приложения: он видит нажатие раньше
//! всех окон, и сайт не может ни подделать его, ни заблокировать.
//!
//! Вместо Ctrl — Cmd, как во всех браузерах на Mac. Клавиши, у которых там своё место
//! (Cmd+H прячет программу, Cmd+M сворачивает окно, Alt+стрелки ходят по словам),
//! остаются системе.

use std::cell::RefCell;

use block2::RcBlock;
use objc2::{MainThreadMarker, rc::Retained, runtime::AnyObject};
use objc2_app_kit::{NSEvent, NSEventMask, NSEventModifierFlags, NSWindow};
use tao::event_loop::EventLoopProxy;

use crate::{events::UserEvent, ui::hotkeys::Hotkey};

const VK_TAB: u32 = 0x09;
const VK_LEFT: u32 = 0x25;
const VK_RIGHT: u32 = 0x27;
const VK_BACKTICK: u32 = 0xC0;
const VK_BRACKET_LEFT: u32 = 0xDB;
const VK_BRACKET_RIGHT: u32 = 0xDD;

thread_local! {
    /// Монитор живёт, пока жив этот объект.
    static MONITOR: RefCell<Option<Retained<AnyObject>>> = const { RefCell::new(None) };
}

/// Начать ловить сочетания во всех окнах браузера. Второй вызов ничего не меняет.
pub fn install(events: EventLoopProxy<UserEvent>) {
    if MONITOR.with_borrow(Option::is_some) {
        return;
    }
    let handler = RcBlock::new(move |event: std::ptr::NonNull<NSEvent>| -> *mut NSEvent {
        let pass = event.as_ptr();
        // SAFETY: AppKit передаёт живое событие на время вызова.
        let event = unsafe { event.as_ref() };
        let Some(hotkey) = hotkey(event) else {
            return pass;
        };
        let _ = events.send_event(UserEvent::Hotkey(hotkey));
        if hotkey.consumes() {
            std::ptr::null_mut()
        } else {
            pass
        }
    });
    // SAFETY: обработчик возвращает либо то же событие, либо nil — как и требуется.
    let monitor = unsafe {
        NSEvent::addLocalMonitorForEventsMatchingMask_handler(NSEventMask::KeyDown, &handler)
    };
    if monitor.is_none() {
        eprintln!("горячие клавиши недоступны: система не дала следить за клавиатурой");
    }
    MONITOR.set(monitor);
}

/// Окно браузера, а не диалог, лист с вопросом или видео на весь экран: у них клавиши свои.
pub fn is_ours(window: &NSWindow) -> bool {
    // Не по имени самого класса: наблюдателям (KVO) система подставляет окну свой,
    // `NSKVONotifying_TaoWindow`.
    let mut class = Some(AsRef::<AnyObject>::as_ref(window).class());
    while let Some(c) = class {
        if c.name().to_bytes() == b"TaoWindow" {
            return window.attachedSheet().is_none();
        }
        class = c.superclass();
    }
    false
}

fn hotkey(event: &NSEvent) -> Option<Hotkey> {
    let window = event.window(MainThreadMarker::new()?)?;
    if !is_ours(&window) {
        return None;
    }
    let flags = event.modifierFlags();
    let typed = event
        .charactersIgnoringModifiers()
        .map(|text| text.to_string())
        .unwrap_or_default();
    pressed(
        virtual_key(event.keyCode(), &typed)?,
        flags.contains(NSEventModifierFlags::Command),
        flags.contains(NSEventModifierFlags::Control),
        flags.contains(NSEventModifierFlags::Shift),
        flags.contains(NSEventModifierFlags::Option),
    )
}

/// Клавиша → код в стиле Windows, как в [`Hotkey::from_vk`]. Буква — та, что напечатана
/// в текущей раскладке, а если она не латинская (русская) — та, что на этом месте в
/// английской: Cmd+T работает в любой.
fn virtual_key(code: u16, typed: &str) -> Option<u32> {
    let mut letters = typed.chars();
    if let (Some(letter), None) = (letters.next(), letters.next())
        && letter.is_ascii_alphabetic()
    {
        return Some(u32::from(letter.to_ascii_uppercase()));
    }
    let letter = |c: u8| u32::from(c);
    Some(match code {
        0 => letter(b'A'),
        1 => letter(b'S'),
        2 => letter(b'D'),
        3 => letter(b'F'),
        4 => letter(b'H'),
        5 => letter(b'G'),
        6 => letter(b'Z'),
        7 => letter(b'X'),
        8 => letter(b'C'),
        9 => letter(b'V'),
        11 => letter(b'B'),
        12 => letter(b'Q'),
        13 => letter(b'W'),
        14 => letter(b'E'),
        15 => letter(b'R'),
        16 => letter(b'Y'),
        17 => letter(b'T'),
        18 => letter(b'1'),
        19 => letter(b'2'),
        20 => letter(b'3'),
        21 => letter(b'4'),
        22 => letter(b'6'),
        23 => letter(b'5'),
        24 => 0xBB,
        25 => letter(b'9'),
        26 => letter(b'7'),
        27 => 0xBD,
        28 => letter(b'8'),
        29 => letter(b'0'),
        30 => VK_BRACKET_RIGHT,
        31 => letter(b'O'),
        32 => letter(b'U'),
        33 => VK_BRACKET_LEFT,
        34 => letter(b'I'),
        35 => letter(b'P'),
        37 => letter(b'L'),
        38 => letter(b'J'),
        40 => letter(b'K'),
        43 => 0xBC,
        45 => letter(b'N'),
        46 => letter(b'M'),
        48 => VK_TAB,
        50 => VK_BACKTICK,
        53 => 0x1B,
        // Цифровой блок: +, −, 0.
        69 => 0x6B,
        78 => 0x6D,
        82 => 0x60,
        96 => 0x74,
        103 => 0x7A,
        111 => 0x7B,
        118 => 0x73,
        123 => VK_LEFT,
        124 => VK_RIGHT,
        _ => return None,
    })
}

/// Нажатое на Mac сочетание → действие.
fn pressed(vk: u32, cmd: bool, ctrl: bool, shift: bool, alt: bool) -> Option<Hotkey> {
    let is = |c: u8| vk == u32::from(c);
    match (cmd, ctrl, alt) {
        // Ctrl — только то, что и на Mac с ним: вкладки по кругу и обзор по Ctrl+`.
        (false, true, false) if vk == VK_TAB => Some(if shift {
            Hotkey::PrevTab
        } else {
            Hotkey::NextTab
        }),
        (false, true, false) if vk == VK_BACKTICK => Hotkey::pressed(vk, true, shift, false),
        (true, true, false) if is(b'F') && !shift => Some(Hotkey::Fullscreen),
        (true, false, true) if !shift => {
            if is(b'I') {
                Some(Hotkey::DevTools)
            } else if vk == VK_LEFT {
                Some(Hotkey::PrevSpace)
            } else if vk == VK_RIGHT {
                Some(Hotkey::NextSpace)
            } else {
                None
            }
        }
        (true, false, false) => match vk {
            VK_BRACKET_LEFT if shift => Some(Hotkey::PrevTab),
            VK_BRACKET_RIGHT if shift => Some(Hotkey::NextTab),
            VK_BRACKET_LEFT => Some(Hotkey::Back),
            VK_BRACKET_RIGHT => Some(Hotkey::Forward),
            // Cmd+Tab и Cmd+` переключают программы и окна.
            VK_TAB | VK_BACKTICK => None,
            _ if is(b'Y') && !shift => Some(Hotkey::History),
            _ if is(b'J') => Some(Hotkey::Downloads),
            // Cmd+M сворачивает окно, поэтому звук — с Shift.
            _ if is(b'M') => shift.then_some(Hotkey::Mute),
            _ if is(b'H') || is(b'Q') => None,
            _ => Hotkey::pressed(vk, true, shift, false),
        },
        (false, false, false) => Hotkey::pressed(vk, false, shift, false),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cmd(key: u8, shift: bool) -> Option<Hotkey> {
        pressed(u32::from(key), true, false, shift, false)
    }

    #[test]
    fn command_instead_of_ctrl() {
        assert_eq!(cmd(b'T', false), Some(Hotkey::NewTab));
        assert_eq!(cmd(b'T', true), Some(Hotkey::RestoreTab));
        assert_eq!(cmd(b'W', false), Some(Hotkey::CloseTab));
        assert_eq!(cmd(b'3', false), Some(Hotkey::SelectTab(3)));
        assert_eq!(cmd(b'Y', false), Some(Hotkey::History));
        assert_eq!(cmd(b'M', true), Some(Hotkey::Mute));
        // Своё место на Mac: спрятать, свернуть, закрыть программу.
        for key in *b"HMQ" {
            assert_eq!(cmd(key, false), None);
        }
        // Правка текста — дело страницы и меню.
        for key in *b"ACVXZ" {
            assert_eq!(cmd(key, false), None);
        }
        // Ctrl+T на Mac меняет местами буквы, новой вкладки не открывает.
        assert_eq!(pressed(u32::from(b'T'), false, true, false, false), None);
    }

    #[test]
    fn tabs_history_and_spaces() {
        assert_eq!(
            pressed(VK_TAB, false, true, false, false),
            Some(Hotkey::NextTab)
        );
        assert_eq!(
            pressed(VK_TAB, false, true, true, false),
            Some(Hotkey::PrevTab)
        );
        assert_eq!(
            pressed(VK_BRACKET_LEFT, true, false, false, false),
            Some(Hotkey::Back)
        );
        // Alt+стрелка ходит по словам, Cmd+стрелка — к краю строки.
        assert_eq!(pressed(VK_LEFT, false, false, false, true), None);
        assert_eq!(pressed(VK_LEFT, true, false, false, false), None);
        assert_eq!(
            pressed(VK_LEFT, true, false, false, true),
            Some(Hotkey::PrevSpace)
        );
    }

    #[test]
    fn letters_of_any_layout() {
        // Русская «е» — на месте T; французская AZERTY печатает A на месте Q.
        assert_eq!(virtual_key(17, "е"), Some(u32::from(b'T')));
        assert_eq!(virtual_key(12, "a"), Some(u32::from(b'A')));
        assert_eq!(virtual_key(33, "{"), Some(VK_BRACKET_LEFT));
        assert_eq!(virtual_key(200, ""), None);
    }
}
