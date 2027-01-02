//! Делегат webview: события WebKit, о которых wry не рассказывает.
//!
//! [`Hooks`] становится делегатом переходов и делегатом окон webview. Чем занят wry
//! (правила переходов, новые окна, выбор файла), то он передаёт делегатам wry, остальное
//! раздаёт обработчикам, которые добавили модули вкладок.
//!
//! Живёт столько же, сколько сам webview: он держит [`Hooks`] «связанным объектом».
//! Делегаты wry здесь — слабые ссылки: они сами держат webview, и сильная ссылка
//! замкнула бы круг, который никогда не освободится.

use std::{
    cell::{Cell, RefCell},
    collections::{HashMap, HashSet},
    ffi::c_void,
    ptr::null_mut,
    rc::Rc,
};

use block2::Block;
use objc2::{
    DefinedClass, MainThreadMarker, MainThreadOnly, Message, define_class, msg_send,
    rc::{Retained, Weak},
    runtime::{AnyObject, NSObject, NSObjectProtocol, ProtocolObject},
};
use objc2_foundation::{
    NSArray, NSDictionary, NSError, NSHTTPURLResponse, NSKeyValueChangeKey,
    NSKeyValueObservingOptions, NSObjectNSKeyValueObserverRegistration, NSString, NSURL,
    NSURLAuthenticationChallenge, NSURLCredential, NSURLSessionAuthChallengeDisposition, ns_string,
};
use objc2_web_kit::{
    WKContentWorld, WKDownload, WKFrameInfo, WKMediaCaptureType, WKNavigation, WKNavigationAction,
    WKNavigationActionPolicy, WKNavigationDelegate, WKNavigationResponse,
    WKNavigationResponsePolicy, WKOpenPanelParameters, WKPermissionDecision, WKScriptMessage,
    WKScriptMessageHandler, WKSecurityOrigin, WKUIDelegate, WKUserContentController, WKUserScript,
    WKUserScriptInjectionTime, WKWebView, WKWebViewConfiguration, WKWindowFeatures,
};
use wry::WebView;

use super::{dialogs, private_bool, raw, view};

/// Что-то случилось со страницей.
type Page = Rc<dyn Fn(&WKWebView)>;
type OnFail = Rc<dyn Fn(&WKWebView, &Failure)>;
type OnAction = Rc<dyn Fn(&WKNavigationAction) -> bool>;
type OnDownload = Rc<dyn Fn(&WKDownload)>;
type OnMessage = Rc<dyn Fn(&WKScriptMessage)>;
type OnMedia = Rc<dyn Fn(Media)>;
type OnBlocked = Rc<dyn Fn(&str)>;

/// Загрузка страницы не удалась.
pub struct Failure {
    pub domain: String,
    pub code: isize,
    pub message: String,
    /// Адрес, который не открылся.
    pub url: String,
    /// Новая страница ещё не начала показываться: на экране прежняя.
    pub provisional: bool,
}

/// Страница просит камеру или микрофон.
pub struct Media {
    /// Origin того, кто просит (`https://example.com`), если это сайт.
    pub origin: Option<String>,
    pub camera: bool,
    pub microphone: bool,
    /// Ответ — ровно один раз; WebKit ждёт его сколько нужно.
    pub answer: Box<dyn FnOnce(bool)>,
}

/// Момент жизни страницы для [`Hooks::on`].
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum On {
    /// Начался переход: адрес уже новый, а на экране прежняя страница.
    Started,
    /// Новая страница сменила прежнюю.
    Committed,
    Finished,
    /// Переход кончился без новой страницы: ошибка, отмена, загрузка файла.
    Dropped,
    /// Процесс страницы умер.
    Crashed,
    /// Страница закрыла своё окно (`window.close()`).
    Closed,
    /// Страница начала или перестала играть звук.
    Audio,
    /// Сменился адрес — и без загрузки тоже (якорь, `pushState`).
    Address,
    /// Элемент страницы развернулся на весь экран или свернулся.
    Screen,
    /// Человек щёлкнул в страницу: клавиатура теперь у неё.
    Focused,
}

#[derive(Default)]
struct Table {
    pages: HashMap<On, Vec<Page>>,
    failed: Vec<OnFail>,
    action: Vec<OnAction>,
    download: Option<OnDownload>,
    media: Option<OnMedia>,
    /// Имена списков правил и что делать, когда один из них сработал.
    blocked: Option<(&'static [&'static str], OnBlocked)>,
    messages: HashMap<String, OnMessage>,
}

pub struct State {
    /// Делегаты wry (см. описание модуля).
    nav: Weak<AnyObject>,
    ui: Weak<AnyObject>,
    table: RefCell<Table>,
    observing: Cell<bool>,
}

/// За чем следим через KVO.
const AUDIO: &str = "_isPlayingAudio";
const SCREEN: &str = "fullscreenState";
const ADDRESS: &str = "URL";

define_class!(
    // SAFETY: NSObject ничего не требует от наследников; `Drop` не реализован.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "BastionHooks"]
    #[ivars = State]
    pub struct Hooks;

    // SAFETY: у протокола нет требований к реализации.
    unsafe impl NSObjectProtocol for Hooks {}

    impl Hooks {
        #[unsafe(method(observeValueForKeyPath:ofObject:change:context:))]
        fn observed(
            &self,
            key: Option<&NSString>,
            object: Option<&AnyObject>,
            _change: Option<&NSDictionary<NSKeyValueChangeKey, AnyObject>>,
            _context: *mut c_void,
        ) {
            let (Some(key), Some(object)) = (key, object) else {
                return;
            };
            let Some(view) = object.downcast_ref::<WKWebView>() else {
                return;
            };
            match key.to_string().as_str() {
                AUDIO => self.fire(On::Audio, view),
                SCREEN => self.fire(On::Screen, view),
                ADDRESS => self.fire(On::Address, view),
                _ => {}
            }
        }

        /// Блокировщик остановил запрос (закрытый метод: публичного WebKit не даёт).
        #[unsafe(method(_webView:contentRuleListWithIdentifier:performedAction:forURL:))]
        fn rule_applied(
            &self,
            _view: &WKWebView,
            list: &NSString,
            action: &AnyObject,
            url: &NSURL,
        ) {
            let handler = self.ivars().table.borrow().blocked.clone();
            if let Some((lists, handler)) = handler
                && lists.contains(&list.to_string().as_str())
                && view::flag(action, objc2::sel!(blockedLoad))
                && let Some(url) = url.absoluteString()
            {
                handler(&url.to_string());
            }
        }
    }

    // SAFETY: подписи методов — из заголовков WebKit.
    unsafe impl WKNavigationDelegate for Hooks {
        #[unsafe(method(webView:decidePolicyForNavigationAction:decisionHandler:))]
        fn decide_action(
            &self,
            view: &WKWebView,
            action: &WKNavigationAction,
            decide: &Block<dyn Fn(WKNavigationActionPolicy)>,
        ) {
            let handlers = self.ivars().table.borrow().action.clone();
            if handlers.iter().any(|handler| handler(action)) {
                decide.call((WKNavigationActionPolicy::Cancel,));
                return;
            }
            match self.ivars().nav.load() {
                // SAFETY: делегат wry реализует этот метод с той же подписью.
                Some(wry) => unsafe {
                    msg_send![&*wry, webView: view, decidePolicyForNavigationAction: action, decisionHandler: decide]
                },
                None => decide.call((WKNavigationActionPolicy::Cancel,)),
            }
        }

        #[unsafe(method(webView:decidePolicyForNavigationResponse:decisionHandler:))]
        fn decide_response(
            &self,
            _view: &WKWebView,
            response: &WKNavigationResponse,
            decide: &Block<dyn Fn(WKNavigationResponsePolicy)>,
        ) {
            // SAFETY: чтение свойств живого ответа в главном потоке.
            let (shown, response) = unsafe { (response.canShowMIMEType(), response.response()) };
            let attachment = response
                .downcast_ref::<NSHTTPURLResponse>()
                .and_then(|r| r.valueForHTTPHeaderField(ns_string!("Content-Disposition")))
                .is_some_and(|v| {
                    v.to_string()
                        .trim_start()
                        .to_ascii_lowercase()
                        .starts_with("attachment")
                });
            let policy = if shown && !attachment {
                WKNavigationResponsePolicy::Allow
            } else if self.ivars().table.borrow().download.is_some() {
                WKNavigationResponsePolicy::Download
            } else {
                WKNavigationResponsePolicy::Cancel
            };
            decide.call((policy,));
        }

        #[unsafe(method(webView:didStartProvisionalNavigation:))]
        fn started(&self, view: &WKWebView, _navigation: Option<&WKNavigation>) {
            self.fire(On::Started, view);
        }

        #[unsafe(method(webView:didFailProvisionalNavigation:withError:))]
        fn failed_early(
            &self,
            view: &WKWebView,
            _navigation: Option<&WKNavigation>,
            error: &NSError,
        ) {
            self.fail(view, error, true);
        }

        #[unsafe(method(webView:didFailNavigation:withError:))]
        fn failed_late(
            &self,
            view: &WKWebView,
            _navigation: Option<&WKNavigation>,
            error: &NSError,
        ) {
            self.fail(view, error, false);
        }

        #[unsafe(method(webView:didCommitNavigation:))]
        fn committed(&self, view: &WKWebView, navigation: Option<&WKNavigation>) {
            if let Some(wry) = self.ivars().nav.load() {
                // SAFETY: делегат wry реализует этот метод с той же подписью.
                unsafe { msg_send![&*wry, webView: view, didCommitNavigation: navigation] }
            }
            self.fire(On::Committed, view);
        }

        #[unsafe(method(webView:didFinishNavigation:))]
        fn finished(&self, view: &WKWebView, navigation: Option<&WKNavigation>) {
            if let Some(wry) = self.ivars().nav.load() {
                // SAFETY: делегат wry реализует этот метод с той же подписью.
                unsafe { msg_send![&*wry, webView: view, didFinishNavigation: navigation] }
            }
            self.fire(On::Finished, view);
        }

        #[unsafe(method(webView:didReceiveAuthenticationChallenge:completionHandler:))]
        fn challenged(
            &self,
            view: &WKWebView,
            challenge: &NSURLAuthenticationChallenge,
            answer: &Block<dyn Fn(NSURLSessionAuthChallengeDisposition, *mut NSURLCredential)>,
        ) {
            dialogs::sign_in(view, challenge, answer);
        }

        #[unsafe(method(webView:navigationAction:didBecomeDownload:))]
        fn action_download(
            &self,
            view: &WKWebView,
            _action: &WKNavigationAction,
            download: &WKDownload,
        ) {
            self.download(view, download);
        }

        #[unsafe(method(webView:navigationResponse:didBecomeDownload:))]
        fn response_download(
            &self,
            view: &WKWebView,
            _response: &WKNavigationResponse,
            download: &WKDownload,
        ) {
            self.download(view, download);
        }

        #[unsafe(method(webViewWebContentProcessDidTerminate:))]
        fn crashed(&self, view: &WKWebView) {
            self.fire(On::Crashed, view);
        }
    }

    // SAFETY: подписи методов — из заголовков WebKit.
    unsafe impl WKUIDelegate for Hooks {
        #[unsafe(method_id(webView:createWebViewWithConfiguration:forNavigationAction:windowFeatures:))]
        fn new_window(
            &self,
            view: &WKWebView,
            configuration: &WKWebViewConfiguration,
            action: &WKNavigationAction,
            features: &WKWindowFeatures,
        ) -> Option<Retained<WKWebView>> {
            // wry разбирает адрес без проверки, а у `window.open()` его нет.
            // SAFETY: чтение свойства живого запроса.
            let named = unsafe { action.request() }.URL().is_some();
            // SAFETY: делегат wry реализует этот метод с той же подписью.
            self.ivars().ui.load().filter(|_| named).and_then(|wry| unsafe {
                msg_send![&*wry, webView: view, createWebViewWithConfiguration: configuration, forNavigationAction: action, windowFeatures: features]
            })
        }

        #[unsafe(method(webViewDidClose:))]
        fn closed(&self, view: &WKWebView) {
            self.fire(On::Closed, view);
        }

        #[unsafe(method(webView:runJavaScriptAlertPanelWithMessage:initiatedByFrame:completionHandler:))]
        fn alert(
            &self,
            view: &WKWebView,
            message: &NSString,
            frame: &WKFrameInfo,
            done: &Block<dyn Fn()>,
        ) {
            dialogs::alert(view, message, frame, done);
        }

        #[unsafe(method(webView:runJavaScriptConfirmPanelWithMessage:initiatedByFrame:completionHandler:))]
        fn confirm(
            &self,
            view: &WKWebView,
            message: &NSString,
            frame: &WKFrameInfo,
            done: &Block<dyn Fn(objc2::runtime::Bool)>,
        ) {
            dialogs::confirm(view, message, frame, done);
        }

        #[unsafe(method(webView:runJavaScriptTextInputPanelWithPrompt:defaultText:initiatedByFrame:completionHandler:))]
        fn prompt(
            &self,
            view: &WKWebView,
            message: &NSString,
            text: Option<&NSString>,
            frame: &WKFrameInfo,
            done: &Block<dyn Fn(*mut NSString)>,
        ) {
            dialogs::prompt(view, message, text, frame, done);
        }

        #[unsafe(method(webView:runOpenPanelWithParameters:initiatedByFrame:completionHandler:))]
        fn pick_files(
            &self,
            view: &WKWebView,
            parameters: &WKOpenPanelParameters,
            frame: &WKFrameInfo,
            done: &Block<dyn Fn(*mut NSArray<NSURL>)>,
        ) {
            match self.ivars().ui.load() {
                // SAFETY: делегат wry реализует этот метод с той же подписью.
                Some(wry) => unsafe {
                    msg_send![&*wry, webView: view, runOpenPanelWithParameters: parameters, initiatedByFrame: frame, completionHandler: done]
                },
                None => done.call((null_mut(),)),
            }
        }

        #[unsafe(method(webView:requestMediaCapturePermissionForOrigin:initiatedByFrame:type:decisionHandler:))]
        fn media(
            &self,
            _view: &WKWebView,
            origin: &WKSecurityOrigin,
            _frame: &WKFrameInfo,
            kind: WKMediaCaptureType,
            decide: &Block<dyn Fn(WKPermissionDecision)>,
        ) {
            let handler = self.ivars().table.borrow().media.clone();
            let Some(handler) = handler else {
                // Интерфейсу и служебным страницам камера не нужна.
                decide.call((WKPermissionDecision::Deny,));
                return;
            };
            let decide = decide.copy();
            handler(Media {
                origin: origin_of(origin),
                camera: kind != WKMediaCaptureType::Microphone,
                microphone: kind != WKMediaCaptureType::Camera,
                answer: Box::new(move |allow| {
                    decide.call((if allow {
                        WKPermissionDecision::Grant
                    } else {
                        WKPermissionDecision::Deny
                    },));
                }),
            });
        }
    }
);

/// `https://example.com:8443` из объекта WebKit; `None` — это не сайт.
fn origin_of(origin: &WKSecurityOrigin) -> Option<String> {
    // SAFETY: чтение свойств живого объекта в главном потоке.
    let (scheme, host, port) = unsafe { (origin.protocol(), origin.host(), origin.port()) };
    let url = if port == 0 {
        format!("{scheme}://{host}")
    } else {
        format!("{scheme}://{host}:{port}")
    };
    crate::tabs::permissions::origin_of(&url)
}

impl Hooks {
    pub(super) fn fire(&self, on: On, view: &WKWebView) {
        // Обработчик может добавить другой: список на это время не держим.
        let handlers = self
            .ivars()
            .table
            .borrow()
            .pages
            .get(&on)
            .cloned()
            .unwrap_or_default();
        for handler in handlers {
            handler(view);
        }
    }

    fn fail(&self, view: &WKWebView, error: &NSError, provisional: bool) {
        // macOS 26 кладёт в ошибку адрес только как NSURL, строки рядом больше нет.
        let info = error.userInfo();
        let url = info
            .objectForKey(ns_string!("NSErrorFailingURLKey"))
            .and_then(|v| v.downcast::<NSURL>().ok())
            .and_then(|v| v.absoluteString())
            .or_else(|| {
                info.objectForKey(ns_string!("NSErrorFailingURLStringKey"))?
                    .downcast::<NSString>()
                    .ok()
            })
            .map(|v| v.to_string())
            .unwrap_or_default();
        let failure = Failure {
            domain: error.domain().to_string(),
            code: error.code(),
            message: error.localizedDescription().to_string(),
            url,
            provisional,
        };
        let handlers = self.ivars().table.borrow().failed.clone();
        for handler in handlers {
            handler(view, &failure);
        }
        self.fire(On::Dropped, view);
    }

    fn download(&self, view: &WKWebView, download: &WKDownload) {
        let handler = self.ivars().table.borrow().download.clone();
        if let Some(handler) = handler {
            handler(download);
        }
        self.fire(On::Dropped, view);
    }

    /// Добавить обработчик события страницы.
    pub fn on(&self, on: On, handler: impl Fn(&WKWebView) + 'static) {
        self.ivars()
            .table
            .borrow_mut()
            .pages
            .entry(on)
            .or_default()
            .push(Rc::new(handler));
    }

    pub fn on_fail(&self, handler: impl Fn(&WKWebView, &Failure) + 'static) {
        self.ivars()
            .table
            .borrow_mut()
            .failed
            .push(Rc::new(handler));
    }

    /// Переход до решения wry: `true` — обработчик забрал его себе, дальше не пускать.
    pub fn on_action(&self, handler: impl Fn(&WKNavigationAction) -> bool + 'static) {
        self.ivars()
            .table
            .borrow_mut()
            .action
            .push(Rc::new(handler));
    }

    pub fn on_download(&self, handler: impl Fn(&WKDownload) + 'static) {
        self.ivars().table.borrow_mut().download = Some(Rc::new(handler));
    }

    pub fn on_media(&self, handler: impl Fn(Media) + 'static) {
        self.ivars().table.borrow_mut().media = Some(Rc::new(handler));
    }

    /// Правила из `lists` остановили запрос по этому адресу.
    pub fn on_blocked(&self, lists: &'static [&'static str], handler: impl Fn(&str) + 'static) {
        self.ivars().table.borrow_mut().blocked = Some((lists, Rc::new(handler)));
    }

    /// Webview встал в окно или ушёл из него (зовёт [`view`]). Наблюдатели KVO обязаны
    /// уйти раньше, чем webview уничтожат, а wry перед этим вынимает его из окна.
    pub(super) fn attached(&self, view: &WKWebView, on: bool) {
        if self.ivars().observing.replace(on) == on {
            return;
        }
        for key in [AUDIO, SCREEN, ADDRESS] {
            // `URL` — открытое свойство, оно есть всегда.
            if key != ADDRESS && private_bool(view, key).is_none() {
                continue;
            }
            let key = NSString::from_str(key);
            // SAFETY: свойство есть (проверено выше); наблюдатель снимается здесь же,
            // когда webview уходит из окна, а до тех пор его держит сам webview.
            unsafe {
                if on {
                    view.addObserver_forKeyPath_options_context(
                        self,
                        &key,
                        NSKeyValueObservingOptions::New,
                        null_mut(),
                    );
                } else {
                    view.removeObserver_forKeyPath(self, &key);
                }
            }
        }
    }
}

/// Объект, связанный с webview или его контроллером сообщений (ключ — адрес статика).
static HOOKS_KEY: u8 = 0;
static SHARED_KEY: u8 = 0;

fn associated<T: Message>(owner: &AnyObject, key: &'static u8) -> Option<Retained<T>> {
    // SAFETY: под этим ключом [`associate`] кладёт только объекты нужного вида.
    unsafe {
        let found = objc2::ffi::objc_getAssociatedObject(owner, std::ptr::from_ref(key).cast());
        Retained::retain(found.cast_mut().cast::<T>())
    }
}

fn associate(owner: &AnyObject, key: &'static u8, value: &AnyObject) {
    // SAFETY: оба объекта живые; владелец удерживает значение, пока жив сам.
    unsafe {
        objc2::ffi::objc_setAssociatedObject(
            std::ptr::from_ref(owner).cast_mut(),
            std::ptr::from_ref(key).cast(),
            std::ptr::from_ref(value).cast_mut(),
            objc2::ffi::OBJC_ASSOCIATION_RETAIN_NONATOMIC,
        );
    }
}

/// Обработчики webview; при первом обращении ставит их делегатом вместо wry.
pub fn hooks(webview: &WebView) -> Retained<Hooks> {
    let view = raw(webview);
    if let Some(found) = of(&view) {
        return found;
    }
    let mtm = view.mtm();
    // SAFETY: чтение делегатов живого webview: их поставил wry.
    let (nav, ui) = unsafe { (view.navigationDelegate(), view.UIDelegate()) };
    let weak = |object: Option<&AnyObject>| object.map(Weak::new).unwrap_or_default();
    let state = State {
        nav: weak(nav.as_deref().map(|d| d.as_ref())),
        ui: weak(ui.as_deref().map(|d| d.as_ref())),
        table: RefCell::default(),
        observing: Cell::new(false),
    };
    let hooks = Hooks::alloc(mtm).set_ivars(state);
    // SAFETY: `init` у NSObject без аргументов.
    let hooks: Retained<Hooks> = unsafe { msg_send![super(hooks), init] };
    associate(&view, &HOOKS_KEY, &hooks);
    // SAFETY: webview держит делегатов слабо, а сам объект живёт столько же, сколько он.
    unsafe {
        view.setNavigationDelegate(Some(ProtocolObject::from_ref(&*hooks)));
        view.setUIDelegate(Some(ProtocolObject::from_ref(&*hooks)));
    }
    view::prepare(&view);
    // SAFETY: чтение свойства живого webview.
    let on = unsafe { view.superview() }.is_some();
    hooks.attached(&view, on);
    hooks
}

/// Обработчики webview, если их уже поставили.
pub(super) fn of(view: &WKWebView) -> Option<Retained<Hooks>> {
    associated(view, &HOOKS_KEY)
}

// ---------- сообщения страниц ----------

/// Что уже стоит на контроллере сообщений. Окно, которое открыл сайт, делит контроллер
/// с открывшей вкладкой: второй раз тот же скрипт или канал ставить нельзя.
struct Shared {
    done: RefCell<HashSet<String>>,
    /// Скрипты, которые меняются на ходу ([`replace_script`]), по имени.
    live: RefCell<HashMap<String, Retained<WKUserScript>>>,
}

define_class!(
    // SAFETY: NSObject ничего не требует от наследников; `Drop` не реализован.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "BastionMessages"]
    #[ivars = Shared]
    struct Messages;

    // SAFETY: у протокола нет требований к реализации.
    unsafe impl NSObjectProtocol for Messages {}

    // SAFETY: подпись метода — из заголовка WebKit.
    unsafe impl WKScriptMessageHandler for Messages {
        #[unsafe(method(userContentController:didReceiveScriptMessage:))]
        fn received(&self, _controller: &WKUserContentController, message: &WKScriptMessage) {
            // Канал общий для вкладки и открытых ею окон: чьё сообщение — знает webview.
            // SAFETY: чтение свойств живого сообщения в главном потоке.
            let (view, name) = unsafe { (message.webView(), message.name()) };
            let Some(hooks) = view.and_then(|v| of(&v)) else {
                return;
            };
            let handler = hooks
                .ivars()
                .table
                .borrow()
                .messages
                .get(&name.to_string())
                .cloned();
            if let Some(handler) = handler {
                handler(message);
            }
        }
    }
);

fn shared(controller: &WKUserContentController, mtm: MainThreadMarker) -> Retained<Messages> {
    if let Some(found) = associated(controller, &SHARED_KEY) {
        return found;
    }
    let made = Messages::alloc(mtm).set_ivars(Shared {
        done: RefCell::default(),
        live: RefCell::default(),
    });
    // SAFETY: `init` у NSObject без аргументов.
    let made: Retained<Messages> = unsafe { msg_send![super(made), init] };
    associate(controller, &SHARED_KEY, &made);
    made
}

/// Мир скриптов: `None` — тот же, где живёт сама страница; имя — изолированный, его
/// каналы и переменные странице не видны.
fn world(name: Option<&str>, mtm: MainThreadMarker) -> Retained<WKContentWorld> {
    // SAFETY: вызовы в главном потоке.
    unsafe {
        match name {
            Some(name) => WKContentWorld::worldWithName(&NSString::from_str(name), mtm),
            None => WKContentWorld::pageWorld(mtm),
        }
    }
}

/// Канал `webkit.messageHandlers.<name>` мира `in_world` для этого webview.
pub fn listen(
    webview: &WebView,
    name: &str,
    in_world: Option<&str>,
    handler: impl Fn(&WKScriptMessage) + 'static,
) {
    hooks(webview)
        .ivars()
        .table
        .borrow_mut()
        .messages
        .insert(name.to_owned(), Rc::new(handler));
    let view = raw(webview);
    let mtm = view.mtm();
    // SAFETY: чтение свойств живого webview.
    let controller = unsafe { view.configuration().userContentController() };
    let shared = shared(&controller, mtm);
    if !shared
        .ivars()
        .done
        .borrow_mut()
        .insert(format!("message:{name}"))
    {
        return;
    }
    // SAFETY: имя на этом контроллере ещё не занято — повтор бросил бы исключение.
    unsafe {
        controller.addScriptMessageHandler_contentWorld_name(
            ProtocolObject::from_ref(&*shared),
            &world(in_world, mtm),
            &NSString::from_str(name),
        );
    }
}

/// Скрипт в начале каждой страницы webview. `key` — чтобы не поставить дважды.
pub fn script(webview: &WebView, key: &str, source: &str, main_only: bool, in_world: Option<&str>) {
    let view = raw(webview);
    let mtm = view.mtm();
    // SAFETY: чтение свойств живого webview.
    let controller = unsafe { view.configuration().userContentController() };
    let shared = shared(&controller, mtm);
    if !shared
        .ivars()
        .done
        .borrow_mut()
        .insert(format!("script:{key}"))
    {
        return;
    }
    // SAFETY: объекты живые, вызовы в главном потоке.
    unsafe {
        let script = WKUserScript::initWithSource_injectionTime_forMainFrameOnly_inContentWorld(
            WKUserScript::alloc(mtm),
            &NSString::from_str(source),
            WKUserScriptInjectionTime::AtDocumentStart,
            main_only,
            &world(in_world, mtm),
        );
        controller.addUserScript(&script);
    }
}

/// Скрипт всех фреймов, который меняют на ходу: прежний с этим именем убираем.
/// Действует со следующей страницы.
pub fn replace_script(webview: &WebView, key: &str, source: Option<&str>) {
    let view = raw(webview);
    let mtm = view.mtm();
    // SAFETY: чтение свойств живого webview.
    let controller = unsafe { view.configuration().userContentController() };
    let shared = shared(&controller, mtm);
    let mut live = shared.ivars().live.borrow_mut();
    // SAFETY: объекты живые, вызовы в главном потоке.
    unsafe {
        if let Some(old) = live.remove(key) {
            // Убрать один скрипт WebKit не умеет: снимаем все и ставим остальные обратно.
            let all = controller.userScripts();
            controller.removeAllUserScripts();
            for script in all.iter().filter(|s| *s != old) {
                controller.addUserScript(&script);
            }
        }
        if let Some(source) = source {
            let script = WKUserScript::initWithSource_injectionTime_forMainFrameOnly_inContentWorld(
                WKUserScript::alloc(mtm),
                &NSString::from_str(source),
                WKUserScriptInjectionTime::AtDocumentStart,
                false,
                &world(None, mtm),
            );
            controller.addUserScript(&script);
            live.insert(key.to_owned(), script);
        }
    }
}

/// Текст сообщения страницы (строка); остальное не принимаем.
pub fn text(message: &WKScriptMessage) -> Option<String> {
    // SAFETY: чтение свойства живого сообщения.
    unsafe { message.body() }
        .downcast::<NSString>()
        .ok()
        .map(|s| s.to_string())
}

/// Сообщение от документа главного фрейма.
pub fn from_main_frame(message: &WKScriptMessage) -> bool {
    // SAFETY: чтение свойств живого сообщения.
    unsafe { message.frameInfo().isMainFrame() }
}

/// Origin документа, который прислал сообщение: его знает WebKit, а не страница.
pub fn sender(message: &WKScriptMessage) -> Option<String> {
    // SAFETY: чтение свойств живого сообщения.
    let origin = unsafe { message.frameInfo().securityOrigin() };
    origin_of(&origin)
}
