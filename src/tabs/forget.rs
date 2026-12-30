//! Забыть сайты: cookie, вход и всё, что они сохранили в браузере (localStorage, базы,
//! кэш). Один сайт — по его основному имени (`example.co.uk`), со всеми поддоменами.
//!
//! WebKit (Linux, Mac) сам знает, у каких сайтов что лежит. WebView2 такого списка не даёт:
//! там cookie находим чтением, а хранилища стираем по именам, где человек был.

use std::collections::BTreeSet;

use wry::WebView;

/// Что забыть.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Which {
    /// Эти сайты.
    Only(BTreeSet<String>),
    /// Все, кроме этих.
    Except(BTreeSet<String>),
}

impl Which {
    /// Стирать ли данные имени `host` (`m.example.com`, `.example.com`).
    pub fn takes(&self, host: &str) -> bool {
        let host = host.trim_start_matches('.').to_ascii_lowercase();
        let host = host.split(':').next().unwrap_or_default();
        // Имя без точки — не сайт из интернета: свои страницы Bastion, localhost.
        if !host.contains('.') || host == "bastion.localhost" {
            return false;
        }
        let site = crate::adblock::domain::site(host);
        match self {
            Self::Only(sites) => sites.contains(site),
            Self::Except(sites) => !sites.contains(site),
        }
    }
}

/// Стирает данные сайтов в профиле этого webview. `hosts` — где человек был: имена, чьи
/// хранилища надо стереть и без cookie. `done` — когда движок принял всё.
#[cfg(windows)]
pub fn forget(
    webview: &WebView,
    which: Which,
    hosts: BTreeSet<String>,
    done: impl FnOnce() + 'static,
) -> anyhow::Result<()> {
    use wry::WebViewExtWindows;

    use super::cookies;

    let core = webview.webview();
    let manager = cookies::manager(webview)?;
    cookies::read(webview, move |found| {
        let mut hosts: BTreeSet<String> = hosts.into_iter().filter(|h| which.takes(h)).collect();
        match found {
            Ok(mut found) => {
                found.retain(|c| which.takes(&c.domain));
                hosts.extend(
                    found
                        .iter()
                        .map(|c| c.domain.trim_start_matches('.').to_owned()),
                );
                cookies::remove_from(&manager, &found);
            }
            Err(err) => eprintln!("забыть сайты: cookie не прочитаны: {err:#}"),
        }
        // Вход часто лежит у самого сайта и у `www`.
        let extra: Vec<String> = hosts.iter().map(|h| format!("www.{h}")).collect();
        hosts.extend(extra);
        for host in &hosts {
            for scheme in ["https", "http"] {
                clear_origin(&core, &format!("{scheme}://{host}"));
            }
        }
        done();
    })
}

/// Хранилища одного адреса — через DevTools-протокол: стереть данные одного сайта
/// у WebView2 больше нечем.
#[cfg(windows)]
fn clear_origin(core: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2, origin: &str) {
    use webview2_com::CallDevToolsProtocolMethodCompletedHandler;
    use windows_core::HSTRING;

    let params = serde_json::json!({ "origin": origin, "storageTypes": "all" }).to_string();
    let handler = CallDevToolsProtocolMethodCompletedHandler::create(Box::new(|_, _| Ok(())));
    // SAFETY: ядро webview живое, строки живут до конца вызова.
    let sent = unsafe {
        core.CallDevToolsProtocolMethod(
            &HSTRING::from("Storage.clearDataForOrigin"),
            &HSTRING::from(params),
            &handler,
        )
    };
    if let Err(err) = sent {
        eprintln!("забыть сайты: хранилище не стёрто: {}", err.code());
    }
}

#[cfg(target_os = "linux")]
pub fn forget(
    webview: &WebView,
    which: Which,
    _hosts: BTreeSet<String>,
    done: impl FnOnce() + 'static,
) -> anyhow::Result<()> {
    use anyhow::Context;
    use gtk::{
        gio::ffi::{GAsyncResult, GCancellable},
        glib::{
            ffi::{GError, GList, gpointer},
            gobject_ffi::GObject,
            translate::{FromGlibPtrContainer, ToGlibPtr},
        },
    };
    use webkit2gtk::{WebViewExt, WebsiteData, WebsiteDataManager, ffi};
    use wry::WebViewExtUnix;

    struct Job {
        which: Which,
        done: Box<dyn FnOnce()>,
    }

    /// Список готов: лишнее — вон, остальное стираем.
    unsafe extern "C" fn listed(source: *mut GObject, result: *mut GAsyncResult, data: gpointer) {
        // SAFETY: `data` — `Box<Job>`, отданный `fetch` ниже; ответ приходит один раз.
        let job = unsafe { Box::from_raw(data.cast::<Job>()) };
        let manager = source.cast::<ffi::WebKitWebsiteDataManager>();
        let mut error: *mut GError = std::ptr::null_mut();
        // SAFETY: разбираем ответ того же вызова; список и его записи — наши.
        let all: Vec<WebsiteData> = unsafe {
            let list: *mut GList =
                ffi::webkit_website_data_manager_fetch_finish(manager, result, &mut error);
            if !error.is_null() {
                eprintln!("забыть сайты: WebKit не дал список данных");
                gtk::glib::ffi::g_error_free(error);
            }
            FromGlibPtrContainer::from_glib_full(list)
        };
        let ours: Vec<WebsiteData> = all
            .into_iter()
            .filter(|d| d.name().is_some_and(|name| job.which.takes(&name)))
            .collect();
        if ours.is_empty() {
            (job.done)();
            return;
        }
        let list = ours.as_slice();
        // SAFETY: менеджер живой, записи живут до конца вызова: WebKit копирует имена сразу.
        unsafe {
            let stash: gtk::glib::translate::Stash<'_, *mut GList, [WebsiteData]> =
                list.to_glib_none();
            ffi::webkit_website_data_manager_remove(
                manager,
                ffi::WEBKIT_WEBSITE_DATA_ALL,
                stash.0,
                std::ptr::null_mut::<GCancellable>(),
                Some(removed),
                Box::into_raw(job).cast(),
            );
        }
    }

    unsafe extern "C" fn removed(source: *mut GObject, result: *mut GAsyncResult, data: gpointer) {
        // SAFETY: `data` — тот же `Box<Job>`, ответ один.
        let job = unsafe { Box::from_raw(data.cast::<Job>()) };
        // SAFETY: ответ того же вызова; ошибка не нужна.
        unsafe {
            ffi::webkit_website_data_manager_remove_finish(
                source.cast(),
                result,
                std::ptr::null_mut(),
            );
        }
        (job.done)();
    }

    let manager: WebsiteDataManager = webview
        .webview()
        .website_data_manager()
        .context("у WebKitGTK нет хранилища сайтов")?;
    let job = Box::new(Job {
        which,
        done: Box::new(done),
    });
    // SAFETY: менеджер живой, `Job` вернётся в `listed`.
    unsafe {
        ffi::webkit_website_data_manager_fetch(
            manager.to_glib_none().0,
            ffi::WEBKIT_WEBSITE_DATA_ALL,
            std::ptr::null_mut(),
            Some(listed),
            Box::into_raw(job).cast(),
        );
    }
    Ok(())
}

#[cfg(target_os = "macos")]
pub fn forget(
    webview: &WebView,
    which: Which,
    _hosts: BTreeSet<String>,
    done: impl FnOnce() + 'static,
) -> anyhow::Result<()> {
    use block2::RcBlock;
    use objc2_foundation::NSArray;
    use objc2_web_kit::{WKWebsiteDataRecord, WKWebsiteDataStore};

    let store = crate::mac::data_store(&crate::mac::raw(webview));
    let mtm = crate::mac::main_thread()
        .ok_or_else(|| anyhow::anyhow!("данные сайтов стирают только в главном потоке"))?;
    // SAFETY: чтение списка видов данных в главном потоке.
    let types = unsafe { WKWebsiteDataStore::allWebsiteDataTypes(mtm) };
    let done = std::cell::Cell::new(Some(done));
    let finished = RcBlock::new(move || {
        if let Some(done) = done.take() {
            done();
        }
    });
    let (at, kinds) = (store.clone(), types.clone());
    let listed = RcBlock::new(
        move |list: std::ptr::NonNull<NSArray<WKWebsiteDataRecord>>| {
            // SAFETY: WebKit передаёт живой список на время вызова.
            let list = unsafe { list.as_ref() };
            let ours: Vec<_> = list
                .iter()
                .filter(|r| which.takes(&unsafe { r.displayName() }.to_string()))
                .collect();
            // Без имён: только сколько.
            eprintln!(
                "забыть сайты: записей {}, стираем {}",
                list.len(),
                ours.len()
            );
            // SAFETY: хранилище и записи живые, вызов в главном потоке.
            unsafe {
                at.removeDataOfTypes_forDataRecords_completionHandler(
                    &kinds,
                    &NSArray::from_retained_slice(&ours),
                    &finished,
                );
            }
        },
    );
    // SAFETY: хранилище живое, вызов в главном потоке; обработчик WebKit держит сам.
    unsafe { store.fetchDataRecordsOfTypes_completionHandler(&types, &listed) };
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn set(sites: &[&str]) -> BTreeSet<String> {
        sites.iter().map(|s| (*s).to_owned()).collect()
    }

    #[test]
    fn takes_whole_sites() {
        let only = Which::Only(set(&["example.com", "site.co.uk"]));
        for host in [
            "example.com",
            ".example.com",
            "Mail.Example.com",
            "a.site.co.uk",
        ] {
            assert!(only.takes(host), "{host}");
        }
        for host in ["notexample.com", "example.org", "co.uk", "", "localhost"] {
            assert!(!only.takes(host), "{host}");
        }
    }

    #[test]
    fn keeps_exceptions_and_own_pages() {
        let all = Which::Except(set(&["bank.example"]));
        assert!(all.takes("news.example") && all.takes("ads.tracker.net"));
        for host in [
            "bank.example",
            "my.bank.example",
            "localhost",
            "bastion.localhost",
        ] {
            assert!(!all.takes(host), "{host}");
        }
    }
}
