//! Окошки, которые открывают страницы: `alert`, `confirm`, `prompt` и вход по паролю
//! сервера (HTTP Basic). Сам WebKit их не показывает, а wry — молча закрывает.

use block2::{Block, RcBlock};
use objc2::{MainThreadMarker, MainThreadOnly, rc::Retained, runtime::Bool};
use objc2_app_kit::{
    NSAlert, NSAlertFirstButtonReturn, NSModalResponse, NSSecureTextField, NSStackView,
    NSTextField, NSUserInterfaceLayoutOrientation, NSView, NSWindow,
};
use objc2_foundation::{
    NSArray, NSPoint, NSRect, NSSize, NSString, NSURLAuthenticationChallenge,
    NSURLAuthenticationMethodDefault, NSURLAuthenticationMethodHTTPBasic,
    NSURLAuthenticationMethodHTTPDigest, NSURLAuthenticationMethodNTLM, NSURLCredential,
    NSURLCredentialPersistence, NSURLSessionAuthChallengeDisposition, ns_string,
};
use objc2_web_kit::{WKFrameInfo, WKWebView};

/// Длиннее сообщение сайта не показываем: окошко не влезло бы на экран.
const MAX_TEXT: usize = 2000;
const FIELD_WIDTH: f64 = 280.0;

/// Кто спрашивает: сайт фрейма, а не страницы — реклама не выдаст себя за неё.
fn asker(frame: &WKFrameInfo) -> String {
    // SAFETY: чтение свойств живого фрейма в главном потоке.
    let host = unsafe { frame.securityOrigin().host() }.to_string();
    if host.is_empty() {
        "Сообщение страницы".into()
    } else {
        format!("Сообщение с сайта {host}")
    }
}

fn short(text: &str) -> Retained<NSString> {
    let mut out: String = text.chars().take(MAX_TEXT).collect();
    if out.len() < text.len() {
        out.push('…');
    }
    NSString::from_str(&out)
}

fn window(title: &str, text: &str, buttons: &[&str], mtm: MainThreadMarker) -> Retained<NSAlert> {
    let alert = NSAlert::new(mtm);
    alert.setMessageText(&NSString::from_str(title));
    alert.setInformativeText(&short(text));
    for button in buttons {
        alert.addButtonWithTitle(&NSString::from_str(button));
    }
    alert
}

/// Показать окошко над окном вкладки. Без окна (вкладка спрятана) — сразу «Отмена».
fn show(alert: &NSAlert, over: Option<&NSWindow>, done: impl Fn(bool) + 'static) {
    match over {
        Some(over) => {
            let done = RcBlock::new(move |answer: NSModalResponse| {
                done(answer == NSAlertFirstButtonReturn);
            });
            alert.beginSheetModalForWindow_completionHandler(over, Some(&done));
        }
        None => done(false),
    }
}

/// Окно вкладки, если вкладка на экране.
fn owner(view: &WKWebView) -> Option<Retained<NSWindow>> {
    if view.isHiddenOrHasHiddenAncestor() {
        return None;
    }
    view.window()
}

fn field(text: &str, secret: bool, mtm: MainThreadMarker) -> Retained<NSTextField> {
    let frame = NSRect::new(NSPoint::new(0.0, 0.0), NSSize::new(FIELD_WIDTH, 24.0));
    let field: Retained<NSTextField> = if secret {
        NSSecureTextField::initWithFrame(NSSecureTextField::alloc(mtm), frame).into_super()
    } else {
        NSTextField::initWithFrame(NSTextField::alloc(mtm), frame)
    };
    field.setStringValue(&NSString::from_str(text));
    field
}

pub fn alert(view: &WKWebView, message: &NSString, frame: &WKFrameInfo, done: &Block<dyn Fn()>) {
    let alert = window(&asker(frame), &message.to_string(), &["ОК"], view.mtm());
    let done = done.copy();
    show(&alert, owner(view).as_deref(), move |_| done.call(()));
}

pub fn confirm(
    view: &WKWebView,
    message: &NSString,
    frame: &WKFrameInfo,
    done: &Block<dyn Fn(Bool)>,
) {
    let alert = window(
        &asker(frame),
        &message.to_string(),
        &["ОК", "Отмена"],
        view.mtm(),
    );
    let done = done.copy();
    show(&alert, owner(view).as_deref(), move |yes| {
        done.call((Bool::new(yes),));
    });
}

pub fn prompt(
    view: &WKWebView,
    message: &NSString,
    text: Option<&NSString>,
    frame: &WKFrameInfo,
    done: &Block<dyn Fn(*mut NSString)>,
) {
    let mtm = view.mtm();
    let alert = window(&asker(frame), &message.to_string(), &["ОК", "Отмена"], mtm);
    let field = field(
        &text.map(NSString::to_string).unwrap_or_default(),
        false,
        mtm,
    );
    alert.setAccessoryView(Some(&field));
    // Курсор — сразу в поле.
    alert.window().setInitialFirstResponder(Some(&field));
    let done = done.copy();
    show(&alert, owner(view).as_deref(), move |yes| {
        let text = yes.then(|| field.stringValue());
        done.call((text
            .as_ref()
            .map_or(std::ptr::null_mut(), |t| Retained::as_ptr(t).cast_mut()),));
    });
}

type Answer = Block<dyn Fn(NSURLSessionAuthChallengeDisposition, *mut NSURLCredential)>;

/// Сервер просит имя и пароль. Остальные проверки (сертификаты) — как решит система.
pub fn sign_in(view: &WKWebView, challenge: &NSURLAuthenticationChallenge, answer: &Answer) {
    let space = challenge.protectionSpace();
    let method = space.authenticationMethod();
    // SAFETY: строковые константы Foundation.
    let by_password = unsafe {
        [
            NSURLAuthenticationMethodDefault,
            NSURLAuthenticationMethodHTTPBasic,
            NSURLAuthenticationMethodHTTPDigest,
            NSURLAuthenticationMethodNTLM,
        ]
    }
    .into_iter()
    .any(|m| *m == *method);
    // Релею Bastion пароль не нужен: спрашивает чужой прокси — пусть решает система.
    if !by_password || space.isProxy() {
        answer.call((
            NSURLSessionAuthChallengeDisposition::PerformDefaultHandling,
            std::ptr::null_mut(),
        ));
        return;
    }
    let cancel = NSURLSessionAuthChallengeDisposition::CancelAuthenticationChallenge;
    let mtm = view.mtm();
    let secure = space.receivesCredentialSecurely();
    let mut text = if challenge.previousFailureCount() > 0 {
        "Имя или пароль не подошли. Попробуйте ещё раз.".to_owned()
    } else {
        "Сервер просит имя пользователя и пароль.".to_owned()
    };
    if !secure {
        text.push_str(" Соединение не защищено: пароль уйдёт в открытом виде.");
    }
    let alert = window(
        &format!("Вход на {}", space.host()),
        &text,
        &["Войти", "Отмена"],
        mtm,
    );
    let (name, password) = (field("", false, mtm), field("", true, mtm));
    name.setPlaceholderString(Some(ns_string!("Имя пользователя")));
    password.setPlaceholderString(Some(ns_string!("Пароль")));
    let views: [&NSView; 2] = [&name, &password];
    let stack = NSStackView::stackViewWithViews(&NSArray::from_slice(&views), mtm);
    stack.setOrientation(NSUserInterfaceLayoutOrientation::Vertical);
    stack.setFrame(NSRect::new(
        NSPoint::new(0.0, 0.0),
        NSSize::new(FIELD_WIDTH, 56.0),
    ));
    alert.setAccessoryView(Some(&stack));
    alert.window().setInitialFirstResponder(Some(&name));
    let answer = answer.copy();
    show(&alert, owner(view).as_deref(), move |yes| {
        if !yes {
            answer.call((cancel, std::ptr::null_mut()));
            return;
        }
        let credential = NSURLCredential::credentialWithUser_password_persistence(
            &name.stringValue(),
            &password.stringValue(),
            NSURLCredentialPersistence::ForSession,
        );
        answer.call((
            NSURLSessionAuthChallengeDisposition::UseCredential,
            Retained::as_ptr(&credential).cast_mut(),
        ));
    });
}
