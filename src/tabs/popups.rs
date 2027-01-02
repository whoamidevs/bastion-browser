//! Всплывающие окна сайтов открываются вкладками — но только по действию пользователя.
//!
//! WebView2 сам не блокирует `window.open` без клика: решать должно приложение
//! по флагу `IsUserInitiated`. wry этот флаг в свой колбэк не передаёт, поэтому
//! рядом с его обработчиком `NewWindowRequested` ставим свой. Наш вызывается
//! сразу после обработчика wry, а тот откладывает колбэк приложения до следующего
//! витка цикла сообщений, так что к моменту решения флаг уже записан.
//!
//! На Mac всё так же: webview для окна собираем на настройках, которые прислал WebKit
//! (`createWebViewWithConfiguration`), и запрос отправляет он сам.
//!
//! WebKitGTK окна без жеста блокирует сам (`javascript-can-open-windows-automatically`
//! выключен по умолчанию), там проверять нечего.
//!
//! Окошко с размером или местом на экране (`window.open(url, name, "width=500,…")`)
//! — вход через Google, Apple, Microsoft и т.п. Оно отдаёт ответ открывшей его
//! странице (`window.opener`) и закрывается само. Обычная новая вкладка этой связи
//! не имеет, и окно входа висело на «Запрос обрабатывается…». На Windows такое окно
//! — тоже вкладка, но webview для неё создаём под этот запрос (`open_linked`,
//! WebView2 `SetNewWindow`): связь остаётся, а `window.close()` закрывает вкладку.
//!
//! Так же на Windows открываются и обычные новые вкладки от сайтов (`target=_blank`,
//! `window.open(url)`): исходный запрос отправляет сам WebView2, как Chrome. Вкладка,
//! открытая нами по одному адресу, теряла тело формы: `<form target=_blank
//! method=post>` уходил простым GET, и сайт не знал, что делать (obsproject.com
//! показывал «Спасибо за загрузку», а файл не качался). Ещё так сохраняются Referer
//! и `window.opener`. Метки слежки в адресе такого окна убирает `tracking`.

use wry::WebView;

/// Можно ли открыть вкладку по запросу сайта.
///
/// Только http(s) и blob: `data:` в новой вкладке — готовая фишинговая страница
/// под чужим адресом, а `file:` открывал бы сайту локальные файлы.
pub fn allowed(url: &str) -> bool {
    let scheme = url.split(':').next().unwrap_or("").to_ascii_lowercase();
    matches!(scheme.as_str(), "http" | "https" | "blob") && user_initiated(url)
}

/// Пустое окно по щелчку: `const w = window.open(''); w.location = …` — адрес страница
/// поставит сама, часто после ответа сервера. Без окна её скрипт падал, и кнопка не делала
/// ничего. Открывает его только движок ([`open_linked`]): без связи с этой страницей пустая
/// вкладка так и осталась бы пустой.
#[cfg(windows)]
pub fn blank(url: &str) -> bool {
    is_blank(url) && user_initiated(url)
}

#[cfg_attr(not(windows), allow(dead_code))]
fn is_blank(url: &str) -> bool {
    url.is_empty() || url == "about:blank"
}

/// Запрос сайта на новое окно, как его увидел наш обработчик.
#[cfg_attr(not(windows), allow(dead_code))]
#[derive(Debug, Clone, PartialEq)]
struct Asked {
    url: String,
    /// По клику ли (`IsUserInitiated`).
    user: bool,
    /// Адрес фрейма, который просит окно, если движок его сообщил.
    frame: Option<String>,
}

#[cfg(windows)]
thread_local! {
    /// Запросы в порядке поступления.
    static GESTURES: std::cell::RefCell<std::collections::VecDeque<Asked>> =
        const { std::cell::RefCell::new(std::collections::VecDeque::new()) };
}

#[cfg(windows)]
const MAX_PENDING: usize = 32;

/// Наш обработчик `NewWindowRequested` встал.
#[cfg(windows)]
static HOOKED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Запрос с этим адресом из очереди. Более старые записи — запросы, до которых
/// колбэк wry уже не дойдёт: их выбрасываем.
#[cfg_attr(not(windows), allow(dead_code))]
fn take(queue: &mut std::collections::VecDeque<Asked>, url: &str) -> Option<Asked> {
    let i = queue.iter().position(|a| a.url == url)?;
    queue.drain(..=i).next_back()
}

/// По клику ли. Записи нет: если наш обработчик встал, запрос он пропустил
/// (очередь переполнена окнами без клика) — не открываем. Не встал вовсе —
/// судить не по чему, и обычные ссылки с `target=_blank` не ломаем.
#[cfg_attr(not(windows), allow(dead_code))]
fn by_click(found: Option<&Asked>, hooked: bool) -> bool {
    found.map_or(!hooked, |a| a.user)
}

/// Просил ли сайт окно по клику и из какого фрейма (ссылки на приложения
/// с `target=_blank` тоже идут сюда).
#[cfg(windows)]
pub fn request(url: &str) -> (bool, Option<String>) {
    let found = GESTURES.with(|q| take(&mut q.borrow_mut(), url));
    let hooked = HOOKED.load(std::sync::atomic::Ordering::Relaxed);
    (
        by_click(found.as_ref(), hooked),
        found.and_then(|a| a.frame),
    )
}

#[cfg(not(windows))]
pub fn request(_url: &str) -> (bool, Option<String>) {
    (true, None)
}

/// Просил ли сайт окно по клику.
pub fn user_initiated(url: &str) -> bool {
    request(url).0
}

/// Запоминает, по клику ли сайт просит новое окно. Вызывать после сборки webview.
#[cfg(windows)]
pub fn install(webview: &WebView) {
    use webview2_com::{
        Microsoft::Web::WebView2::Win32::ICoreWebView2NewWindowRequestedEventArgs3,
        NewWindowRequestedEventHandler, take_pwstr,
    };
    use windows_core::{BOOL, Interface, PWSTR};
    use wry::WebViewExtWindows;

    let handler = NewWindowRequestedEventHandler::create(Box::new(|_, args| {
        let Some(args) = args else { return Ok(()) };
        let mut raw = PWSTR::null();
        let mut user = BOOL::default();
        // SAFETY: args — живой COM-объект события, указатели на локальные переменные.
        unsafe {
            args.Uri(&mut raw)?;
            args.IsUserInitiated(&mut user)?;
        }
        let url = take_pwstr(raw);
        // Фрейм, который просит окно (WebView2 1.0.2088+).
        let frame = args
            .cast::<ICoreWebView2NewWindowRequestedEventArgs3>()
            .ok()
            // SAFETY: живой COM-объект события, поток интерфейса.
            .and_then(|args| unsafe { args.OriginalSourceFrameInfo() }.ok())
            .and_then(|info| {
                let mut raw = PWSTR::null();
                // SAFETY: живой объект фрейма, указатель на локальную переменную.
                unsafe { info.Source(&mut raw) }.ok()?;
                Some(take_pwstr(raw))
            })
            .filter(|source| !source.is_empty());
        GESTURES.with(|q| {
            let mut q = q.borrow_mut();
            if q.len() >= MAX_PENDING {
                q.pop_front();
            }
            q.push_back(Asked {
                url,
                user: user.as_bool(),
                frame,
            });
        });
        Ok(())
    }));
    let mut token = 0i64;
    // SAFETY: ядро webview живёт столько же, сколько сам webview.
    let result = unsafe {
        webview
            .webview()
            .add_NewWindowRequested(&handler, &mut token)
    };
    match result {
        Ok(()) => HOOKED.store(true, std::sync::atomic::Ordering::Relaxed),
        Err(err) => eprintln!("проверка всплывающих окон недоступна: {err}"),
    }
}

/// macOS: WebKit пускает окна без жеста, если его не попросить обратное.
#[cfg(target_os = "macos")]
pub fn install(webview: &WebView) {
    let view = crate::mac::raw(webview);
    // SAFETY: настройки принадлежат живому webview, вызов в главном потоке.
    unsafe {
        view.configuration()
            .preferences()
            .setJavaScriptCanOpenWindowsAutomatically(false);
    }
}

#[cfg(target_os = "linux")]
pub fn install(_webview: &WebView) {}

/// macOS: Cmd+щелчок и щелчок колёсиком открывают ссылку в новой вкладке — WebKit сам
/// этого не умеет и перешёл бы по ней на месте. С Shift вкладка сразу впереди.
#[cfg(target_os = "macos")]
pub fn install_clicks(
    webview: &WebView,
    tab: super::TabId,
    ai: bool,
    events: tao::event_loop::EventLoopProxy<crate::events::UserEvent>,
) {
    use objc2_app_kit::NSEventModifierFlags;
    use objc2_web_kit::WKNavigationType;

    crate::mac::hooks(webview).on_action(move |action| {
        // SAFETY: чтение свойств живого действия в главном потоке.
        let (kind, keys, button, request) = unsafe {
            (
                action.navigationType(),
                action.modifierFlags(),
                action.buttonNumber(),
                action.request(),
            )
        };
        // Кнопки у WebKit: 1 — левая, 2 — правая, 4 — колёсико.
        let aside = keys.contains(NSEventModifierFlags::Command) || button > 2;
        if kind != WKNavigationType::LinkActivated || !aside {
            return false;
        }
        let url = request.URL().and_then(|url| url.absoluteString());
        let Some(url) = url.map(|url| url.to_string()).filter(|url| allowed(url)) else {
            return false;
        };
        let _ = events.send_event(crate::events::UserEvent::PageTab {
            url,
            ai,
            from: Some(tab),
            background: !keys.contains(NSEventModifierFlags::Shift),
        });
        true
    });
}

/// Сайт просит окошко, а не вкладку: с размером или местом на экране.
#[cfg_attr(target_os = "linux", allow(dead_code))]
fn wants_opener(features: &wry::NewWindowFeatures) -> bool {
    features.size.is_some() || features.position.is_some()
}

/// Открывшая страница ждёт ответа от этого окна: окошко или пустое окно, адрес которому
/// она поставит сама. Обычная ссылка в новой вкладке — нет.
#[cfg_attr(target_os = "linux", allow(dead_code))]
fn is_dialog(url: &str, features: &wry::NewWindowFeatures) -> bool {
    wants_opener(features) || is_blank(url)
}

/// Окно, которое просит страница вкладки `tab`, откроет сам движок (`open_linked`),
/// с исходным запросом. Иначе — мы, по чистому адресу, если в нём метки слежки.
///
/// Окошку входа нужна связь с открывшей страницей, его открывает движок всегда. На Windows
/// — и все остальные: метки из первого запроса уберёт `tracking`, как и при переходе в самой
/// вкладке. Открой мы такой адрес сами, `window.open` вернул бы странице `null` («окно
/// заблокировано»), а форма потеряла бы тело. Только после средней кнопки, Ctrl и Shift
/// первый запрос вкладки `tracking` не видит ([`super::links::aside`]), а терять там нечего.
/// На Mac `tracking` правит лишь щелчки по ссылкам в самой вкладке.
#[cfg_attr(target_os = "linux", allow(dead_code))]
pub fn engine_opens(tab: super::TabId, url: &str, features: &wry::NewWindowFeatures) -> bool {
    wants_opener(features)
        || !(super::tracking::enabled() && super::tracking::clean(url).is_some())
        || (cfg!(windows) && !super::links::aside(tab, url))
}

#[cfg(any(windows, target_os = "macos"))]
pub use linked::{open_linked, set_parent, take_linked};

/// Вкладки под окна сайтов (Windows и Mac).
#[cfg(any(windows, target_os = "macos"))]
mod linked {
    use std::{
        cell::{Cell, RefCell},
        num::NonZeroIsize,
        sync::atomic::{AtomicU64, Ordering},
    };

    use tao::event_loop::EventLoopProxy;
    use wry::{
        NewWindowFeatures, WebView,
        raw_window_handle::{HandleError, HasWindowHandle, RawWindowHandle, WindowHandle},
    };

    use crate::{
        events::UserEvent,
        tabs::{
            TabId,
            webview::{Look, TabSpec},
        },
    };

    thread_local! {
        /// Окно браузера: вкладки — его дочерние окна.
        static PARENT: Cell<isize> = const { Cell::new(0) };
        /// Созданные webview, которые приложение ещё не забрало во вкладки
        /// (из окна ли инкогнито их открыли и окошко ли это, [`super::is_dialog`]).
        static READY: RefCell<Vec<(TabId, WebView, bool, bool)>> =
            const { RefCell::new(Vec::new()) };
    }

    /// Id таких вкладок — далеко от обычных (`TabStore::add` считает с 1).
    static NEXT: AtomicU64 = AtomicU64::new(1 << 40);

    /// Webview, как его ждёт движок в ответ на просьбу об окне.
    #[cfg(windows)]
    type Native = webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2;
    #[cfg(target_os = "macos")]
    type Native = objc2::rc::Retained<objc2_web_kit::WKWebView>;

    struct Parent(NonZeroIsize);

    impl HasWindowHandle for Parent {
        fn window_handle(&self) -> Result<WindowHandle<'_>, HandleError> {
            #[cfg(windows)]
            let raw =
                RawWindowHandle::Win32(wry::raw_window_handle::Win32WindowHandle::new(self.0));
            #[cfg(target_os = "macos")]
            let raw = {
                let view = std::ptr::with_exposed_provenance_mut(self.0.get().cast_unsigned());
                let view = std::ptr::NonNull::new(view).ok_or(HandleError::Unavailable)?;
                RawWindowHandle::AppKit(wry::raw_window_handle::AppKitWindowHandle::new(view))
            };
            // SAFETY: окно браузера живёт, пока идёт цикл событий, а в нём и колбэк wry.
            Ok(unsafe { WindowHandle::borrow_raw(raw) })
        }
    }

    /// Окно браузера. Звать один раз, когда оно создано.
    #[cfg(windows)]
    pub fn set_parent(window: &tao::window::Window) {
        use tao::platform::windows::WindowExtWindows;
        PARENT.with(|p| p.set(window.hwnd()));
    }

    #[cfg(target_os = "macos")]
    pub fn set_parent(window: &tao::window::Window) {
        use tao::platform::macos::WindowExtMacOS;
        PARENT.with(|p| p.set(window.ns_view().expose_provenance().cast_signed()));
    }

    /// Вкладка под окно сайта: webview для `NewWindowResponse::Create`. Вкладку
    /// приложение заберёт по событию `PopupTab`. `None` — не вышло: тогда окно
    /// откроется обычной вкладкой по адресу, как раньше. Окно страницы инкогнито
    /// (`private`) — тоже инкогнито: в своём окружении, а не в обычном.
    pub fn open_linked(
        url: &str,
        from: TabId,
        ai: bool,
        private: bool,
        features: NewWindowFeatures,
        look: Look,
        events: &EventLoopProxy<UserEvent>,
    ) -> Option<Native> {
        // Окошко входа — всегда впереди. Обычной вкладке ответит страница:
        // средний клик и Ctrl+клик открывают её в фоне.
        let background = super::wants_opener(&features).then_some(false);
        let dialog = super::is_dialog(url, &features);
        let opener = features.opener;
        let parent = NonZeroIsize::new(PARENT.with(Cell::get))?;
        let id = NEXT.fetch_add(1, Ordering::Relaxed);
        let spec = TabSpec {
            id,
            url,
            bounds: wry::Rect::default(),
            visible: false,
            focus: false,
            look,
            ai,
            muted: false,
            zoom: 1.0,
            private,
        };
        let webview = match crate::tabs::webview::build_popup(&Parent(parent), opener, events, spec)
        {
            Ok(webview) => webview,
            Err(err) => {
                eprintln!("окно сайта откроется обычной вкладкой: {err:#}");
                return None;
            }
        };
        watch_close(&webview, id, events.clone());
        #[cfg(windows)]
        let native = wry::WebViewExtWindows::webview(&webview);
        // Первый запрос такой вкладки идёт мимо `WebResourceRequested`.
        #[cfg(windows)]
        crate::tabs::identity::disguise_first(&webview, url);
        #[cfg(target_os = "macos")]
        let native = crate::mac::raw(&webview);
        READY.with(|r| r.borrow_mut().push((id, webview, private, dialog)));
        let _ = events.send_event(UserEvent::PopupTab {
            id,
            url: url.to_string(),
            from,
            ai,
            background,
        });
        Some(native)
    }

    /// Webview для вкладки `id`, созданный [`open_linked`]: из окна ли инкогнито он и окошко
    /// ли это, которое ждёт открывшая страница.
    pub fn take_linked(id: TabId) -> Option<(WebView, bool, bool)> {
        READY.with(|r| {
            let mut ready = r.borrow_mut();
            let i = ready.iter().position(|(t, ..)| *t == id)?;
            let (_, webview, private, dialog) = ready.remove(i);
            Some((webview, private, dialog))
        })
    }

    /// Окно сайта закрылось само (`window.close()`) — закрыть и вкладку.
    #[cfg(target_os = "macos")]
    fn watch_close(webview: &WebView, id: TabId, events: EventLoopProxy<UserEvent>) {
        crate::mac::hooks(webview).on(crate::mac::hooks::On::Closed, move |_| {
            let _ = events.send_event(UserEvent::PopupClosed(id));
        });
    }

    #[cfg(windows)]
    fn watch_close(webview: &WebView, id: TabId, events: EventLoopProxy<UserEvent>) {
        use webview2_com::WindowCloseRequestedEventHandler;
        use wry::WebViewExtWindows;

        let handler = WindowCloseRequestedEventHandler::create(Box::new(move |_, _| {
            let _ = events.send_event(UserEvent::PopupClosed(id));
            Ok(())
        }));
        let mut token = 0i64;
        // SAFETY: ядро webview живёт столько же, сколько сам webview.
        let result = unsafe {
            webview
                .webview()
                .add_WindowCloseRequested(&handler, &mut token)
        };
        if let Err(err) = result {
            eprintln!("окно сайта не закроется само: {err}");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_web_schemes() {
        assert!(allowed("https://example.com/"));
        assert!(allowed("HTTP://example.com/"));
        assert!(allowed("blob:https://example.com/1"));
        assert!(!allowed("data:text/html,<b>x</b>"));
        assert!(!allowed("file:///C:/Users/"));
        assert!(!allowed("about:blank"));
        assert!(!allowed("javascript:alert(1)"));
    }

    #[test]
    fn blank_windows() {
        assert!(is_blank(""));
        assert!(is_blank("about:blank"));
        assert!(!is_blank("about:srcdoc"));
        assert!(!is_blank("data:text/html,<b>x</b>"));
        assert!(!is_blank("https://example.com/"));
    }

    fn asked(url: &str, user: bool) -> Asked {
        Asked {
            url: url.into(),
            user,
            frame: (url == "https://b/").then(|| "https://site.example/page".into()),
        }
    }

    #[test]
    fn gesture_queue() {
        let mut q: std::collections::VecDeque<Asked> = [
            asked("https://a/", false),
            asked("https://b/", true),
            asked("https://c/", false),
        ]
        .into();
        // Совпадение по адресу, старые записи выбрасываются.
        let b = take(&mut q, "https://b/");
        assert_eq!(b, Some(asked("https://b/", true)));
        assert_eq!(
            b.and_then(|a| a.frame).as_deref(),
            Some("https://site.example/page")
        );
        assert_eq!(q.len(), 1);
        let c = take(&mut q, "https://c/");
        assert!(!by_click(c.as_ref(), true));
        assert!(take(&mut q, "https://d/").is_none());
        assert!(q.is_empty());
    }

    #[test]
    fn missing_record_fails_closed() {
        let clicked = asked("https://a/", true);
        assert!(by_click(Some(&clicked), true));
        assert!(by_click(Some(&clicked), false));
        // Обработчик встал, а записи нет — без клика.
        assert!(!by_click(None, true));
        // Обработчик не встал — судить не по чему, обычные ссылки не ломаем.
        assert!(by_click(None, false));
    }
}
