//! Метки слежки в адресах: `utm_*`, `fbclid`, `gclid` и подобные.
//!
//! Убираем их из адресов, которые открываются во вкладках: ввод в адресной
//! строке, ссылки из других программ, новые вкладки от сайтов и переходы
//! по ссылкам. Только из запроса верхнего уровня: фрагмент `#…` и адреса
//! внутри значений не трогаем, порядок и кодировку остальных параметров
//! сохраняем. Если меток нет, адрес не переписываем вовсе.
//!
//! Адрес-посредник (`l.facebook.com/l.php?u=…`, `vk.com/away.php?to=…`) только запоминает,
//! куда человек ушёл, и отправляет дальше. Открываем сразу то, куда он ведёт.
//!
//! Переход по ссылке внутри вкладки переписываем, только когда это безопасно:
//! переход начал человек (клик), это новый документ (не «Назад» и не F5),
//! не перенаправление сервера и не отправка формы. Иначе адрес остаётся как есть.
//! Чистый адрес второй раз не чистится, а повтор того же адреса за пару секунд
//! пропускаем — циклов нет.
//!
//! Как переписываем: `NavigationStarting` запрос не держит — WebView2 шлёт его
//! на сервер параллельно с событием, так что отмена и повторная загрузка
//! всё равно отдали бы метки серверу. Поэтому в `NavigationStarting` только
//! запоминаем решение, а сам запрос документа перехватываем в
//! `WebResourceRequested` и отвечаем перенаправлением 307 на чистый адрес:
//! на сервер уходит только он, в истории — только он. Если перехват
//! не встал (старый WebView2), отменяем переход и грузим чистый адрес.
//!
//! WebKitGTK: wry отдаёт в обработчик навигации только адрес, без метода,
//! жеста и признака перенаправления, поэтому там переходы по ссылкам
//! не переписываем — только ввод, ссылки извне и новые вкладки.

use std::sync::atomic::{AtomicBool, Ordering};

use url::Url;

/// Метки рекламных систем и рассылок (имя без учёта регистра).
/// Плюс всё, что начинается с [`PREFIXES`].
const PARAMS: &[&str] = &[
    "fbclid",             // Facebook
    "mibextid",           // Facebook
    "gclid",              // Google Ads
    "gclsrc",             // Google Ads
    "dclid",              // Google Display & Video 360
    "gbraid",             // Google Ads, iOS
    "wbraid",             // Google Ads, iOS
    "gad_source",         // Google Ads
    "gad_campaignid",     // Google Ads
    "srsltid",            // Google Покупки
    "_ga",                // Google Analytics: посетитель переходит на соседний сайт
    "_gl",                // Google Analytics, то же
    "yclid",              // Яндекс Директ
    "yadclid",            // Яндекс Директ
    "yadordid",           // Яндекс Директ
    "ysclid",             // Яндекс
    "ymclid",             // Яндекс Маркет
    "erid",               // номер рекламного объявления (Россия)
    "rb_clickid",         // VK Реклама
    "msclkid",            // Microsoft Ads
    "igshid",             // Instagram
    "igsh",               // Instagram
    "ttclid",             // TikTok
    "twclid",             // X (Twitter)
    "li_fat_id",          // LinkedIn
    "rdt_cid",            // Reddit
    "epik",               // Pinterest
    "sccid",              // Snapchat
    "tblci",              // Taboola
    "dicbo",              // Outbrain
    "irclickid",          // Impact
    "mc_cid",             // Mailchimp
    "mc_eid",             // Mailchimp
    "_hsenc",             // HubSpot
    "_hsmi",              // HubSpot
    "__hstc",             // HubSpot
    "__hssc",             // HubSpot
    "__hsfp",             // HubSpot
    "hsctatracking",      // HubSpot
    "mkt_tok",            // Marketo
    "_kx",                // Klaviyo
    "__s",                // Drip
    "ck_subscriber_id",   // Kit
    "ml_subscriber",      // MailerLite
    "ml_subscriber_hash", // MailerLite
    "elqtrack",           // Oracle Eloqua
    "elqtrackid",         // Oracle Eloqua
    "ef_id",              // Adobe Advertising
    "s_kwcid",            // Adobe Advertising
    "wickedid",           // Wicked Reports
    "oly_enc_id",         // Omeda
    "oly_anon_id",        // Omeda
    "vero_id",            // Vero
    "guce_referrer",      // Yahoo
    "guce_referrer_sig",  // Yahoo
    "_openstat",          // Openstat
];

/// Начала имён: Google Analytics и почти все остальные, Matomo, HubSpot Ads.
const PREFIXES: &[&str] = &["utm_", "mtm_", "hsa_"];

/// Метки, которые значат это только на своём сайте: кто поделился ссылкой, из какого
/// блока страницы пришли. `amazon.*` — любая страна.
const SITE_PARAMS: &[(&[&str], &[&str])] = &[
    (&["youtube.com", "youtu.be"], &["si", "pp"]),
    (
        &["spotify.com", "music.apple.com"],
        &["si", "itsct", "itscg"],
    ),
    (&["x.com", "twitter.com"], &["ref_src", "ref_url", "s", "t"]),
    (
        &["tiktok.com"],
        &[
            "_r",
            "_t",
            "is_from_webapp",
            "sender_device",
            "share_app_id",
            "share_link_id",
            "sec_user_id",
            "u_code",
        ],
    ),
    (
        &["facebook.com"],
        &[
            "__tn__",
            "__cft__[0]",
            "rdid",
            "share_url",
            "hc_ref",
            "fref",
        ],
    ),
    (&["instagram.com"], &["ig_rid", "ig_mid"]),
    (&["reddit.com"], &["share_id", "rdt"]),
    (
        &["linkedin.com"],
        &[
            "trk",
            "trkinfo",
            "trackingid",
            "refid",
            "lipi",
            "midtoken",
            "midsig",
        ],
    ),
    (
        &["amazon.*"],
        &[
            "ref_",
            "pd_rd_r",
            "pd_rd_w",
            "pd_rd_wg",
            "pd_rd_i",
            "pf_rd_i",
            "pf_rd_m",
            "pf_rd_p",
            "pf_rd_r",
            "pf_rd_s",
            "pf_rd_t",
            "content-id",
            "sprefix",
            "crid",
            "dib",
            "dib_tag",
        ],
    ),
    (&["ebay.*"], &["_trkparms", "_trksid"]),
    (
        &[
            "aliexpress.*",
            "alibaba.com",
            "1688.com",
            "taobao.com",
            "tmall.com",
            "lazada.*",
        ],
        &["spm", "scm", "pvid", "algo_pvid", "algo_exp_id"],
    ),
    (
        &["bilibili.com"],
        &["spm_id_from", "from_spmid", "vd_source", "share_source"],
    ),
];

/// Адреса-посредники: сайт (с поддоменом — только он), начало пути и в каком параметре
/// настоящий адрес.
const GATES: &[(&str, &str, &[&str])] = &[
    ("facebook.com", "/l.php", &["u"]),
    ("l.instagram.com", "/", &["u"]),
    ("l.threads.com", "/", &["u"]),
    ("vk.com", "/away.php", &["to"]),
    ("vk.ru", "/away.php", &["to"]),
    ("google.*", "/url", &["url", "q"]),
    ("youtube.com", "/redirect", &["q"]),
    ("out.reddit.com", "/", &["url"]),
    ("steamcommunity.com", "/linkfilter", &["u", "url"]),
    ("duckduckgo.com", "/l/", &["uddg"]),
    ("bing.com", "/ck/a", &["u"]),
    ("linkedin.com", "/redir/redirect", &["url"]),
    ("linkedin.com", "/safety/go", &["url"]),
    ("t.umblr.com", "/redirect", &["z"]),
    ("link.zhihu.com", "/", &["target"]),
    ("douban.com", "/link2", &["url"]),
    ("slack-redir.net", "/link", &["url"]),
    ("4pda.to", "/pages/go", &["u"]),
];

/// Посредники бывают вложены друг в друга; больше стольких подряд не разворачиваем.
const MAX_GATES: usize = 4;

/// Включено ли (настройка `strip_tracking`). Обработчик навигации живёт
/// в webview и про настройки не знает, поэтому флаг общий.
static ENABLED: AtomicBool = AtomicBool::new(true);

pub fn set_enabled(on: bool) {
    ENABLED.store(on, Ordering::Relaxed);
}

#[cfg_attr(target_os = "linux", allow(dead_code))]
pub fn enabled() -> bool {
    ENABLED.load(Ordering::Relaxed)
}

/// Адрес без посредников и меток слежки. `None` — убирать нечего (или это не http/https).
pub fn clean(url: &str) -> Option<String> {
    let mut parsed = Url::parse(url).ok().filter(is_web)?;
    let mut changed = false;
    for _ in 0..MAX_GATES {
        let Some(target) = behind(&parsed) else {
            break;
        };
        parsed = target;
        changed = true;
    }
    changed |= strip(&mut parsed);
    changed.then(|| parsed.into())
}

fn is_web(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https") && url.host_str().is_some()
}

/// `host` — это `pattern` или его поддомен; `amazon.*` — сайт с таким именем в любой зоне.
fn on_site(host: &str, pattern: &str) -> bool {
    match pattern.strip_suffix(".*") {
        Some(name) => crate::adblock::domain::site(host)
            .split('.')
            .next()
            .is_some_and(|own| own == name),
        None => host
            .strip_suffix(pattern)
            .is_some_and(|rest| rest.is_empty() || rest.ends_with('.')),
    }
}

/// Куда ведёт адрес-посредник; `None` — это не он.
fn behind(url: &Url) -> Option<Url> {
    let host = url.host_str()?;
    let (_, _, params) = GATES
        .iter()
        .find(|(site, path, _)| url.path().starts_with(path) && on_site(host, site))?;
    params.iter().find_map(|name| {
        let (_, value) = url.query_pairs().find(|(key, _)| key == name)?;
        let target = Url::parse(&value).ok().or_else(|| from_bing(&value));
        target.filter(is_web)
    })
}

/// Bing прячет адрес в base64 после `a1`.
fn from_bing(value: &str) -> Option<Url> {
    use base64::Engine as _;
    let raw = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(value.strip_prefix("a1")?.trim_end_matches('='))
        .ok()?;
    Url::parse(std::str::from_utf8(&raw).ok()?).ok()
}

/// Убирает метки из запроса; `false` — их не было.
fn strip(url: &mut Url) -> bool {
    let Some(query) = url.query() else {
        return false;
    };
    let host = url.host_str().unwrap_or_default();
    let own: Vec<&str> = SITE_PARAMS
        .iter()
        .filter(|(sites, _)| sites.iter().any(|site| on_site(host, site)))
        .flat_map(|(_, params)| params.iter().copied())
        .collect();
    let mut removed = false;
    let kept: Vec<&str> = query
        .split('&')
        .filter(|pair| !pair.is_empty())
        .filter(|pair| {
            let tracking = is_tracking(pair, &own);
            removed |= tracking;
            !tracking
        })
        .collect();
    if !removed {
        return false;
    }
    // Остальные параметры — те же куски исходной строки: кодировка не меняется.
    let query = kept.join("&");
    url.set_query((!query.is_empty()).then_some(query.as_str()));
    true
}

fn is_tracking(pair: &str, own: &[&str]) -> bool {
    let raw = pair.split('=').next().unwrap_or(pair);
    // Имя бывает закодировано (`utm%5Fsource`), а `+` в запросе — пробел.
    let Some((name, _)) = url::form_urlencoded::parse(raw.as_bytes()).next() else {
        return false;
    };
    let name = name.to_ascii_lowercase();
    PREFIXES.iter().any(|p| name.starts_with(p))
        || PARAMS.contains(&name.as_str())
        || own.contains(&name.as_str())
}

/// Чистит переходы по ссылкам во вкладке. Ставить после сборки webview:
/// наш `NavigationStarting` идёт после обработчика wry и видит его решение.
#[cfg(windows)]
pub fn install(
    webview: &wry::WebView,
    tab: super::TabId,
    events: tao::event_loop::EventLoopProxy<crate::events::UserEvent>,
) {
    use webview2_com::{NavigationStartingEventHandler, take_pwstr};
    use windows_core::{BOOL, PWSTR};
    use wry::WebViewExtWindows;

    let redirect = match redirect::install(webview) {
        Ok(()) => true,
        Err(err) => {
            eprintln!("перехват запросов для чистых адресов недоступен: {err}");
            false
        }
    };
    let handler = NavigationStartingEventHandler::create(Box::new(move |_, args| {
        let Some(args) = args else { return Ok(()) };
        let asked = window::take(tab);
        if !enabled() {
            return Ok(());
        }
        let mut cancelled = BOOL::default();
        let mut raw = PWSTR::null();
        // SAFETY: args — живой COM-объект события, указатели на локальные переменные.
        unsafe {
            args.Cancel(&mut cancelled)?;
            args.Uri(&mut raw)?;
        }
        let url = take_pwstr(raw);
        // Переход уже отменён (не веб-адрес) — решать нечего.
        if cancelled.as_bool() {
            return Ok(());
        }
        let Some(clean) = clean(&url) else {
            return Ok(());
        };
        if !safe_to_rewrite(&args, asked)? || !guard::take(tab, &clean) {
            return Ok(());
        }
        if redirect {
            redirect::expect(&url, clean);
        } else {
            // SAFETY: как выше.
            unsafe { args.SetCancel(true)? };
            let _ = events.send_event(crate::events::UserEvent::Untracked {
                id: tab,
                url: clean,
            });
        }
        Ok(())
    }));
    let mut token = 0i64;
    // SAFETY: ядро webview живёт столько же, сколько сам webview.
    let result = unsafe {
        webview
            .webview()
            .add_NavigationStarting(&handler, &mut token)
    };
    if let Err(err) = result {
        eprintln!("очистка адресов от меток недоступна: {err}");
    }
}

/// Перехват запроса документа: вместо адреса с метками — перенаправление 307
/// на чистый. Отвечаем только на запросы, которые `NavigationStarting` только что
/// отметил как безопасные (верхний уровень, клик, GET): остальные документы,
/// в том числе фреймы, идут как шли.
#[cfg(windows)]
mod redirect {
    use std::{
        cell::RefCell,
        collections::VecDeque,
        time::{Duration, Instant},
    };

    use webview2_com::{
        Microsoft::Web::WebView2::Win32::COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT,
        WebResourceRequestedEventHandler, take_pwstr,
    };
    use windows_core::{HSTRING, PWSTR, w};
    use wry::WebViewExtWindows;

    /// Запрос приходит сразу после `NavigationStarting`; старые записи — переходы,
    /// которые до сети не дошли (кэш, отмена).
    const TTL: Duration = Duration::from_secs(5);
    const MAX: usize = 16;

    thread_local! {
        /// (адрес запроса без `#`, куда перенаправить, когда решили).
        static EXPECTED: RefCell<VecDeque<(String, String, Instant)>> =
            const { RefCell::new(VecDeque::new()) };
    }

    pub fn expect(url: &str, clean: String) {
        EXPECTED.with(|q| {
            let mut q = q.borrow_mut();
            q.retain(|(_, _, at)| at.elapsed() < TTL);
            if q.len() >= MAX {
                q.pop_front();
            }
            q.push_back((without_fragment(url).to_string(), clean, Instant::now()));
        });
    }

    fn take(url: &str) -> Option<String> {
        EXPECTED.with(|q| {
            let mut q = q.borrow_mut();
            if q.is_empty() {
                return None;
            }
            let i = q
                .iter()
                .position(|(u, _, at)| u == url && at.elapsed() < TTL)?;
            q.remove(i).map(|(_, clean, _)| clean)
        })
    }

    fn without_fragment(url: &str) -> &str {
        url.split('#').next().unwrap_or(url)
    }

    pub fn install(webview: &wry::WebView) -> windows_core::Result<()> {
        let core = webview.webview();
        let env = webview.environment();
        // SAFETY: ядро webview живёт столько же, сколько сам webview.
        unsafe {
            core.AddWebResourceRequestedFilter(w!("*"), COREWEBVIEW2_WEB_RESOURCE_CONTEXT_DOCUMENT)?
        };
        let handler = WebResourceRequestedEventHandler::create(Box::new(move |_, args| {
            let Some(args) = args else { return Ok(()) };
            let (mut uri, mut method) = (PWSTR::null(), PWSTR::null());
            // SAFETY: args — живой COM-объект события, указатели на локальные переменные.
            let request = unsafe { args.Request()? };
            unsafe {
                request.Uri(&mut uri)?;
                request.Method(&mut method)?;
            }
            let (uri, method) = (take_pwstr(uri), take_pwstr(method));
            let Some(clean) = take(&uri) else {
                return Ok(());
            };
            if !method.eq_ignore_ascii_case("GET") {
                return Ok(());
            }
            // Чистый адрес — из `Url`: переводов строк в нём нет, заголовок не разорвать.
            let headers = HSTRING::from(format!("Location: {clean}\nCache-Control: no-store"));
            // SAFETY: окружение живёт столько же, сколько webview; поток интерфейса.
            unsafe {
                let response =
                    env.CreateWebResourceResponse(None, 307, w!("Temporary Redirect"), &headers)?;
                args.SetResponse(&response)?;
            }
            Ok(())
        }));
        let mut token = 0i64;
        // SAFETY: как выше.
        unsafe { core.add_WebResourceRequested(&handler, &mut token) }
    }
}

/// macOS: переход по ссылке с метками отменяем и начинаем тот же запрос по чистому адресу.
/// Формы, «Назад» и переходы самих скриптов не трогаем — как на Windows.
#[cfg(target_os = "macos")]
pub fn install(
    webview: &wry::WebView,
    _tab: super::TabId,
    _events: tao::event_loop::EventLoopProxy<crate::events::UserEvent>,
) {
    use objc2::rc::Weak;
    use objc2_foundation::{NSMutableCopying, NSString, NSURL};
    use objc2_web_kit::WKNavigationType;

    let view = Weak::from_retained(&crate::mac::raw(webview));
    crate::mac::hooks(webview).on_action(move |action| {
        if !enabled() {
            return false;
        }
        // SAFETY: чтение свойств живого действия в главном потоке.
        let (link, main, request) = unsafe {
            (
                action.navigationType() == WKNavigationType::LinkActivated,
                action
                    .targetFrame()
                    .is_some_and(|frame| frame.isMainFrame()),
                action.request(),
            )
        };
        if !link || !main {
            return false;
        }
        let clean = request
            .URL()
            .and_then(|url| url.absoluteString())
            .and_then(|url| clean(&url.to_string()));
        let (Some(clean), Some(view)) = (clean, view.load()) else {
            return false;
        };
        let Some(url) = NSURL::URLWithString(&NSString::from_str(&clean)) else {
            return false;
        };
        // Копия запроса: Referer и остальные заголовки остаются.
        let request = request.mutableCopy();
        request.setURL(Some(&url));
        // SAFETY: webview живой, вызов в главном потоке.
        unsafe { view.loadRequest(&request) };
        true
    });
}

#[cfg(target_os = "linux")]
pub fn install(
    _webview: &wry::WebView,
    _tab: super::TabId,
    _events: tao::event_loop::EventLoopProxy<crate::events::UserEvent>,
) {
}

/// Окна, которые сайт открыл по клику (`popups::open_linked`): их первый переход — всё ещё
/// тот клик, хотя для вкладки в фоне (средняя кнопка) WebView2 говорит, что человек
/// ни при чём.
#[cfg(windows)]
pub mod window {
    use std::{cell::RefCell, collections::HashSet};

    use crate::tabs::TabId;

    thread_local! {
        static ASKED: RefCell<HashSet<TabId>> = RefCell::new(HashSet::new());
    }

    /// Звать до первого перехода окна.
    pub fn expect(tab: TabId) {
        ASKED.with(|a| a.borrow_mut().insert(tab));
    }

    pub(super) fn take(tab: TabId) -> bool {
        ASKED.with(|a| a.borrow_mut().remove(&tab))
    }
}

/// Можно ли отменить переход и начать заново с другим адресом, ничего не сломав.
/// `asked` — это первый переход окна, открытого по клику ([`window`]).
#[cfg(windows)]
fn safe_to_rewrite(
    args: &webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2NavigationStartingEventArgs,
    asked: bool,
) -> windows_core::Result<bool> {
    use webview2_com::Microsoft::Web::WebView2::Win32::{
        COREWEBVIEW2_NAVIGATION_KIND, COREWEBVIEW2_NAVIGATION_KIND_NEW_DOCUMENT,
        ICoreWebView2NavigationStartingEventArgs3,
    };
    use windows_core::{BOOL, Interface, w};

    let (mut user, mut redirected, mut body) = (BOOL::default(), BOOL::default(), BOOL::default());
    // SAFETY: args — живой COM-объект события, указатели на локальные переменные.
    unsafe {
        args.IsUserInitiated(&mut user)?;
        args.IsRedirected(&mut redirected)?;
    }
    // Скрипт без клика может перейти на адрес с меткой снова и снова, а ответ
    // сервера (перенаправление) уже учёл всё, что хотел: такие не трогаем.
    if !(user.as_bool() || asked) || redirected.as_bool() {
        return Ok(false);
    }
    // «Назад», «Вперёд» и F5 идут по записям истории: новый переход их бы испортил.
    // Старый WebView2 вида перехода не сообщает — тогда тоже не трогаем.
    let Ok(args3) = args.cast::<ICoreWebView2NavigationStartingEventArgs3>() else {
        return Ok(false);
    };
    let mut kind = COREWEBVIEW2_NAVIGATION_KIND::default();
    // SAFETY: как выше.
    unsafe { args3.NavigationKind(&mut kind)? };
    if kind != COREWEBVIEW2_NAVIGATION_KIND_NEW_DOCUMENT {
        return Ok(false);
    }
    // Отправка формы (POST): у запроса есть тело, а `load_url` отправил бы GET без него.
    // SAFETY: как выше.
    unsafe {
        let headers = args.RequestHeaders()?;
        headers.Contains(w!("Content-Type"), &mut body)?;
    }
    Ok(!body.as_bool())
}

/// Страховка от циклов: один и тот же чистый адрес в той же вкладке
/// не переписываем чаще раза в несколько секунд.
#[cfg(windows)]
mod guard {
    use std::{
        cell::RefCell,
        time::{Duration, Instant},
    };

    use crate::tabs::TabId;

    const WINDOW: Duration = Duration::from_secs(3);

    thread_local! {
        static LAST: RefCell<Option<(TabId, String, Instant)>> = const { RefCell::new(None) };
    }

    pub fn take(tab: TabId, clean: &str) -> bool {
        LAST.with(|last| {
            let mut last = last.borrow_mut();
            let repeat = last
                .as_ref()
                .is_some_and(|(t, u, at)| *t == tab && u == clean && at.elapsed() < WINDOW);
            if !repeat {
                *last = Some((tab, clean.to_string(), Instant::now()));
            }
            !repeat
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn c(url: &str) -> Option<String> {
        clean(url)
    }

    #[test]
    fn removes_tracking_params() {
        assert_eq!(
            c("https://example.com/page?utm_source=x&id=1"),
            Some("https://example.com/page?id=1".into())
        );
        assert_eq!(
            c("https://example.com/?id=1&fbclid=AbC&utm_medium=mail&gclid=1"),
            Some("https://example.com/?id=1".into())
        );
        // Все параметры — метки: знака вопроса не остаётся.
        assert_eq!(
            c("https://example.com/a?utm_source=x&utm_campaign=y"),
            Some("https://example.com/a".into())
        );
        for name in PARAMS {
            let url = format!("https://example.com/?{name}=1&q=2");
            assert_eq!(c(&url), Some("https://example.com/?q=2".into()), "{name}");
        }
        // Имя без учёта регистра и закодированное.
        assert_eq!(
            c("https://example.com/?UTM_Source=x&FBCLID=y&q=1"),
            Some("https://example.com/?q=1".into())
        );
        assert_eq!(
            c("https://example.com/?utm%5Fsource=x&q=1"),
            Some("https://example.com/?q=1".into())
        );
    }

    #[test]
    fn leaves_clean_urls_alone() {
        assert_eq!(c("https://example.com/"), None);
        assert_eq!(c("https://example.com/?"), None);
        assert_eq!(c("https://example.com/?q=1&id=2"), None);
        // Другой порядок параметров — не повод переписывать адрес.
        assert_eq!(c("https://example.com/?b=2&a=1"), None);
        // Похожие, но чужие имена.
        assert_eq!(
            c("https://example.com/?utm=1&source_utm_x=2&gclid2=3"),
            None
        );
        // Не веб-адреса не трогаем.
        assert_eq!(c("file:///C:/a.html?utm_source=x"), None);
        assert_eq!(c("mailto:a@b.c?utm_source=x"), None);
        assert_eq!(c("не адрес"), None);
    }

    #[test]
    fn empty_values_and_pieces() {
        assert_eq!(
            c("https://example.com/?utm_source=&id="),
            Some("https://example.com/?id=".into())
        );
        assert_eq!(
            c("https://example.com/?id=&utm_medium"),
            Some("https://example.com/?id=".into())
        );
        // Пустые куски (`&&`) убираем, только если и так переписываем адрес.
        assert_eq!(
            c("https://example.com/?a=1&&utm_source=x&&b"),
            Some("https://example.com/?a=1&b".into())
        );
        assert_eq!(c("https://example.com/?a=1&&b=2"), None);
    }

    #[test]
    fn keeps_encoding_and_fragment() {
        assert_eq!(
            c(
                "https://example.com/?q=%D0%BF%D1%80%D0%B8%D0%B2%D0%B5%D1%82+%D0%BC%D0%B8%D1%80&utm_source=x"
            ),
            Some(
                "https://example.com/?q=%D0%BF%D1%80%D0%B8%D0%B2%D0%B5%D1%82+%D0%BC%D0%B8%D1%80"
                    .into()
            )
        );
        assert_eq!(
            c("https://example.com/?a=%26b%3Dc&yclid=1&x=%2B"),
            Some("https://example.com/?a=%26b%3Dc&x=%2B".into())
        );
        // Фрагмент остаётся как был, даже если в нём похожие слова.
        assert_eq!(
            c("https://example.com/p?utm_source=x&id=1#utm_source=y&s"),
            Some("https://example.com/p?id=1#utm_source=y&s".into())
        );
        assert_eq!(c("https://example.com/p#?utm_source=y"), None);
        // Адрес внутри значения — не запрос верхнего уровня.
        assert_eq!(
            c("https://r.example/go?to=https%3A%2F%2Fa.b%2F%3Futm_source%3Dx&utm_term=t"),
            Some("https://r.example/go?to=https%3A%2F%2Fa.b%2F%3Futm_source%3Dx".into())
        );
    }

    #[test]
    fn site_params_only_on_their_sites() {
        for (url, clean) in [
            (
                "https://youtu.be/dQw4w9WgXcQ?si=AbC&t=42",
                "https://youtu.be/dQw4w9WgXcQ?t=42",
            ),
            (
                "https://www.youtube.com/watch?v=1&pp=ygU",
                "https://www.youtube.com/watch?v=1",
            ),
            (
                "https://x.com/a/status/1?t=q&s=20",
                "https://x.com/a/status/1",
            ),
            (
                "https://www.amazon.co.uk/dp/B0?pd_rd_r=1&th=1",
                "https://www.amazon.co.uk/dp/B0?th=1",
            ),
            (
                "https://ru.aliexpress.com/item/1.html?spm=a2g0o",
                "https://ru.aliexpress.com/item/1.html",
            ),
        ] {
            assert_eq!(c(url).as_deref(), Some(clean));
        }
        // На других сайтах те же имена могут значить что угодно.
        assert_eq!(c("https://example.com/?si=1&s=2&t=3&spm=4"), None);
        assert_eq!(c("https://notyoutube.com/?si=1"), None);
        assert_eq!(c("https://amazon.example.com/?dib=1"), None);
    }

    #[test]
    fn opens_what_is_behind_a_gate() {
        for (url, target) in [
            (
                "https://l.facebook.com/l.php?u=https%3A%2F%2Fexample.com%2Fa%3Fid%3D1%26fbclid%3Dx&h=AT1",
                "https://example.com/a?id=1",
            ),
            (
                "https://vk.com/away.php?to=https%3A%2F%2Fexample.com%2F%D1%8F&cc_key=",
                "https://example.com/%D1%8F",
            ),
            (
                "https://www.google.ru/url?sa=t&url=https://example.com/&ved=1",
                "https://example.com/",
            ),
            (
                "https://www.google.com/url?q=https://example.com/?q%3D1&sa=D",
                "https://example.com/?q=1",
            ),
            (
                "https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.com%2F&rut=1",
                "https://example.com/",
            ),
            (
                "https://www.bing.com/ck/a?!&&p=1&u=a1aHR0cHM6Ly9leGFtcGxlLmNvbS8&ntb=1",
                "https://example.com/",
            ),
            // Посредник за посредником.
            (
                "https://l.instagram.com/?u=https%3A%2F%2Fwww.youtube.com%2Fredirect%3Fq%3Dhttps%253A%252F%252Fexample.com%252F&e=A",
                "https://example.com/",
            ),
        ] {
            assert_eq!(c(url).as_deref(), Some(target), "{url}");
        }
        // Не посредники, ведут не на сайт или никуда.
        for url in [
            "https://example.com/l.php?u=https://a.b/",
            "https://www.google.com/search?q=https://example.com/",
            "https://www.google.com/url?q=привет",
            "https://vk.com/away.php?to=javascript:alert(1)",
            "https://vk.com/away.php",
            "https://www.facebook.com/watch?u=https://example.com/",
            "https://duckduckgo.com/?q=https://example.com/",
        ] {
            assert_eq!(c(url), None, "{url}");
        }
    }

    #[test]
    fn idempotent() {
        for url in [
            "https://example.com/page?utm_source=x&id=1",
            "https://example.com/?utm_source=&id=&q=%20#f",
            "http://127.0.0.1:8765/t.html?utm_source=x&id=1",
            "https://пример.рф/?fbclid=1&q=да",
            "https://vk.com/away.php?to=https%3A%2F%2Fexample.com%2F%3Futm_source%3Dvk",
        ] {
            let once = c(url);
            assert!(once.is_some(), "{url}");
            assert_eq!(once.as_deref().and_then(c), None, "{url}");
        }
    }
}
