//! Блокировка рекламы в WebKitGTK: правила — в формате блокировщиков Safari
//! (его умеет выдавать движок Brave), WebKit компилирует их в байт-код в профиле
//! (`<профиль>/adblock/webkit`) и сам применяет: запросы не уходят, элементы
//! скрыты (общие правила — одной таблицей стилей на все страницы). Компиляция —
//! один раз на набор списков: при следующих запусках WebKit только читает готовое,
//! а Bastion не читает и не разбирает сами списки.
//!
//! Больше 150 000 правил в одном наборе WebKit не принимает, поэтому наборов два: против
//! рекламы и против слежки (`Extra::tracking`).
//!
//! «Не блокировать на этом сайте» — фильтр снимается с вкладки, когда она начинает
//! грузить страницу этого сайта, и ставится обратно на другом сайте.
//!
//! Счётчик: заблокировав загрузку, WebKit пишет в консоль страницы «Content blocker
//! prevented frame displaying … from loading a resource from …» — расширение
//! веб-процесса (`src/tabs/webext.c`) ловит эти строки и шлёт вкладке сообщение
//! `bastion-adblock`.

use std::{
    cell::RefCell,
    collections::VecDeque,
    ffi::{CStr, CString},
    fs,
    path::{Path, PathBuf},
    ptr,
};

use gtk::glib::{self, WeakRef, prelude::ObjectExt, translate::ToGlibPtr};
use tao::event_loop::EventLoopProxy;
use webkit2gtk::{LoadEvent, UserContentManagerExt, UserMessageExt, WebViewExt, ffi as wk};
use wry::{WebView, WebViewExtUnix};

use super::{
    Event, Extra,
    stamp::Stamp,
    webkit::{ADS, Rules, STAMP, STORE, TRACKERS},
};
use crate::{events::UserEvent, tabs::TabId};

/// Скомпилированные правила (`WebKitUserContentFilter`, своя ссылка).
struct Filter(*mut wk::WebKitUserContentFilter);

impl Drop for Filter {
    fn drop(&mut self) {
        // SAFETY: указатель — наша ссылка из `*_finish`, отдаём её один раз.
        unsafe { wk::webkit_user_content_filter_unref(self.0) };
    }
}

thread_local! {
    static DIR: RefCell<PathBuf> = const { RefCell::new(PathBuf::new()) };
    static FILTERS: RefCell<Vec<(&'static str, Filter)>> = const { RefCell::new(Vec::new()) };
    static VIEWS: RefCell<Vec<WeakRef<webkit2gtk::WebView>>> = const { RefCell::new(Vec::new()) };
}

pub fn prepare(dir: &Path) {
    DIR.with(|d| *d.borrow_mut() = dir.to_path_buf());
}

pub fn install(webview: &WebView, tab: TabId) {
    let view = webview.webview();
    VIEWS.with(|v| {
        let mut views = v.borrow_mut();
        views.retain(|w| w.upgrade().is_some());
        views.push(view.downgrade());
    });
    apply(&view, view.uri().as_deref());
    // Новая страница: фильтр — по её сайту, счёт — с нуля. Перенаправление на другой
    // сайт — снова по сайту.
    view.connect_load_changed(move |view, event| match event {
        LoadEvent::Started => {
            let uri = view.uri();
            super::reset(tab, uri.as_deref().unwrap_or_default());
            apply(view, uri.as_deref());
        }
        LoadEvent::Redirected => apply(view, view.uri().as_deref()),
        _ => {}
    });
    view.connect_user_message_received(move |view, message| {
        if message.name().as_deref() != Some("bastion-adblock") {
            return false;
        }
        if super::active() {
            // Адрес запроса — из строки консоли (webext.c); пусто — в строке его нет.
            let (url,) = message
                .parameters()
                .and_then(|p| p.get::<(String,)>())
                .unwrap_or_default();
            super::count(tab, &url, view.uri().as_deref().unwrap_or_default());
            // Отладочная сборка: проверка на Linux в CI (.github/linux-gui/adblock.sh).
            #[cfg(debug_assertions)]
            eprintln!(
                "блокировка рекламы: заблокировано во вкладке {tab}: {:?}, {url}",
                super::who(tab).0
            );
        }
        true
    });
}

/// Ставит или снимает фильтр у вкладки, которая открывает `url`.
fn apply(view: &webkit2gtk::WebView, url: Option<&str>) {
    let Some(manager) = view.user_content_manager() else {
        return;
    };
    let want = super::active() && !url.is_some_and(super::site_allowed);
    FILTERS.with(|f| {
        let filters = f.borrow();
        for id in [ADS, TRACKERS] {
            match filters.iter().find(|(own, _)| *own == id) {
                Some((_, filter)) if want => {
                    // SAFETY: менеджер и фильтр живые; тот же id заменяет прежний.
                    unsafe {
                        wk::webkit_user_content_manager_add_filter(
                            ToGlibPtr::<*mut wk::WebKitUserContentManager>::to_glib_none(&manager)
                                .0,
                            filter.0,
                        );
                    }
                }
                _ => manager.remove_filter_by_id(id),
            }
        }
    });
}

/// Включили, выключили или поменяли сайты: всем вкладкам — по их нынешнему адресу.
/// Открытая страница получит новое со следующей загрузкой.
pub fn refresh() {
    let views: Vec<_> = VIEWS.with(|v| {
        let mut views = v.borrow_mut();
        views.retain(|w| w.upgrade().is_some());
        views.iter().filter_map(WeakRef::upgrade).collect()
    });
    for view in views {
        apply(&view, view.uri().as_deref());
    }
}

fn store() -> Option<*mut wk::WebKitUserContentFilterStore> {
    let path = DIR.with(|d| d.borrow().join(STORE));
    crate::storage::private_dir(&path).ok()?;
    let path = CString::new(path.to_string_lossy().into_owned()).ok()?;
    // SAFETY: путь — строка C; хранилище — новая ссылка, её отдаёт колбэк.
    Some(unsafe { wk::webkit_user_content_filter_store_new(path.as_ptr()) })
}

/// Что ждёт ответа WebKit: наборы готовятся по очереди.
struct Pending {
    store: *mut wk::WebKitUserContentFilterStore,
    /// Компилируем (`save`) эти списки; `None` — читаем готовое (`load`).
    stamp: Option<Stamp>,
    /// Набор, которого ждём, и те, что после него (правила — если компилируем).
    current: &'static str,
    queue: VecDeque<(&'static str, Vec<u8>)>,
    ready: Vec<(&'static str, Filter)>,
    events: EventLoopProxy<UserEvent>,
}

impl Drop for Pending {
    fn drop(&mut self) {
        // SAFETY: ссылка на хранилище из `store()` больше не нужна.
        unsafe { glib::gobject_ffi::g_object_unref(self.store.cast()) };
    }
}

fn report(events: &EventLoopProxy<UserEvent>, result: Result<(), String>) {
    let _ = events.send_event(UserEvent::Adblock(Event::Compiled(result)));
}

/// Правила собраны: скомпилировать в хранилище и раздать вкладкам.
pub fn compile(rules: Rules, events: EventLoopProxy<UserEvent>) {
    let Some(queue) = rules.sets else {
        report(&events, Err("правила для WebKit не собрались".into()));
        return;
    };
    let Some(store) = store() else {
        report(&events, Err("нет папки для правил WebKit".into()));
        return;
    };
    next(Pending {
        store,
        stamp: Some(rules.stamp),
        current: ADS,
        queue,
        ready: Vec::new(),
        events,
    });
}

/// Правила этих списков уже скомпилированы: WebKit их только прочитает.
pub fn load(extra: Extra, events: EventLoopProxy<UserEvent>) {
    let Some(store) = store() else {
        let _ = events.send_event(UserEvent::Adblock(Event::Stale));
        return;
    };
    let mut queue = VecDeque::from([(ADS, Vec::new())]);
    if extra.tracking() {
        queue.push_back((TRACKERS, Vec::new()));
    }
    next(Pending {
        store,
        stamp: None,
        current: ADS,
        queue,
        ready: Vec::new(),
        events,
    });
}

/// Просит у WebKit следующий набор, а когда готовы все — отдаёт их вкладкам.
fn next(mut pending: Pending) {
    let Some((id, json)) = pending.queue.pop_front() else {
        finish(pending);
        return;
    };
    pending.current = id;
    let Ok(name) = CString::new(id) else {
        return;
    };
    let (store, loading) = (pending.store, pending.stamp.is_none());
    let pending = Box::into_raw(Box::new(pending)).cast();
    // SAFETY: строки и байты живут до конца вызова (GBytes WebKit держит сам);
    // `pending` вернётся в колбэк ровно один раз, хранилище живёт вместе с ним.
    unsafe {
        if loading {
            wk::webkit_user_content_filter_store_load(
                store,
                name.as_ptr(),
                ptr::null_mut(),
                Some(done),
                pending,
            );
        } else {
            let bytes = glib::Bytes::from_owned(json);
            wk::webkit_user_content_filter_store_save(
                store,
                name.as_ptr(),
                ToGlibPtr::<*mut glib::ffi::GBytes>::to_glib_none(&bytes).0,
                ptr::null_mut(),
                Some(done),
                pending,
            );
        }
    }
}

unsafe extern "C" fn done(
    _source: *mut glib::gobject_ffi::GObject,
    result: *mut gtk::gio::ffi::GAsyncResult,
    data: glib::ffi::gpointer,
) {
    // SAFETY: `data` — `Pending` из `next`, колбэк зовётся один раз.
    let mut pending = unsafe { Box::from_raw(data.cast::<Pending>()) };
    let loading = pending.stamp.is_none();
    let mut error: *mut glib::ffi::GError = ptr::null_mut();
    // SAFETY: хранилище живо до конца колбэка, результат — от него же.
    let filter = unsafe {
        if loading {
            wk::webkit_user_content_filter_store_load_finish(pending.store, result, &mut error)
        } else {
            wk::webkit_user_content_filter_store_save_finish(pending.store, result, &mut error)
        }
    };
    let message = (!error.is_null()).then(|| {
        // SAFETY: ошибка от WebKit, освобождаем её здесь.
        unsafe {
            let text = CStr::from_ptr((*error).message)
                .to_string_lossy()
                .into_owned();
            glib::ffi::g_error_free(error);
            text
        }
    });
    if filter.is_null() {
        let text = message.unwrap_or_else(|| "WebKit не принял правила".into());
        eprintln!("блокировка рекламы: {}: {text}", pending.current);
        if loading {
            // Готового нет или оно испорчено: собрать и скомпилировать заново.
            let _ = fs::remove_file(DIR.with(|d| d.borrow().join(STAMP)));
            let _ = pending.events.send_event(UserEvent::Adblock(Event::Stale));
        } else {
            report(
                &pending.events,
                Err(format!("WebKit не принял правила: {text}")),
            );
        }
        return;
    }
    let current = pending.current;
    pending.ready.push((current, Filter(filter)));
    next(*pending);
}

/// Все наборы готовы.
fn finish(mut pending: Pending) {
    let loading = pending.stamp.is_none();
    if let Some(stamp) = &pending.stamp
        && let Err(err) = crate::storage::write_json(&DIR.with(|d| d.borrow().join(STAMP)), stamp)
    {
        eprintln!("блокировка рекламы: отметка о правилах не записана: {err:#}");
    }
    let ready = std::mem::take(&mut pending.ready);
    FILTERS.with(|f| *f.borrow_mut() = ready);
    super::mark_ready();
    refresh();
    eprintln!(
        "блокировка рекламы: правила WebKit {}",
        if loading {
            "прочитаны"
        } else {
            "скомпилированы"
        }
    );
    report(&pending.events, Ok(()));
}
