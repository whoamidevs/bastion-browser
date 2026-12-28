//! Загрузки WebKit: место файла, ход загрузки, отмена.
//!
//! wry сообщает только о начале и конце. Здесь — свой делегат `WKDownload`: имя
//! файла выбирает [`crate::downloads::place`] (опасный тип — под временным именем), а
//! сколько скачано, знает `NSProgress` загрузки — его опрашивает [`poll`].

use std::{cell::RefCell, collections::HashMap, path::PathBuf};

use block2::{Block, RcBlock};
use objc2::{
    DefinedClass, MainThreadOnly, Message, define_class, msg_send,
    rc::Retained,
    runtime::{NSObject, NSObjectProtocol, ProtocolObject},
};
use objc2_foundation::{
    NSData, NSError, NSProgress, NSProgressReporting, NSString, NSURL, NSURLResponse,
};
use objc2_web_kit::{WKDownload, WKDownloadDelegate};
use tao::event_loop::EventLoopProxy;
use wry::WebView;

use crate::{
    downloads::{self, DownloadEvent, DownloadId, Outcome},
    events::UserEvent,
    tabs::TabId,
};

/// Как часто узнавать, сколько скачано.
const POLL: std::time::Duration = std::time::Duration::from_millis(400);

struct Running {
    download: Retained<WKDownload>,
    progress: Retained<NSProgress>,
    path: PathBuf,
    events: EventLoopProxy<UserEvent>,
    /// Последнее, о чём сказали: без нового — не говорим.
    told: u64,
}

thread_local! {
    static RUNNING: RefCell<HashMap<DownloadId, Running>> = RefCell::default();
    /// Делегаты загрузок, которые ещё не выбрали место: WebKit держит их слабо.
    static DELEGATES: RefCell<Vec<Retained<Delegate>>> = const { RefCell::new(Vec::new()) };
}

pub struct State {
    id: DownloadId,
    tab: Option<TabId>,
    events: EventLoopProxy<UserEvent>,
}

define_class!(
    // SAFETY: NSObject ничего не требует от наследников; `Drop` не реализован.
    #[unsafe(super(NSObject))]
    #[thread_kind = MainThreadOnly]
    #[name = "BastionDownload"]
    #[ivars = State]
    pub struct Delegate;

    // SAFETY: у протокола нет требований к реализации.
    unsafe impl NSObjectProtocol for Delegate {}

    // SAFETY: подписи методов — из заголовков WebKit.
    unsafe impl WKDownloadDelegate for Delegate {
        #[unsafe(method(download:decideDestinationUsingResponse:suggestedFilename:completionHandler:))]
        fn choose(
            &self,
            download: &WKDownload,
            response: &NSURLResponse,
            name: &NSString,
            done: &Block<dyn Fn(*mut NSURL)>,
        ) {
            let Some(path) = self.begin(download, response, &name.to_string()) else {
                self.drop_self();
                done.call((std::ptr::null_mut(),));
                return;
            };
            let url = NSURL::fileURLWithPath(&NSString::from_str(&path.to_string_lossy()));
            done.call((Retained::as_ptr(&url).cast_mut(),));
        }

        #[unsafe(method(downloadDidFinish:))]
        fn finished(&self, _download: &WKDownload) {
            let State { id, .. } = *self.ivars();
            let Some(running) = RUNNING.with_borrow_mut(|all| all.remove(&id)) else {
                return;
            };
            let received = std::fs::metadata(&running.path).map_or(0, |m| m.len());
            quarantine(&running.path);
            // Файл опасного типа скачан под временным именем: оставить его или
            // удалить, решает человек в списке загрузок.
            let event = if downloads::confirmed(&running.path).is_some() {
                DownloadEvent::Disguised {
                    id,
                    path: running.path,
                    received,
                    program: false,
                }
            } else {
                DownloadEvent::Finished {
                    id,
                    outcome: Outcome::Done,
                    path: Some(running.path),
                    received: Some(received),
                }
            };
            self.send(event);
            self.drop_self();
        }

        #[unsafe(method(download:didFailWithError:resumeData:))]
        fn failed(&self, _download: &WKDownload, error: &NSError, _resume: Option<&NSData>) {
            let State { id, .. } = *self.ivars();
            // Нет в списке — отменили сами: об этом уже сказано.
            if let Some(running) = RUNNING.with_borrow_mut(|all| all.remove(&id)) {
                let _ = std::fs::remove_file(&running.path);
                self.send(DownloadEvent::Finished {
                    id,
                    outcome: Outcome::Failed(format!(
                        "Не удалось скачать: {}",
                        error.localizedDescription()
                    )),
                    path: None,
                    received: None,
                });
            }
            self.drop_self();
        }
    }
);

impl Delegate {
    fn send(&self, event: DownloadEvent) {
        let _ = self.ivars().events.send_event(UserEvent::Download(event));
    }

    fn begin(
        &self,
        download: &WKDownload,
        response: &NSURLResponse,
        name: &str,
    ) -> Option<PathBuf> {
        let State { id, tab, .. } = *self.ivars();
        // Без папки «Загрузки» файлу некуда лечь.
        let Some(dir) = downloads::folder() else {
            eprintln!("загрузка отменена: не найдена папка «Загрузки»");
            return None;
        };
        if let Err(err) = std::fs::create_dir_all(&dir) {
            eprintln!("загрузка отменена: {}: {err}", dir.display());
            return None;
        }
        let path = downloads::place(&dir, std::path::Path::new(name));
        // SAFETY: чтение свойств живой загрузки в главном потоке.
        let url = unsafe { download.originalRequest() }
            .and_then(|r| r.URL())
            .and_then(|u| u.absoluteString())
            .map(|u| u.to_string())
            .unwrap_or_default();
        let total = u64::try_from(response.expectedContentLength())
            .ok()
            .filter(|&n| n > 0);
        RUNNING.with_borrow_mut(|all| {
            all.insert(
                id,
                Running {
                    download: download.retain(),
                    progress: download.progress(),
                    path: path.clone(),
                    events: self.ivars().events.clone(),
                    told: 0,
                },
            )
        });
        self.send(DownloadEvent::Started {
            id,
            url,
            path: path.clone(),
            total,
            tab,
            // Инкогнито ли это, знает вкладка (`App::on_download`).
            private: false,
        });
        poll_soon(self.ivars().events.clone());
        Some(path)
    }

    /// Загрузка кончилась: делегат больше не нужен.
    fn drop_self(&self) {
        let id = self.ivars().id;
        DELEGATES.with_borrow_mut(|all| all.retain(|d| d.ivars().id != id));
    }
}

/// Помечает файл как скачанный из интернета: программу и скрипт с такой пометкой
/// macOS проверяет перед запуском (Gatekeeper), как после загрузки в Safari.
fn quarantine(path: &std::path::Path) {
    use std::os::unix::ffi::OsStrExt;
    let Ok(file) = std::ffi::CString::new(path.as_os_str().as_bytes()) else {
        return;
    };
    let value = format!("0083;{:x};Bastion;", crate::storage::now_secs());
    // SAFETY: строки с нулём на конце и значение живут до конца вызова.
    let failed = unsafe {
        libc::setxattr(
            file.as_ptr(),
            c"com.apple.quarantine".as_ptr(),
            value.as_ptr().cast(),
            value.len(),
            0,
            0,
        )
    } != 0;
    if failed {
        eprintln!("загрузка: файл не помечен как скачанный из интернета");
    }
}

/// Загрузки этого webview — в список Bastion.
pub fn install(webview: &WebView, tab: Option<TabId>, events: EventLoopProxy<UserEvent>) {
    super::hooks(webview).on_download(move |download| {
        let delegate = Delegate::alloc(download.mtm()).set_ivars(State {
            id: downloads::next_id(),
            tab,
            events: events.clone(),
        });
        // SAFETY: `init` у NSObject без аргументов; делегата держит список до конца
        // загрузки.
        unsafe {
            let delegate: Retained<Delegate> = msg_send![super(delegate), init];
            download.setDelegate(Some(ProtocolObject::from_ref(&*delegate)));
            DELEGATES.with_borrow_mut(|all| all.push(delegate));
        }
    });
}

fn poll_soon(events: EventLoopProxy<UserEvent>) {
    std::thread::spawn(move || {
        std::thread::sleep(POLL);
        let _ = events.send_event(UserEvent::DownloadsPoll);
    });
}

/// Сколько скачано у идущих загрузок. Есть идущие — спросит снова сама.
pub fn poll() -> Vec<DownloadEvent> {
    let (news, more) = RUNNING.with_borrow_mut(|all| {
        let news = all
            .iter_mut()
            .filter_map(|(&id, running)| {
                let count = |n: i64| u64::try_from(n).ok().filter(|&n| n > 0);
                let received = count(running.progress.completedUnitCount())?;
                if received == running.told {
                    return None;
                }
                running.told = received;
                Some(DownloadEvent::Progress {
                    id,
                    received,
                    total: count(running.progress.totalUnitCount()),
                })
            })
            .collect();
        (news, all.values().next().map(|d| d.events.clone()))
    });
    if let Some(events) = more {
        poll_soon(events);
    }
    news
}

/// Отменить загрузку. `true` — она шла и отменена.
pub fn cancel(id: DownloadId) -> bool {
    let Some(running) = RUNNING.with_borrow_mut(|all| all.remove(&id)) else {
        return false;
    };
    let path = running.path;
    let stopped = RcBlock::new(move |_resume: *mut NSData| {
        let _ = std::fs::remove_file(&path);
    });
    // SAFETY: загрузка живая, блок WebKit удерживает сам.
    unsafe { running.download.cancel(Some(&stopped)) };
    let _ = running
        .events
        .send_event(UserEvent::Download(DownloadEvent::Finished {
            id,
            outcome: Outcome::Cancelled,
            path: None,
            received: None,
        }));
    true
}
