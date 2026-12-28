//! То, чего нет у класса webview из wry: вырезы, фокус, меню правого щелчка, снимок.
//!
//! wry создаёт webview своим классом `WryWebView` — наследником `WKWebView`. Методы
//! AppKit, которые он не переопределил, добавляем этому классу при первом webview
//! ([`prepare`]): каждый сначала зовёт родной метод `WKWebView`.

use std::{cell::RefCell, collections::HashMap, sync::Once};

use block2::RcBlock;
use objc2::{
    ClassType, DefinedClass, MainThreadMarker, MainThreadOnly, define_class, ffi, msg_send,
    rc::{Retained, Weak},
    runtime::{AnyClass, AnyObject, Bool, Imp, NSObject, NSObjectProtocol, Sel},
    sel,
};
use objc2_app_kit::{
    NSBitmapImageFileType, NSBitmapImageRep, NSEvent, NSImage, NSMenu, NSMenuItem, NSView,
};
use objc2_core_foundation::{CGFloat, CGPoint, CGRect, CGSize};
use objc2_core_graphics::{CGMutablePath, CGPath};
use objc2_foundation::{NSDictionary, NSError, NSNumber, NSPoint, NSString};
use objc2_quartz_core::{CAShapeLayer, CATransaction, kCAFillRuleEvenOdd};
use objc2_web_kit::{WKSnapshotConfiguration, WKWebView};
use wry::WebView;

use super::{hooks::On, raw};

/// Прямоугольник со скруглением в координатах webview: от левого верхнего угла.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Area {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
    pub radius: f64,
}

impl Area {
    fn contains(&self, x: f64, y: f64) -> bool {
        (self.x..self.x + self.w).contains(&x) && (self.y..self.y + self.h).contains(&y)
    }
}

type MenuHook = std::rc::Rc<dyn Fn(&NSMenu, MainThreadMarker)>;

thread_local! {
    /// Вырезы webview по его адресу: щелчок в вырезе достаётся тому, что под ним.
    static HOLES: RefCell<HashMap<usize, Vec<Area>>> = RefCell::default();
    static MENUS: RefCell<HashMap<usize, MenuHook>> = RefCell::default();
    /// Живые webview. Уход из окна — ещё не конец: на время полного экрана WebKit
    /// вынимает webview и возвращает обратно, поэтому записи живут, пока жив он сам.
    static ALIVE: RefCell<Vec<(usize, Weak<WKWebView>)>> = RefCell::default();
}

/// Запоминает новый webview и забывает уничтоженные: их адрес может достаться новому.
fn remember(view: &WKWebView) {
    let gone = ALIVE.with_borrow_mut(|alive| {
        let mut gone = vec![key(view)];
        alive.retain(|(at, weak)| {
            let live = *at != key(view) && weak.load().is_some();
            if !live {
                gone.push(*at);
            }
            live
        });
        alive.push((key(view), Weak::new(view)));
        gone
    });
    HOLES.with_borrow_mut(|holes| holes.retain(|at, _| !gone.contains(at)));
    // Обработчики уничтожаем уже вне заимствования.
    let old: Vec<_> =
        MENUS.with_borrow_mut(|menus| gone.iter().filter_map(|at| menus.remove(at)).collect());
    drop(old);
}

fn key(view: &WKWebView) -> usize {
    std::ptr::from_ref(view) as usize
}

/// Логическое свойство объекта закрытого класса; нет такого — `false`.
pub(super) fn flag(object: &AnyObject, getter: Sel) -> bool {
    // SAFETY: `respondsToSelector:` есть у любого NSObject, а сам метод — без
    // аргументов и возвращает BOOL (проверено наличие).
    unsafe {
        let known: bool = msg_send![object, respondsToSelector: getter];
        known
            && object.class().instance_method(getter).is_some_and(|_| {
                let call: extern "C-unwind" fn(&AnyObject, Sel) -> Bool =
                    std::mem::transmute(ffi::objc_msgSend as unsafe extern "C-unwind" fn());
                call(object, getter).as_bool()
            })
    }
}

// ---------- методы, которые добавляем классу ----------

extern "C-unwind" fn hit_test(this: &WKWebView, _: Sel, point: NSPoint) -> *mut NSView {
    let inside = HOLES.with_borrow(|holes| {
        let Some(holes) = holes.get(&key(this)) else {
            return false;
        };
        // Точка — в координатах родителя, а вырезы — от угла самого webview.
        // SAFETY: родитель живой, пока webview в окне.
        let at = this.convertPoint_fromView(point, unsafe { this.superview() }.as_deref());
        let y = if this.isFlipped() {
            at.y
        } else {
            this.bounds().size.height - at.y
        };
        holes.iter().any(|hole| hole.contains(at.x, y))
    });
    if inside {
        return std::ptr::null_mut();
    }
    // SAFETY: родной метод NSView с той же подписью.
    unsafe { msg_send![super(this, WKWebView::class()), hitTest: point] }
}

extern "C-unwind" fn become_first_responder(this: &WKWebView, _: Sel) -> Bool {
    // SAFETY: родной метод NSResponder с той же подписью.
    let taken: Bool = unsafe { msg_send![super(this, WKWebView::class()), becomeFirstResponder] };
    if taken.as_bool()
        && let Some(hooks) = super::hooks::of(this)
    {
        hooks.fire(On::Focused, this);
    }
    taken
}

extern "C-unwind" fn will_open_menu(this: &WKWebView, _: Sel, menu: &NSMenu, event: &NSEvent) {
    // SAFETY: родной метод NSView с той же подписью.
    unsafe {
        let () = msg_send![super(this, WKWebView::class()), willOpenMenu: menu, withEvent: event];
    }
    let hook = MENUS.with_borrow(|menus| menus.get(&key(this)).cloned());
    if let Some(hook) = hook {
        hook(menu, this.mtm());
    }
}

extern "C-unwind" fn did_move(this: &WKWebView, _: Sel) {
    // SAFETY: родной метод NSView с той же подписью; родитель читается у живого webview.
    let on = unsafe {
        let () = msg_send![super(this, WKWebView::class()), viewDidMoveToSuperview];
        this.superview().is_some()
    };
    if let Some(hooks) = super::hooks::of(this) {
        hooks.attached(this, on);
    }
}

/// Готовит webview: добавляет методы его классу (один раз) и включает жесты.
pub(super) fn prepare(view: &WKWebView) {
    remember(view);
    // Проверка адресов на серверах Apple: как и SmartScreen на Windows, выключена —
    // её запросы идут мимо прокси, в том числе мимо Tor.
    // SAFETY: настройки принадлежат живому webview, вызов в главном потоке.
    unsafe {
        view.configuration()
            .preferences()
            .setFraudulentWebsiteWarningEnabled(false);
    }
    static ONCE: Once = Once::new();
    ONCE.call_once(|| {
        let class: &AnyClass = AnyObject::class(view.as_ref());
        // Свой класс — не системный `WKWebView`: его методы не трогаем.
        if std::ptr::eq(class, WKWebView::class()) {
            return;
        }
        // SAFETY: подписи функций совпадают с методами AppKit, а строки типов — с
        // подписями (d — CGFloat, B — BOOL). Методов этих у класса wry нет, поэтому
        // `class_addMethod` ничего не заменяет.
        unsafe {
            let add = |name: Sel, imp: Imp, types: &std::ffi::CStr| {
                if !ffi::class_addMethod(
                    std::ptr::from_ref(class).cast_mut(),
                    name,
                    imp,
                    types.as_ptr(),
                )
                .as_bool()
                {
                    eprintln!("webview: метод {name} не добавлен");
                }
            };
            add(
                sel!(hitTest:),
                std::mem::transmute::<
                    extern "C-unwind" fn(&'static WKWebView, Sel, NSPoint) -> *mut NSView,
                    Imp,
                >(hit_test),
                c"@@:{CGPoint=dd}",
            );
            add(
                sel!(becomeFirstResponder),
                std::mem::transmute::<extern "C-unwind" fn(&'static WKWebView, Sel) -> Bool, Imp>(
                    become_first_responder,
                ),
                c"B@:",
            );
            add(
                sel!(willOpenMenu:withEvent:),
                std::mem::transmute::<
                    extern "C-unwind" fn(
                        &'static WKWebView,
                        Sel,
                        &'static NSMenu,
                        &'static NSEvent,
                    ),
                    Imp,
                >(will_open_menu),
                c"v@:@@",
            );
            add(
                sel!(viewDidMoveToSuperview),
                std::mem::transmute::<extern "C-unwind" fn(&'static WKWebView, Sel), Imp>(did_move),
                c"v@:",
            );
        }
    });
}

// ---------- вырезы ----------

/// Прорезает вырезы в webview; пустой список их заделывает. Щелчок в вырезе достаётся
/// интерфейсу под страницей.
pub fn set_holes(webview: &WebView, holes: Vec<Area>) {
    let view = raw(webview);
    let Some(layer) = view.layer() else {
        return;
    };
    CATransaction::begin();
    // Без своей анимации слоя: вырез обязан совпадать с окошком в каждом кадре.
    CATransaction::setDisableActions(true);
    // SAFETY: слой принадлежит живому webview, путь и маска созданы здесь же.
    unsafe {
        if holes.is_empty() {
            layer.setMask(None);
        } else {
            let path = CGMutablePath::new();
            // Заведомо больше любого webview: размер окна маску не портит.
            let big: CGFloat = 32768.0;
            CGMutablePath::add_rect(
                Some(&path),
                std::ptr::null(),
                CGRect::new(CGPoint::new(-big, -big), CGSize::new(2.0 * big, 2.0 * big)),
            );
            for hole in &holes {
                let y = if view.isFlipped() {
                    hole.y
                } else {
                    view.bounds().size.height - hole.y - hole.h
                };
                let rect = view.convertRectToLayer(CGRect::new(
                    CGPoint::new(hole.x, y),
                    CGSize::new(hole.w, hole.h),
                ));
                let r = hole
                    .radius
                    .min(rect.size.width / 2.0)
                    .min(rect.size.height / 2.0)
                    .max(0.0);
                CGMutablePath::add_rounded_rect(Some(&path), std::ptr::null(), rect, r, r);
            }
            let mask = CAShapeLayer::new();
            let path: &CGPath = &path;
            mask.setPath(Some(path));
            // Внутри выреза путь проходит дважды — там маска пустая.
            mask.setFillRule(kCAFillRuleEvenOdd);
            layer.setMask(Some(&mask));
        }
    }
    CATransaction::commit();
    HOLES.with_borrow_mut(|all| {
        if holes.is_empty() {
            all.remove(&key(&view));
        } else {
            all.insert(key(&view), holes);
        }
    });
}

// ---------- меню правого щелчка ----------

/// Дополнить меню правого щелчка по странице.
pub fn on_menu(webview: &WebView, hook: impl Fn(&NSMenu, MainThreadMarker) + 'static) {
    super::hooks(webview);
    MENUS.with_borrow_mut(|menus| menus.insert(key(&raw(webview)), std::rc::Rc::new(hook)));
}

pub struct ActionState {
    run: Box<dyn Fn()>,
}

define_class!(
    // SAFETY: NSObject ничего не требует от наследников; `Drop` не реализован.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "BastionAction"]
    #[ivars = ActionState]
    pub struct Action;

    // SAFETY: у протокола нет требований к реализации.
    unsafe impl NSObjectProtocol for Action {}

    impl Action {
        #[unsafe(method(run:))]
        fn run(&self, _sender: Option<&AnyObject>) {
            (self.ivars().run)();
        }
    }
);

/// Пункт меню с действием. Меню держит цель слабо — держит её сам пункт.
pub fn menu_item(
    title: &str,
    key: &str,
    mtm: MainThreadMarker,
    run: impl Fn() + 'static,
) -> Retained<NSMenuItem> {
    let action = Action::alloc(mtm).set_ivars(ActionState { run: Box::new(run) });
    // SAFETY: `init` у NSObject без аргументов; `run:` у цели есть.
    unsafe {
        let action: Retained<Action> = msg_send![super(action), init];
        let item = NSMenuItem::initWithTitle_action_keyEquivalent(
            NSMenuItem::alloc(mtm),
            &NSString::from_str(title),
            Some(sel!(run:)),
            &NSString::from_str(key),
        );
        item.setTarget(Some(&action));
        item.setRepresentedObject(Some(&action));
        item
    }
}

// ---------- снимок страницы ----------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Picture {
    Png,
    Jpeg,
}

/// Сколько пикселей в точке экрана, где стоит webview (2 — Retina).
pub fn scale(webview: &WebView) -> f64 {
    raw(webview)
        .window()
        .map_or(1.0, |window| window.backingScaleFactor())
}

/// Снимает видимую часть страницы. `width` — ширина картинки в точках (`None` — как на
/// экране). Ответ придёт в главный поток; `None` — не вышло.
pub fn snapshot(
    webview: &WebView,
    width: Option<f64>,
    format: Picture,
    done: impl Fn(Option<Vec<u8>>) + 'static,
) {
    snapshot_view(&raw(webview), width, format, done);
}

pub fn snapshot_view(
    view: &WKWebView,
    width: Option<f64>,
    format: Picture,
    done: impl Fn(Option<Vec<u8>>) + 'static,
) {
    // SAFETY: webview живой, настройки созданы здесь же; блок WebKit удерживает сам.
    unsafe {
        let config = WKSnapshotConfiguration::new(view.mtm());
        // Страница и так на экране: ждать нового кадра незачем.
        config.setAfterScreenUpdates(false);
        if let Some(width) = width {
            config.setSnapshotWidth(Some(&NSNumber::new_f64(width)));
        }
        let handler = RcBlock::new(move |image: *mut NSImage, _error: *mut NSError| {
            // Картинку WebKit держит до конца вызова.
            done(image.as_ref().and_then(|image| encode(image, format)));
        });
        view.takeSnapshotWithConfiguration_completionHandler(Some(&config), &handler);
    }
}

fn encode(image: &NSImage, format: Picture) -> Option<Vec<u8>> {
    let tiff = image.TIFFRepresentation()?;
    let bitmap = NSBitmapImageRep::imageRepWithData(&tiff)?;
    let kind = match format {
        Picture::Png => NSBitmapImageFileType::PNG,
        Picture::Jpeg => NSBitmapImageFileType::JPEG,
    };
    // SAFETY: пустой словарь свойств — умолчания системы.
    let data = unsafe { bitmap.representationUsingType_properties(kind, &NSDictionary::new()) }?;
    Some(data.to_vec())
}
