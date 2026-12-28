//! Строка меню наверху экрана.
//!
//! Без неё на Mac не работают даже Cmd+C и Cmd+V: правку текста системе приносит
//! меню «Правка». Остальные пункты делают то же, что горячие клавиши.

use objc2::{MainThreadMarker, MainThreadOnly, rc::Retained, runtime::Sel, sel};
use objc2_app_kit::{NSApplication, NSEventModifierFlags, NSMenu, NSMenuItem};
use objc2_foundation::NSString;
use tao::event_loop::EventLoopProxy;

use super::{keys, view::menu_item};
use crate::{events::UserEvent, ui::hotkeys::Hotkey};

const CMD: NSEventModifierFlags = NSEventModifierFlags::Command;

fn shift() -> NSEventModifierFlags {
    CMD.union(NSEventModifierFlags::Shift)
}

struct Builder {
    mtm: MainThreadMarker,
    events: EventLoopProxy<UserEvent>,
}

impl Builder {
    fn menu(&self, bar: &NSMenu, title: &str) -> Retained<NSMenu> {
        let title = NSString::from_str(title);
        let menu = NSMenu::initWithTitle(NSMenu::alloc(self.mtm), &title);
        let holder = NSMenuItem::new(self.mtm);
        holder.setTitle(&title);
        holder.setSubmenu(Some(&menu));
        bar.addItem(&holder);
        menu
    }

    /// Пункт, который выполняет браузер.
    fn hotkey(
        &self,
        menu: &NSMenu,
        title: &str,
        key: &str,
        modifiers: NSEventModifierFlags,
        hotkey: Hotkey,
    ) {
        let events = self.events.clone();
        let item = menu_item(title, key, self.mtm, move || {
            // «Закрыть вкладку» над окном видео или инспектора закрывает его, а не вкладку.
            if hotkey == Hotkey::CloseTab
                && let Some(mtm) = MainThreadMarker::new()
                && let Some(window) = NSApplication::sharedApplication(mtm).keyWindow()
                && !keys::is_ours(&window)
            {
                window.performClose(None);
                return;
            }
            let _ = events.send_event(UserEvent::Hotkey(hotkey));
        });
        item.setKeyEquivalentModifierMask(modifiers);
        menu.addItem(&item);
    }

    /// Пункт, который выполняет система: команда идёт туда, где курсор.
    fn system(
        &self,
        menu: &NSMenu,
        title: &str,
        key: &str,
        modifiers: NSEventModifierFlags,
        action: Sel,
    ) {
        // SAFETY: действия стандартные, получателя находит AppKit по цепочке окон.
        let item = unsafe {
            NSMenuItem::initWithTitle_action_keyEquivalent(
                NSMenuItem::alloc(self.mtm),
                &NSString::from_str(title),
                Some(action),
                &NSString::from_str(key),
            )
        };
        item.setKeyEquivalentModifierMask(modifiers);
        menu.addItem(&item);
    }

    fn line(&self, menu: &NSMenu) {
        menu.addItem(&NSMenuItem::separatorItem(self.mtm));
    }
}

/// Поставить строку меню.
pub fn install(events: EventLoopProxy<UserEvent>) {
    let Some(mtm) = super::main_thread() else {
        return;
    };
    let app = NSApplication::sharedApplication(mtm);
    let b = Builder { mtm, events };
    let bar = NSMenu::new(mtm);
    let none = NSEventModifierFlags::empty();

    let menu = b.menu(&bar, "Bastion");
    b.system(
        &menu,
        "О программе Bastion",
        "",
        none,
        sel!(orderFrontStandardAboutPanel:),
    );
    b.line(&menu);
    b.hotkey(&menu, "Настройки…", ",", CMD, Hotkey::Settings);
    b.line(&menu);
    b.system(&menu, "Скрыть Bastion", "h", CMD, sel!(hide:));
    b.system(
        &menu,
        "Скрыть остальные",
        "h",
        CMD.union(NSEventModifierFlags::Option),
        sel!(hideOtherApplications:),
    );
    b.system(
        &menu,
        "Показать все",
        "",
        none,
        sel!(unhideAllApplications:),
    );
    b.line(&menu);
    let quit = b.events.clone();
    let item = menu_item("Завершить Bastion", "q", mtm, move || {
        let _ = quit.send_event(UserEvent::Quit);
    });
    item.setKeyEquivalentModifierMask(CMD);
    menu.addItem(&item);

    let menu = b.menu(&bar, "Файл");
    for (title, key, modifiers, hotkey) in [
        ("Новая вкладка", "t", CMD, Hotkey::NewTab),
        ("Новое окно", "n", CMD, Hotkey::NewWindow),
        (
            "Новое окно инкогнито",
            "n",
            shift(),
            Hotkey::NewIncognitoWindow,
        ),
        ("Открыть закрытую вкладку", "t", shift(), Hotkey::RestoreTab),
        ("Адрес или поиск…", "l", CMD, Hotkey::FocusOmnibox),
    ] {
        b.hotkey(&menu, title, key, modifiers, hotkey);
    }
    b.line(&menu);
    b.hotkey(&menu, "Закрыть вкладку", "w", CMD, Hotkey::CloseTab);
    b.line(&menu);
    b.hotkey(&menu, "Напечатать…", "p", CMD, Hotkey::Print);

    let menu = b.menu(&bar, "Правка");
    b.system(&menu, "Отменить", "z", CMD, sel!(undo:));
    b.system(&menu, "Повторить", "z", shift(), sel!(redo:));
    b.line(&menu);
    b.system(&menu, "Вырезать", "x", CMD, sel!(cut:));
    b.system(&menu, "Скопировать", "c", CMD, sel!(copy:));
    b.system(&menu, "Вставить", "v", CMD, sel!(paste:));
    b.system(
        &menu,
        "Вставить без оформления",
        "v",
        shift().union(NSEventModifierFlags::Option),
        sel!(pasteAsPlainText:),
    );
    b.system(&menu, "Выбрать всё", "a", CMD, sel!(selectAll:));
    b.line(&menu);
    b.hotkey(&menu, "Найти на странице…", "f", CMD, Hotkey::Find);

    let menu = b.menu(&bar, "Вид");
    for (title, key, modifiers, hotkey) in [
        ("Перезагрузить", "r", CMD, Hotkey::Reload),
        ("Перезагрузить без кэша", "r", shift(), Hotkey::HardReload),
        ("Крупнее", "+", CMD, Hotkey::ZoomIn),
        ("Мельче", "-", CMD, Hotkey::ZoomOut),
        ("Обычный размер", "0", CMD, Hotkey::ZoomReset),
        (
            "На весь экран",
            "f",
            CMD.union(NSEventModifierFlags::Control),
            Hotkey::Fullscreen,
        ),
        ("Панель закладок", "b", shift(), Hotkey::BookmarksBar),
        (
            "Инструменты разработчика",
            "i",
            CMD.union(NSEventModifierFlags::Option),
            Hotkey::DevTools,
        ),
    ] {
        b.hotkey(&menu, title, key, modifiers, hotkey);
    }

    let menu = b.menu(&bar, "История");
    for (title, key, modifiers, hotkey) in [
        ("Назад", "[", CMD, Hotkey::Back),
        ("Вперёд", "]", CMD, Hotkey::Forward),
        ("Вся история", "y", CMD, Hotkey::History),
        ("Загрузки", "j", CMD, Hotkey::Downloads),
        ("Добавить в закладки", "d", CMD, Hotkey::Bookmark),
    ] {
        b.hotkey(&menu, title, key, modifiers, hotkey);
    }

    let menu = b.menu(&bar, "Окно");
    b.system(&menu, "Свернуть", "m", CMD, sel!(performMiniaturize:));
    b.system(&menu, "Изменить размер", "", none, sel!(performZoom:));
    b.line(&menu);
    b.system(
        &menu,
        "Все окна — на передний план",
        "",
        none,
        sel!(arrangeInFront:),
    );
    // Список открытых окон система дописывает сама.
    app.setWindowsMenu(Some(&menu));
    app.setMainMenu(Some(&bar));
}
