//! Блокировка рекламы в WebKitGTK: правила — в формате блокировщиков Safari
//! (его умеет выдавать движок Brave), WebKit компилирует их в байт-код в профиле
//! (`<профиль>/adblock/webkit`) и сам применяет: запросы не уходят, элементы
//! скрыты (общие правила — одной таблицей стилей на все страницы). Компиляция —
//! один раз на набор списков: при следующих запусках WebKit только читает готовое,
//! а Bastion не читает и не разбирает сами списки.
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
    Event,
    stamp::Stamp,
    webkit::{ID, Rules, STAMP, STORE},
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
    static FILTER: RefCell<Option<Filter>> = const { RefCell::new(None) };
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
            super::reset(tab);
            apply(view, view.uri().as_deref());
        }
        LoadEvent::Redirected => apply(view, view.uri().as_deref()),
        _ => {}
    });
    view.connect_user_message_received(move |_, message| {
        if message.name().as_deref() != Some("bastion-adblock") {
            return false;
        }
        if super::active() {
            super::count(tab);
            // Отладочная сборка: проверка на Linux в CI (.github/linux-gui/adblock.sh).
            #[cfg(debug_assertions)]
            eprintln!("блокировка рекламы: заблокировано во вкладке {tab}");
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
    FILTER.with(|f| match (&*f.borrow(), want) {
        (Some(filter), true) => {
            // SAFETY: менеджер и фильтр живые; тот же id заменяет прежний.
            unsafe {
                wk::webkit_user_content_manager_add_filter(
                    ToGlibPtr::<*mut wk::WebKitUserContentManager>::to_glib_none(&manager).0,
                    filter.0,
                );
            }
        }
        _ => manager.remove_filter_by_id(ID),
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

/// Что ждёт ответа WebKit.
struct Pending {
    store: *mut wk::WebKitUserContentFilterStore,
    /// Компилировали (`save`) эти списки; `None` — читали готовое (`load`).
    stamp: Option<Stamp>,
    events: EventLoopProxy<UserEvent>,
}

fn report(events: &EventLoopProxy<UserEvent>, result: Result<(), String>) {
    let _ = events.send_event(UserEvent::Adblock(Event::Compiled(result)));
}

/// Правила собраны: скомпилировать в хранилище и раздать вкладкам.
pub fn compile(rules: Rules, events: EventLoopProxy<UserEvent>) {
    let Some(json) = rules.json else {
        report(&events, Err("правила для WebKit не собрались".into()));
        return;
    };
    let (Some(store), Ok(id)) = (store(), CString::new(ID)) else {
        report(&events, Err("нет папки для правил WebKit".into()));
        return;
    };
    let pending = Box::into_raw(Box::new(Pending {
        store,
        stamp: Some(rules.stamp),
        events,
    }));
    let bytes = glib::Bytes::from_owned(json);
    // SAFETY: строки и байты живут до конца вызова (GBytes WebKit держит сам);
    // `pending` вернётся в колбэк ровно один раз.
    unsafe {
        wk::webkit_user_content_filter_store_save(
            store,
            id.as_ptr(),
            ToGlibPtr::<*mut glib::ffi::GBytes>::to_glib_none(&bytes).0,
            ptr::null_mut(),
            Some(done),
            pending.cast(),
        );
    }
}

/// Правила этих списков уже скомпилированы: WebKit их только прочитает.
pub fn load(events: EventLoopProxy<UserEvent>) {
    let (Some(store), Ok(id)) = (store(), CString::new(ID)) else {
        let _ = events.send_event(UserEvent::Adblock(Event::Stale));
        return;
    };
    let pending = Box::into_raw(Box::new(Pending {
        store,
        stamp: None,
        events,
    }));
    // SAFETY: как в `compile`.
    unsafe {
        wk::webkit_user_content_filter_store_load(
            store,
            id.as_ptr(),
            ptr::null_mut(),
            Some(done),
            pending.cast(),
        );
    }
}

unsafe extern "C" fn done(
    _source: *mut glib::gobject_ffi::GObject,
    result: *mut gtk::gio::ffi::GAsyncResult,
    data: glib::ffi::gpointer,
) {
    // SAFETY: `data` — `Pending` из `compile`/`load`, колбэк зовётся один раз.
    let pending = unsafe { Box::from_raw(data.cast::<Pending>()) };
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
    // SAFETY: ссылка на хранилище из `store()` больше не нужна.
    unsafe { glib::gobject_ffi::g_object_unref(pending.store.cast()) };
    let dir = DIR.with(|d| d.borrow().clone());
    if filter.is_null() {
        let text = message.unwrap_or_else(|| "WebKit не принял правила".into());
        eprintln!("блокировка рекламы: {text}");
        if loading {
            // Готового нет или оно испорчено: собрать и скомпилировать заново.
            let _ = fs::remove_file(dir.join(STAMP));
            let _ = pending.events.send_event(UserEvent::Adblock(Event::Stale));
        } else {
            report(
                &pending.events,
                Err(format!("WebKit не принял правила: {text}")),
            );
        }
        return;
    }
    if let Some(stamp) = &pending.stamp
        && let Err(err) = crate::storage::write_json(&dir.join(STAMP), stamp)
    {
        eprintln!("блокировка рекламы: отметка о правилах не записана: {err:#}");
    }
    FILTER.with(|f| *f.borrow_mut() = Some(Filter(filter)));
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
