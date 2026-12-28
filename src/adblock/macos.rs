//! Блокировка рекламы в WKWebView: правила те же, что в WebKitGTK (см. `linux.rs`), их
//! компилирует и применяет сам WebKit.
//!
//! Счётчик — по сообщению движка `contentRuleListWithIdentifier:performedAction:`. В
//! открытом API его нет: пропадёт в новой macOS — не будет числа, блокировка останется.

use std::{
    cell::RefCell,
    fs,
    path::{Path, PathBuf},
};

use objc2::rc::{Retained, Weak};
use objc2_web_kit::{WKContentRuleList, WKWebView};
use tao::event_loop::EventLoopProxy;
use wry::WebView;

use super::{
    Event,
    stamp::Stamp,
    webkit::{ID, Rules, STAMP, STORE},
};
use crate::{
    events::UserEvent,
    mac::{self, hooks::On, rules},
    tabs::TabId,
};

thread_local! {
    static DIR: RefCell<PathBuf> = const { RefCell::new(PathBuf::new()) };
    static LIST: RefCell<Option<Retained<WKContentRuleList>>> = const { RefCell::new(None) };
    static VIEWS: RefCell<Vec<Weak<WKWebView>>> = const { RefCell::new(Vec::new()) };
}

pub fn prepare(dir: &Path) {
    DIR.set(dir.to_path_buf());
}

pub fn install(webview: &WebView, tab: TabId) {
    let view = mac::raw(webview);
    VIEWS.with_borrow_mut(|views| {
        views.retain(|w| w.load().is_some());
        views.push(Weak::from_retained(&view));
    });
    apply(&view);
    let hooks = mac::hooks(webview);
    // Новая страница: правила — по её сайту, счёт — с нуля.
    hooks.on(On::Started, move |view| {
        super::reset(tab);
        apply(view);
    });
    // Перенаправили на другой сайт: скрытие элементов — уже по нему.
    hooks.on(On::Committed, apply);
    hooks.on_blocked(ID, move |_| {
        if super::active() {
            super::count(tab);
        }
    });
}

/// Ставит или снимает правила у вкладки по сайту, который она открывает.
fn apply(view: &WKWebView) {
    let want = super::active() && !super::site_allowed(&mac::url(view));
    LIST.with_borrow(|list| match list {
        Some(list) if want => rules::add(view, list),
        Some(list) => rules::remove(view, list),
        None => {}
    });
}

/// Включили, выключили или поменяли сайты: всем вкладкам — по их нынешнему адресу.
pub fn refresh() {
    let views: Vec<_> = VIEWS.with_borrow(|views| views.iter().filter_map(Weak::load).collect());
    for view in views {
        apply(&view);
    }
}

fn report(events: &EventLoopProxy<UserEvent>, result: Result<(), String>) {
    let _ = events.send_event(UserEvent::Adblock(Event::Compiled(result)));
}

fn use_list(list: Retained<WKContentRuleList>) {
    LIST.set(Some(list));
    super::mark_ready();
    refresh();
}

/// Правила собраны: скомпилировать в хранилище и раздать вкладкам.
pub fn compile(built: Rules, events: EventLoopProxy<UserEvent>) {
    let Some(json) = built.json.and_then(|json| String::from_utf8(json).ok()) else {
        report(&events, Err("правила для WebKit не собрались".into()));
        return;
    };
    let dir = DIR.with_borrow(Clone::clone);
    let stamp = built.stamp;
    rules::compile(&dir.join(STORE), ID, &json, move |result| match result {
        Ok(list) => {
            save_stamp(&dir, &stamp);
            use_list(list);
            eprintln!("блокировка рекламы: правила WebKit скомпилированы");
            report(&events, Ok(()));
        }
        Err(err) => {
            eprintln!("блокировка рекламы: {err}");
            report(&events, Err(format!("WebKit не принял правила: {err}")));
        }
    });
}

fn save_stamp(dir: &Path, stamp: &Stamp) {
    if let Err(err) = crate::storage::write_json(&dir.join(STAMP), stamp) {
        eprintln!("блокировка рекламы: отметка о правилах не записана: {err:#}");
    }
}

/// Правила этих списков уже скомпилированы: WebKit их только прочитает.
pub fn load(events: EventLoopProxy<UserEvent>) {
    let dir = DIR.with_borrow(Clone::clone);
    rules::find(&dir.join(STORE), ID, move |list| match list {
        Some(list) => {
            use_list(list);
            eprintln!("блокировка рекламы: правила WebKit прочитаны");
            report(&events, Ok(()));
        }
        None => {
            // Готового нет, оно испорчено или от прежней macOS: собрать заново.
            let _ = fs::remove_file(dir.join(STAMP));
            let _ = events.send_event(UserEvent::Adblock(Event::Stale));
        }
    });
}
