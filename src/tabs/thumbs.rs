//! Картинки страниц для обзора вкладок (`app/overview.rs`, `ui/overview.js`).
//!
//! Движок рисует только страницу на экране: спрятанный WebView2 кадров не даёт. Поэтому
//! страница снимается, пока её видно, — вскоре после загрузки и перехода на вкладку, потом
//! не чаще раза в минуту, — а обзор показывает последнюю картинку. Она остаётся и у
//! уснувшей вкладки.
//!
//! Картинки уменьшены до [`WIDTH`] точек (десятки килобайт), живут только в памяти и
//! пропадают вместе со вкладкой: на диск не пишутся, в окне инкогнито — тоже. Интерфейс
//! берёт их по своему протоколу (`thumb/<вкладка>-<версия>.jpg`), у сайтов его нет.

use std::{
    collections::HashMap,
    sync::{
        Mutex,
        atomic::{AtomicU64, Ordering},
    },
    thread,
    time::{Duration, Instant},
};

use serde::Serialize;
use tao::event_loop::EventLoopProxy;
use wry::WebView;

use super::TabId;
use crate::events::UserEvent;

/// Самая крупная карточка обзора — около 400 точек; с запасом на плотный экран.
const WIDTH: u32 = 640;
/// Страница загрузилась или на неё перешли: столько ждём, пока она дорисуется.
const SETTLE: Duration = Duration::from_millis(1200);
/// Картинка моложе — на страницу только что смотрели, снова не снимаем.
const FRESH: Duration = Duration::from_secs(5);
/// Страница долго на экране: её картинку обновляем не чаще.
pub const STALE: Duration = Duration::from_secs(60);

#[derive(Debug)]
pub enum Event {
    /// Страница должна была дорисоваться: пора снять.
    Due(TabId),
    /// Картинка готова (JPEG) или не вышла. `url` — что было во вкладке при съёмке.
    Taken {
        tab: TabId,
        url: String,
        jpeg: Option<Vec<u8>>,
    },
}

struct Thumb {
    version: u64,
    url: String,
    jpeg: Vec<u8>,
    at: Instant,
}

/// Протокол интерфейса может звать `serve` из любого потока, поэтому не thread-local.
static STORE: Mutex<Option<HashMap<TabId, Thumb>>> = Mutex::new(None);
static NEXT_VERSION: AtomicU64 = AtomicU64::new(1);

fn with<T: Default>(f: impl FnOnce(&mut HashMap<TabId, Thumb>) -> T) -> T {
    STORE
        .lock()
        .map(|mut store| f(store.get_or_insert_default()))
        .unwrap_or_default()
}

/// Картинка вкладки для интерфейса.
#[derive(Debug, Serialize, PartialEq, Eq)]
pub struct View {
    pub id: TabId,
    pub src: String,
}

pub fn put(tab: TabId, url: String, jpeg: Vec<u8>) {
    let version = NEXT_VERSION.fetch_add(1, Ordering::Relaxed);
    let at = Instant::now();
    with(|s| {
        s.insert(
            tab,
            Thumb {
                version,
                url,
                jpeg,
                at,
            },
        );
    });
}

pub fn forget(tab: TabId) {
    with(|s| {
        s.remove(&tab);
    });
}

/// Оставить картинки только вкладок, для которых `keep`.
pub fn retain(keep: impl Fn(TabId) -> bool) {
    with(|s| s.retain(|&id, _| keep(id)));
}

/// Картинка вкладки, если на ней всё ещё тот же сайт: вкладку могли увести на другой,
/// пока она в фоне, и прежняя картинка показывала бы не то.
pub fn view(tab: TabId, url: &str) -> Option<View> {
    with(|s| {
        s.get(&tab)
            .filter(|t| same_site(&t.url, url))
            .map(|t| View {
                id: tab,
                src: format!("thumb/{tab}-{}.jpg", t.version),
            })
    })
}

/// Нужна ли вкладке новая картинка: прежней нет, она с другой страницы или старше `limit`.
fn older(tab: TabId, url: &str, limit: Duration) -> bool {
    with(|s| {
        Some(
            s.get(&tab)
                .is_none_or(|t| t.url != url || t.at.elapsed() >= limit),
        )
    })
    .unwrap_or(false)
}

/// Снять после загрузки или перехода.
pub fn wants(tab: TabId, url: &str) -> bool {
    older(tab, url, FRESH)
}

/// Обновить у страницы, которая давно на экране.
pub fn is_stale(tab: TabId, url: &str) -> bool {
    older(tab, url, STALE)
}

pub fn same_site(a: &str, b: &str) -> bool {
    let host = |u: &str| {
        url::Url::parse(u)
            .ok()
            .and_then(|u| u.host_str().map(str::to_owned))
    };
    a == b || host(a).is_some_and(|h| host(b).as_ref() == Some(&h))
}

/// Отдаёт картинку по пути вида `/thumb/12-3.jpg`.
pub fn serve(path: &str) -> Option<(&'static str, Vec<u8>)> {
    let (tab, version) = path
        .strip_prefix("/thumb/")?
        .strip_suffix(".jpg")?
        .split_once('-')?;
    let (tab, version): (TabId, u64) = (tab.parse().ok()?, version.parse().ok()?);
    with(|s| {
        s.get(&tab)
            .filter(|t| t.version == version)
            .map(|t| ("image/jpeg", t.jpeg.clone()))
    })
}

/// Напомнить о съёмке, когда страница дорисуется.
pub fn later(tab: TabId, events: &EventLoopProxy<UserEvent>) {
    let events = events.clone();
    thread::spawn(move || {
        thread::sleep(SETTLE);
        let _ = events.send_event(UserEvent::Thumb(Event::Due(tab)));
    });
}

/// Уменьшает готовый снимок страницы (PNG или JPEG) в фоне; ответ — [`Event::Taken`].
#[cfg(windows)]
pub fn shrink(tab: TabId, url: String, image: Vec<u8>, events: &EventLoopProxy<UserEvent>) {
    let events = events.clone();
    thread::spawn(move || {
        let jpeg = scale::to_jpeg(&image, WIDTH)
            .inspect_err(|err| eprintln!("картинка вкладки не вышла: {err}"))
            .ok();
        let _ = events.send_event(UserEvent::Thumb(Event::Taken { tab, url, jpeg }));
    });
}

/// Снимает страницу, которая сейчас на экране; ответ — [`Event::Taken`].
#[cfg(windows)]
pub fn capture(webview: &WebView, tab: TabId, url: String, events: &EventLoopProxy<UserEvent>) {
    use wry::WebViewExtWindows;
    let events = events.clone();
    super::snapshot::capture_image(
        &webview.webview(),
        super::snapshot::Format::Jpeg,
        move |image| {
            if let Some(image) = image {
                shrink(tab, url, image, &events);
            }
        },
    );
}

#[cfg(target_os = "linux")]
pub fn capture(webview: &WebView, tab: TabId, url: String, events: &EventLoopProxy<UserEvent>) {
    use gtk::{cairo, gio};
    use webkit2gtk::{SnapshotOptions, SnapshotRegion, WebViewExt};
    use wry::WebViewExtUnix;

    fn jpeg(page: &cairo::Surface) -> Option<Vec<u8>> {
        let page = cairo::ImageSurface::try_from(page.clone()).ok()?;
        let (w, h) = (f64::from(page.width()), f64::from(page.height()));
        if w < 1.0 || h < 1.0 {
            return None;
        }
        let k = (f64::from(WIDTH) / w).min(1.0);
        let (tw, th) = ((w * k).round() as i32, (h * k).round().max(1.0) as i32);
        let small = cairo::ImageSurface::create(cairo::Format::Rgb24, tw, th).ok()?;
        let cr = cairo::Context::new(&small).ok()?;
        cr.scale(k, k);
        cr.set_source_surface(&page, 0.0, 0.0).ok()?;
        // Good при уменьшении усредняет точки: текст остаётся похож на текст.
        cr.source().set_filter(cairo::Filter::Good);
        cr.paint().ok()?;
        drop(cr);
        gtk::gdk::pixbuf_get_from_surface(&small, 0, 0, tw, th)?
            .save_to_bufferv("jpeg", &[("quality", "82")])
            .ok()
    }

    let events = events.clone();
    webview.webview().snapshot(
        SnapshotRegion::Visible,
        SnapshotOptions::NONE,
        gio::Cancellable::NONE,
        move |page| {
            let jpeg = page.ok().as_ref().and_then(jpeg);
            let _ = events.send_event(UserEvent::Thumb(Event::Taken { tab, url, jpeg }));
        },
    );
}

#[cfg(target_os = "macos")]
pub fn capture(webview: &WebView, tab: TabId, url: String, events: &EventLoopProxy<UserEvent>) {
    use crate::mac::view::{Picture, snapshot};
    let events = events.clone();
    // Ширина — в точках экрана: на Retina картинка вышла бы вдвое крупнее.
    let width = f64::from(WIDTH) / crate::mac::view::scale(webview);
    snapshot(webview, Some(width), Picture::Jpeg, move |jpeg| {
        let url = url.clone();
        let _ = events.send_event(UserEvent::Thumb(Event::Taken { tab, url, jpeg }));
    });
}

/// Уменьшение картинки кодеками самой Windows (WIC).
#[cfg(windows)]
mod scale {
    use windows::Win32::{
        Foundation::HGLOBAL,
        Graphics::Imaging::{
            CLSID_WICImagingFactory, GUID_ContainerFormatJpeg, GUID_WICPixelFormat24bppBGR,
            IWICImagingFactory, WICBitmapDitherTypeNone, WICBitmapEncoderNoCache,
            WICBitmapInterpolationModeFant, WICBitmapPaletteTypeCustom,
            WICDecodeMetadataCacheOnDemand,
        },
        System::Com::{
            CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx,
            CoUninitialize, StructuredStorage::CreateStreamOnHGlobal,
        },
    };

    use crate::tabs::snapshot::read_all;

    pub fn to_jpeg(image: &[u8], width: u32) -> windows::core::Result<Vec<u8>> {
        // SAFETY: свой фоновый поток; парный CoUninitialize — ниже, когда все объекты уже
        // отпущены.
        unsafe { CoInitializeEx(None, COINIT_MULTITHREADED) }.ok()?;
        let out = convert(image, width);
        // SAFETY: пара к успешному CoInitializeEx.
        unsafe { CoUninitialize() };
        out
    }

    fn convert(image: &[u8], width: u32) -> windows::core::Result<Vec<u8>> {
        // SAFETY: COM в этом потоке включён, все объекты живут внутри функции, `image`
        // не меняется и переживает поток, который его читает.
        unsafe {
            let wic: IWICImagingFactory =
                CoCreateInstance(&CLSID_WICImagingFactory, None, CLSCTX_INPROC_SERVER)?;
            let input = wic.CreateStream()?;
            input.InitializeFromMemory(image)?;
            let frame = wic
                .CreateDecoderFromStream(&input, std::ptr::null(), WICDecodeMetadataCacheOnDemand)?
                .GetFrame(0)?;
            let (mut w, mut h) = (0, 0);
            frame.GetSize(&mut w, &mut h)?;
            let tw = width.min(w).max(1);
            let th = (u64::from(h) * u64::from(tw) / u64::from(w.max(1))).max(1) as u32;

            let small = wic.CreateBitmapScaler()?;
            small.Initialize(&frame, tw, th, WICBitmapInterpolationModeFant)?;
            let pixels = wic.CreateFormatConverter()?;
            pixels.Initialize(
                &small,
                &GUID_WICPixelFormat24bppBGR,
                WICBitmapDitherTypeNone,
                None,
                0.0,
                WICBitmapPaletteTypeCustom,
            )?;

            let output = CreateStreamOnHGlobal(HGLOBAL::default(), true)?;
            let encoder = wic.CreateEncoder(&GUID_ContainerFormatJpeg, std::ptr::null())?;
            encoder.Initialize(&output, WICBitmapEncoderNoCache)?;
            let mut target = None;
            encoder.CreateNewFrame(&mut target, std::ptr::null_mut())?;
            let target = target.ok_or_else(windows::core::Error::empty)?;
            target.Initialize(None)?;
            target.SetSize(tw, th)?;
            let mut format = GUID_WICPixelFormat24bppBGR;
            target.SetPixelFormat(&mut format)?;
            target.WriteSource(&pixels, std::ptr::null())?;
            target.Commit()?;
            encoder.Commit()?;
            read_all(&output).ok_or_else(windows::core::Error::empty)
        }
    }

    #[cfg(test)]
    mod tests {
        /// Картинка 2×2 проходит весь путь: декодер, уменьшение, JPEG.
        #[test]
        fn shrinks_to_jpeg() {
            let bmp: Vec<u8> = {
                let mut b = b"BM".to_vec();
                b.extend(70u32.to_le_bytes());
                b.extend([0; 4]);
                b.extend(54u32.to_le_bytes());
                b.extend(40u32.to_le_bytes());
                b.extend(2i32.to_le_bytes());
                b.extend(2i32.to_le_bytes());
                b.extend(1u16.to_le_bytes());
                b.extend(24u16.to_le_bytes());
                b.extend([0; 24]);
                b.extend([200; 16]);
                b
            };
            let jpeg = super::to_jpeg(&bmp, 1).unwrap_or_default();
            assert!(jpeg.starts_with(&[0xFF, 0xD8, 0xFF]), "{jpeg:?}");
            assert!(super::to_jpeg(b"not an image", 1).is_err());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn serves_only_the_current_picture() {
        let (tab, url) = (900_001, "https://example.com/a");
        assert!(wants(tab, url));
        put(tab, url.into(), vec![1]);
        let src = view(tab, url).map(|v| v.src).unwrap_or_default();
        assert_eq!(serve(&format!("/{src}")), Some(("image/jpeg", vec![1])));
        put(tab, url.into(), vec![2]);
        // Прежняя версия больше не отдаётся, новая — по новому адресу.
        assert!(serve(&format!("/{src}")).is_none());
        let src = view(tab, url).map(|v| v.src).unwrap_or_default();
        assert_eq!(serve(&format!("/{src}")), Some(("image/jpeg", vec![2])));
        assert!(serve(&format!("/{src}/../x")).is_none());
        assert!(serve("/thumb/900001.jpg").is_none());
        // Только что снятую не переснимаем, а другую страницу во вкладке — да.
        assert!(!wants(tab, url) && !is_stale(tab, url));
        assert!(wants(tab, "https://example.com/b"));
        forget(tab);
        assert!(view(tab, url).is_none() && serve(&format!("/{src}")).is_none());
    }

    #[test]
    fn picture_of_another_site_is_not_shown() {
        let tab = 900_002;
        put(tab, "https://example.com/a".into(), vec![1]);
        assert!(view(tab, "https://example.com/other").is_some());
        assert!(view(tab, "https://example.org/a").is_none());
        assert!(view(tab, "bastion://newtab").is_none());
        forget(tab);
    }
}
