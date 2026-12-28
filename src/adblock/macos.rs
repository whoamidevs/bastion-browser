//! Блокировка рекламы в WKWebView: правила те же, что в WebKitGTK (см. `linux.rs`), их
//! компилирует и применяет сам WebKit.
//!
//! Счётчик — по сообщению движка `contentRuleListWithIdentifier:performedAction:`. В
//! открытом API его нет: пропадёт в новой macOS — не будет числа, блокировка останется.

use std::{
    cell::RefCell,
    collections::VecDeque,
    fs,
    path::{Path, PathBuf},
};

use objc2::rc::{Retained, Weak};
use objc2_web_kit::{WKContentRuleList, WKWebView};
use tao::event_loop::EventLoopProxy;
use wry::WebView;

use super::{
    Event, Extra,
    stamp::Stamp,
    webkit::{ADS, Rules, STAMP, STORE, TRACKERS},
};
use crate::{
    events::UserEvent,
    mac::{self, hooks::On, rules},
    tabs::TabId,
};

/// Скомпилированные наборы правил: реклама и слежка.
type Lists = Vec<Retained<WKContentRuleList>>;

thread_local! {
    static DIR: RefCell<PathBuf> = const { RefCell::new(PathBuf::new()) };
    static LISTS: RefCell<Lists> = const { RefCell::new(Vec::new()) };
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
        super::reset(tab, &mac::url(view));
        apply(view);
    });
    // Перенаправили на другой сайт: скрытие элементов — уже по нему.
    hooks.on(On::Committed, apply);
    let page = Weak::from_retained(&view);
    hooks.on_blocked(&[ADS, TRACKERS], move |url| {
        if super::active() {
            let page = page.load().map(|view| mac::url(&view)).unwrap_or_default();
            super::count(tab, url, &page);
        }
    });
}

/// Ставит или снимает правила у вкладки по сайту, который она открывает.
fn apply(view: &WKWebView) {
    let want = super::active() && !super::site_allowed(&mac::url(view));
    LISTS.with_borrow(|lists| {
        for list in lists {
            if want {
                rules::add(view, list);
            } else {
                rules::remove(view, list);
            }
        }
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

/// Все наборы готовы: раздать вкладкам, а прежние с них снять — нового набора против
/// слежки может и не быть.
fn use_lists(lists: Lists) {
    let old = LISTS.replace(lists);
    VIEWS.with_borrow(|views| {
        for view in views.iter().filter_map(Weak::load) {
            for list in &old {
                rules::remove(&view, list);
            }
        }
    });
    super::mark_ready();
    refresh();
}

/// Правила собраны: скомпилировать в хранилище и раздать вкладкам.
pub fn compile(built: Rules, events: EventLoopProxy<UserEvent>) {
    let Some(sets) = built.sets else {
        report(&events, Err("правила для WebKit не собрались".into()));
        return;
    };
    let dir = DIR.with_borrow(Clone::clone);
    compile_next(dir, built.stamp, sets, Vec::new(), events);
}

/// Компилирует наборы по очереди.
fn compile_next(
    dir: PathBuf,
    stamp: Stamp,
    mut sets: VecDeque<(&'static str, Vec<u8>)>,
    mut ready: Lists,
    events: EventLoopProxy<UserEvent>,
) {
    let Some((id, json)) = sets.pop_front() else {
        save_stamp(&dir, &stamp);
        use_lists(ready);
        eprintln!("блокировка рекламы: правила WebKit скомпилированы");
        report(&events, Ok(()));
        return;
    };
    let Ok(json) = String::from_utf8(json) else {
        report(&events, Err("правила для WebKit не собрались".into()));
        return;
    };
    let store = dir.join(STORE);
    rules::compile(&store, id, &json, move |result| match result {
        Ok(list) => {
            ready.push(list);
            compile_next(dir, stamp, sets, ready, events);
        }
        Err(err) => {
            eprintln!("блокировка рекламы: {id}: {err}");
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
pub fn load(extra: Extra, events: EventLoopProxy<UserEvent>) {
    let mut ids = VecDeque::from([ADS]);
    if extra.tracking() {
        ids.push_back(TRACKERS);
    }
    load_next(DIR.with_borrow(Clone::clone), ids, Vec::new(), events);
}

fn load_next(
    dir: PathBuf,
    mut ids: VecDeque<&'static str>,
    mut ready: Lists,
    events: EventLoopProxy<UserEvent>,
) {
    let Some(id) = ids.pop_front() else {
        use_lists(ready);
        eprintln!("блокировка рекламы: правила WebKit прочитаны");
        report(&events, Ok(()));
        return;
    };
    let store = dir.join(STORE);
    rules::find(&store, id, move |list| match list {
        Some(list) => {
            ready.push(list);
            load_next(dir, ids, ready, events);
        }
        None => {
            // Готового нет, оно испорчено или от прежней macOS: собрать заново.
            let _ = fs::remove_file(dir.join(STAMP));
            let _ = events.send_event(UserEvent::Adblock(Event::Stale));
        }
    });
}
