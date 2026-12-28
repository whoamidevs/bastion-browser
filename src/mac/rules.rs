//! Правила блокировки WebKit (`WKContentRuleList`): компиляция в папку профиля, чтение
//! готового и установка на webview.

use std::{cell::Cell, path::Path};

use block2::RcBlock;
use objc2::{MainThreadMarker, rc::Retained};
use objc2_foundation::{NSError, NSString, NSURL};
use objc2_web_kit::{WKContentRuleList, WKContentRuleListStore, WKWebView};

type Store = Retained<WKContentRuleListStore>;

fn store(dir: &Path, mtm: MainThreadMarker) -> Option<Store> {
    crate::storage::private_dir(dir).ok()?;
    let url = NSURL::fileURLWithPath(&NSString::from_str(&dir.to_string_lossy()));
    // SAFETY: вызов в главном потоке, адрес — папка на диске.
    unsafe { WKContentRuleListStore::storeWithURL(Some(&url), mtm) }
}

/// Скомпилировать правила (JSON) под именем `id`: прежние с этим именем заменяются.
/// Ответ приходит позже, в главном потоке.
pub fn compile(
    dir: &Path,
    id: &str,
    json: &str,
    done: impl FnOnce(Result<Retained<WKContentRuleList>, String>) + 'static,
) {
    let Some(store) = MainThreadMarker::new().and_then(|mtm| store(dir, mtm)) else {
        done(Err("нет папки для правил WebKit".into()));
        return;
    };
    let done = Cell::new(Some(done));
    let handler = RcBlock::new(move |list: *mut WKContentRuleList, error: *mut NSError| {
        let Some(done) = done.take() else { return };
        // SAFETY: WebKit передаёт живые объекты или nil; свою ссылку берём сами.
        let (list, error) = unsafe { (Retained::retain(list), error.as_ref()) };
        done(list.ok_or_else(|| {
            error.map_or_else(
                || "WebKit не принял правила".to_owned(),
                |e| e.localizedDescription().to_string(),
            )
        }));
    });
    // SAFETY: строки живые, обработчик WebKit держит сам, вызов в главном потоке.
    unsafe {
        store.compileContentRuleListForIdentifier_encodedContentRuleList_completionHandler(
            Some(&NSString::from_str(id)),
            Some(&NSString::from_str(json)),
            Some(&handler),
        );
    }
}

/// Прочитать уже скомпилированное; `None` — его нет или оно от другой версии WebKit.
pub fn find(
    dir: &Path,
    id: &str,
    done: impl FnOnce(Option<Retained<WKContentRuleList>>) + 'static,
) {
    let Some(store) = MainThreadMarker::new().and_then(|mtm| store(dir, mtm)) else {
        done(None);
        return;
    };
    let done = Cell::new(Some(done));
    let handler = RcBlock::new(move |list: *mut WKContentRuleList, _error: *mut NSError| {
        if let Some(done) = done.take() {
            // SAFETY: WebKit передаёт живой объект или nil; свою ссылку берём сами.
            done(unsafe { Retained::retain(list) });
        }
    });
    // SAFETY: как в `compile`.
    unsafe {
        store.lookUpContentRuleListForIdentifier_completionHandler(
            Some(&NSString::from_str(id)),
            Some(&handler),
        );
    }
}

/// Поставить правила на webview: действуют со следующего запроса.
pub fn add(view: &WKWebView, list: &WKContentRuleList) {
    // SAFETY: объекты живые, вызов в главном потоке; повтор заменяет прежние.
    unsafe {
        view.configuration()
            .userContentController()
            .addContentRuleList(list)
    };
}

/// Снять правила: WebKit узнаёт их по имени, так что уйдут и прежние с тем же именем.
pub fn remove(view: &WKWebView, list: &WKContentRuleList) {
    // SAFETY: объекты живые, вызов в главном потоке.
    unsafe {
        view.configuration()
            .userContentController()
            .removeContentRuleList(list);
    }
}
