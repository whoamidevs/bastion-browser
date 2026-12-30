//! Защита от слежки: что сайты выспрашивают о компьютере и кто записывает действия.
//!
//! Скрипт `shield.js` стоит во всех фреймах вкладки раньше скриптов сайта. Он:
//!
//! - замечает, что спросили: часовой пояс, рисунок и звук для отпечатка, видеокарту,
//!   шрифты, процессор, экран, языки, WebRTC, — и сайт скрипта, который спросил;
//! - узнаёт известные программы записи действий ([`RECORDERS`]: Вебвизор, Hotjar,
//!   Clarity…), незнакомую — по слежке за каждым изменением страницы, и чужой скрипт,
//!   который слушает и мышь, и клавиатуру всей страницы;
//! - отвечает подменёнными значениями, если так выбрано в настройках ([`Prefs`]);
//! - скрывает мелкие приметы (скорость сети, раскладку, место на диске, точную версию
//!   браузера) и передаёт просьбу не продавать данные (`navigator.globalPrivacyControl`,
//!   заголовок `Sec-GPC` ставит `identity`).
//!
//! Сами программы записи не пускает в сеть блокировщик рекламы: их адреса — ещё один
//! список его правил ([`recorder_rules`]).
//!
//! Скрипт ставит `identity` вместе со своим: выбор меняется — оба меняются на живых
//! вкладках, действует со следующей страницы. Замеченное приходит сообщением: Windows —
//! `chrome.webview.postMessage` (слушает `adblock::windows`, там же и фреймы), Linux —
//! событием со случайным именем в изолированный мир ([`WORLD`]), так что странице канал
//! не виден. Сообщение может подделать и сам сайт: это только строки в окошке щита,
//! и [`clean`] пропускает лишь известные виды и похожее на имя сайта.
//!
//! Воркеры: скрипты документа туда не попадают, поэтому в воркер из `blob:` (так их
//! заводят скрипты отпечатков) `shield.js` подкладывает сам себя с готовыми ответами.
//! Чего нет: в воркерах, загруженных по адресу, значения настоящие.
//!
//! Точность проверена на сотнях сайтов: `.github/site-check`.

use std::{
    cell::RefCell,
    collections::HashMap,
    sync::{
        OnceLock,
        atomic::{AtomicU32, Ordering},
    },
};

use serde::{Deserialize, Serialize};
use tao::event_loop::EventLoopProxy;

use super::TabId;
use crate::events::UserEvent;

const SCRIPT: &str = include_str!("shield.js");
/// Сообщения страницы больше этого — не наши.
const MAX_MESSAGE: usize = 16 << 10;
/// Больше строк о странице не помним.
const MAX_ITEMS: usize = 40;
#[cfg(any(target_os = "linux", target_os = "macos"))]
const WORLD: &str = "bastion-shield";

/// Программы записи действий на сайтах: движения мыши, щелчки, набранное, прокрутка.
pub const RECORDERS: &[(&str, &[&str])] = &[
    (
        "Яндекс Вебвизор",
        &[
            "mc.yandex.ru",
            "mc.yandex.com",
            "mc.yandex.az",
            "mc.yandex.by",
            "mc.yandex.co.il",
            "mc.yandex.com.am",
            "mc.yandex.com.ge",
            "mc.yandex.com.tr",
            "mc.yandex.ee",
            "mc.yandex.fr",
            "mc.yandex.kg",
            "mc.yandex.kz",
            "mc.yandex.lt",
            "mc.yandex.lv",
            "mc.yandex.md",
            "mc.yandex.tj",
            "mc.yandex.tm",
            "mc.yandex.uz",
            "mc.webvisor.org",
            "mc.webvisor.com",
        ],
    ),
    ("Hotjar", &["hotjar.com", "hotjar.io"]),
    ("Microsoft Clarity", &["clarity.ms"]),
    ("FullStory", &["fullstory.com"]),
    (
        "LogRocket",
        &[
            "logrocket.io",
            "logrocket.com",
            "lr-ingest.io",
            "lr-ingest.com",
            "lr-in.com",
            "lr-in-prod.com",
            "lr-intake.com",
            "lgrckt-in.com",
            "intake-lr.com",
        ],
    ),
    ("Mouseflow", &["mouseflow.com"]),
    ("Smartlook", &["smartlook.com", "smartlook.cloud"]),
    ("Lucky Orange", &["luckyorange.com", "luckyorange.net"]),
    ("Inspectlet", &["inspectlet.com"]),
    ("SessionCam", &["sessioncam.com"]),
    ("Contentsquare", &["contentsquare.net", "contentsquare.com"]),
    ("Quantum Metric", &["quantummetric.com"]),
    ("Decibel", &["decibelinsight.net"]),
    ("Crazy Egg", &["crazyegg.com"]),
    (
        "Glassbox",
        &["glassboxdigital.io", "glassboxcloud.com", "glassboxcdn.com"],
    ),
    ("PostHog", &["posthog.com"]),
    ("Heap", &["heapanalytics.com", "heap-api.com"]),
    ("Plerdy", &["plerdy.com"]),
    ("SessionStack", &["sessionstack.com"]),
    ("OpenReplay", &["openreplay.com"]),
];

/// Проверки «вы не робот»: подменённым значениям они не верят, в их фреймах скрипт молчит.
const SKIP: &[&str] = &[
    "challenges.cloudflare.com",
    "hcaptcha.com",
    "smartcaptcha.yandexcloud.net",
    "smartcaptcha.cloud.yandex.ru",
    "captcha-delivery.com",
    "arkoselabs.com",
    "funcaptcha.com",
];

/// Пояса для «случайный на каждом сайте»: по одному на заметный сдвиг.
const ZONES: &[&str] = &[
    "Europe/London",
    "Europe/Berlin",
    "Europe/Moscow",
    "Asia/Dubai",
    "Asia/Tashkent",
    "Asia/Singapore",
    "Asia/Tokyo",
    "America/New_York",
    "America/Chicago",
    "America/Los_Angeles",
    "America/Sao_Paulo",
];

/// Распространённые видеокарты, как их называет Chrome на Windows: (vendor, renderer).
/// Первая — для «как у большинства».
const GPUS: &[(&str, &str)] = &[
    (
        "Google Inc. (Intel)",
        "ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00003EA0) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ),
    (
        "Google Inc. (NVIDIA)",
        "ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 (0x00002504) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ),
    (
        "Google Inc. (AMD)",
        "ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ),
    (
        "Google Inc. (Intel)",
        "ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ),
    (
        "Google Inc. (NVIDIA)",
        "ANGLE (NVIDIA, NVIDIA GeForce GTX 1650 (0x00001F82) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ),
    (
        "Google Inc. (NVIDIA)",
        "ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 (0x00002882) Direct3D11 vs_5_0 ps_5_0, D3D11)",
    ),
];

/// Шрифты, которые есть на любой Windows 10 и 11, и имена, которые ими подменяются.
/// Остальные на компьютер поставил человек или его программы.
const FONTS: &[&str] = &[
    "arial",
    "arial black",
    "bahnschrift",
    "calibri",
    "calibri light",
    "cambria",
    "cambria math",
    "candara",
    "candara light",
    "comic sans ms",
    "consolas",
    "constantia",
    "corbel",
    "corbel light",
    "courier",
    "courier new",
    "ebrima",
    "franklin gothic medium",
    "gabriola",
    "gadugi",
    "georgia",
    "helvetica",
    "impact",
    "ink free",
    "javanese text",
    "leelawadee ui",
    "lucida console",
    "lucida sans unicode",
    "malgun gothic",
    "marlett",
    "microsoft himalaya",
    "microsoft jhenghei",
    "microsoft new tai lue",
    "microsoft phagspa",
    "microsoft sans serif",
    "microsoft tai le",
    "microsoft yahei",
    "microsoft yi baiti",
    "mingliu-extb",
    "mongolian baiti",
    "ms gothic",
    "ms pgothic",
    "ms ui gothic",
    "mv boli",
    "myanmar text",
    "nirmala ui",
    "nsimsun",
    "palatino linotype",
    "segoe mdl2 assets",
    "segoe print",
    "segoe script",
    "segoe ui",
    "segoe ui emoji",
    "segoe ui historic",
    "segoe ui light",
    "segoe ui semibold",
    "segoe ui semilight",
    "segoe ui symbol",
    "simsun",
    "simsun-extb",
    "sylfaen",
    "symbol",
    "tahoma",
    "times",
    "times new roman",
    "trebuchet ms",
    "verdana",
    "webdings",
    "wingdings",
    "yu gothic",
    "yu gothic ui",
];

/// Что отвечать на чтение рисунка и звука.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Canvas {
    /// Как есть.
    #[default]
    Default,
    /// С незаметными отличиями, своими на каждом сайте.
    Noise,
    /// Пусто.
    Blank,
}

/// Что отвечать о видеокарте, процессоре, памяти, батарее и экране.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Device {
    /// Как есть.
    #[default]
    Default,
    /// Одно и то же для всех сайтов: обычный ноутбук.
    Common,
    /// На каждом сайте свой компьютер.
    Random,
    /// Собранный человеком в настройках ([`Machine`]).
    Custom,
}

/// Свой компьютер для [`Device::Custom`].
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Machine {
    /// Номер в [`GPUS`].
    pub gpu: u8,
    pub cores: u8,
    /// ГБ.
    pub memory: u8,
    /// `1920x1080`.
    pub screen: String,
}

impl Machine {
    pub const fn new() -> Self {
        Self {
            gpu: 0,
            cores: 8,
            memory: 8,
            screen: String::new(),
        }
    }

    /// Негодное — как у обычного ноутбука.
    pub fn clean(mut self) -> Self {
        if usize::from(self.gpu) >= GPUS.len() {
            self.gpu = 0;
        }
        if !(1..=64).contains(&self.cores) {
            self.cores = 8;
        }
        if !self.memory.is_power_of_two() || self.memory > 32 {
            self.memory = 8;
        }
        let fits = self.screen.split_once('x').is_some_and(|(w, h)| {
            let side = |s: &str| s.parse::<u16>().is_ok_and(|n| (600..=7680).contains(&n));
            side(w) && side(h)
        });
        if !fits {
            self.screen = "1920x1080".into();
        }
        self
    }
}

impl Default for Machine {
    fn default() -> Self {
        Self::new()
    }
}

/// Что сайты узнают об окне Bastion.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Window {
    /// Как есть.
    Real,
    /// Окно будто развёрнуто на весь экран: где оно стоит и какого размера, не видно.
    #[default]
    Hide,
    /// Ещё и сама страница получает ровный размер ([`even_size`]), по краям — полоски.
    Even,
}

/// Сколько живут метки, которые скрипты сайта кладут в cookie.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Trail {
    /// Сколько попросит сайт.
    Keep,
    /// Метки счётчиков и рекламы (`_ga`, `_fbp`, `_ym_uid`…) — до закрытия Bastion.
    #[default]
    Trackers,
    /// Ещё и всё остальное, похожее на номер человека, — не дольше семи дней.
    Week,
    /// То же, но не дольше дня.
    Day,
}

impl Trail {
    /// Для `shield.js`: 0 — не трогать, -1 — только метки слежки, иначе срок в днях.
    fn days(self) -> i8 {
        match self {
            Self::Keep => 0,
            Self::Trackers => -1,
            Self::Week => 7,
            Self::Day => 1,
        }
    }
}

/// Ровный размер страницы для [`Window::Even`]: ширина — кратно 200, высота — кратно 100
/// логическим пикселям, как в Tor Browser. Таких размеров десятки, а не миллионы. Совсем
/// маленькую область не ужимаем: там от неё ничего не осталось бы.
pub fn even_size(width: f64, height: f64) -> (f64, f64) {
    let fit = |side: f64, step: f64| {
        if side < step * 3.0 {
            side
        } else {
            (side / step).floor() * step
        }
    };
    (fit(width, 200.0), fit(height, 100.0))
}

/// Выбор из настроек.
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub struct Prefs {
    /// Замечать и подменять. Выключено — скрипта на страницах нет.
    pub enabled: bool,
    /// Часовой пояс для сайтов: пусто — настоящий, `random` — свой на каждом сайте,
    /// иначе имя пояса ([`valid_zone`]).
    pub timezone: String,
    pub canvas: Canvas,
    pub audio: Canvas,
    pub device: Device,
    /// Для [`Device::Custom`].
    pub machine: Machine,
    /// Язык для сайтов: пусто — настоящий, иначе `en-US` ([`valid_language`]).
    pub language: String,
    /// Убрать у страниц WebRTC.
    pub no_webrtc: bool,
    /// Звонки — только через серверы сайта и прокси: мимо прокси страница узнала бы
    /// настоящий адрес.
    pub hide_ip: bool,
    /// Не говорить сайту, что человек ушёл на другую вкладку.
    pub stay: bool,
    /// Не давать скриптам чужих сайтов слушать мышь и клавиатуру всей страницы.
    pub deaf: bool,
    /// Не давать незнакомым программам записывать страницу.
    pub no_replay: bool,
    /// Не показывать список установленных голосов.
    pub no_voices: bool,
    /// Просить не продавать данные: Global Privacy Control.
    pub gpc: bool,
    /// Скрывать мелкие приметы: тип сети, раскладку, место на диске, точную версию браузера.
    pub traits: bool,
    /// Скрывать шрифты, которых нет у большинства.
    pub fonts: bool,
    /// Windows: не показывать, что это не обычный Edge, а программа на его движке.
    pub edge: bool,
    pub window: Window,
    pub trail: Trail,
    /// Чужим сайтам — адрес сайта, с которого пришли, без самой страницы.
    pub origin: bool,
    /// Не показывать окошки входа, которые выскакивают сами.
    pub prompts: bool,
    /// Сайты, на которых защита молчит (вид `sleep::site`).
    pub sites: Vec<String>,
}

/// `random` или похожее на имя пояса: `Europe/Moscow`, `UTC`, `Etc/GMT+3`. Есть ли такой
/// пояс, знает движок: незнакомый скрипт не применит.
pub fn valid_zone(zone: &str) -> bool {
    !zone.is_empty()
        && zone.len() <= 64
        && zone.starts_with(|c: char| c.is_ascii_alphabetic())
        && zone
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b"/_+-".contains(&b))
}

/// Язык вида `en-US` или `ru`.
pub fn valid_language(lang: &str) -> bool {
    let (language, region) = lang.split_once('-').unwrap_or((lang, "US"));
    matches!(language.len(), 2 | 3)
        && language.bytes().all(|b| b.is_ascii_lowercase())
        && region.len() == 2
        && region.bytes().all(|b| b.is_ascii_uppercase())
}

/// Заголовок `Accept-Language`, как его пишет Chrome для этого языка.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn accept_language(lang: &str) -> String {
    match lang.split_once('-') {
        Some((language, _)) => format!("{lang},{language};q=0.9"),
        None => lang.to_owned(),
    }
}

impl Prefs {
    /// Язык для заголовка запросов со страницы `page`. `None` — настоящий.
    #[cfg_attr(not(windows), allow(dead_code))]
    pub fn language_for(&self, page: &str) -> Option<&str> {
        (!self.language.is_empty() && self.covers(page)).then_some(self.language.as_str())
    }

    /// Память компьютера для заголовков запросов, если скриптам называем не настоящую.
    /// Случайный компьютер у каждого сайта свой, и какой он, знает только скрипт: там
    /// отвечаем как у большинства.
    #[cfg_attr(not(windows), allow(dead_code))]
    pub fn memory_hint(&self) -> Option<u8> {
        match self.device {
            Device::Default => None,
            Device::Common | Device::Random => Some(8),
            Device::Custom => Some(self.machine.memory),
        }
    }

    /// Защита действует на странице `page`.
    #[cfg_attr(not(windows), allow(dead_code))]
    pub fn covers(&self, page: &str) -> bool {
        self.enabled && !super::sleep::site_kept(&self.sites, page)
    }
}

/// Какие программы записи не загружать: по биту на строку [`RECORDERS`], кроме
/// разрешённых (по именам).
pub fn recorder_set(allowed: &[String]) -> u32 {
    const { assert!(RECORDERS.len() <= 32) };
    RECORDERS
        .iter()
        .enumerate()
        .filter(|(_, (name, _))| !allowed.iter().any(|a| a == name))
        .fold(0, |set, (i, _)| set | 1 << i)
}

/// Правила блокировщика против программ записи из набора [`recorder_set`] (синтаксис
/// Adblock Plus). На своём же сайте (`hotjar.com`) они не действуют.
pub fn recorder_rules(set: u32) -> String {
    let mut rules = String::from("[Adblock Plus 2.0]\n");
    for (i, (_, domains)) in RECORDERS.iter().enumerate() {
        for domain in domains.iter().filter(|_| set & (1 << i) != 0) {
            rules.push_str(&format!("||{domain}^$third-party\n"));
        }
    }
    rules
}

/// Имена программ записи — для настроек.
pub fn recorder_names() -> Vec<&'static str> {
    RECORDERS.iter().map(|(name, _)| *name).collect()
}

/// Известные виды замеченного и программы записи: чужие строки из настроек — вон.
pub fn clean_names(kinds: &mut Vec<String>, recorders: &mut Vec<String>) {
    kinds.retain(|k| KINDS.contains(&k.as_str()));
    kinds.sort();
    kinds.dedup();
    recorders.retain(|r| RECORDERS.iter().any(|(name, _)| name == r));
    recorders.sort();
    recorders.dedup();
}

/// Случайное на время работы Bastion: зерно подмены и имя события (Linux).
struct Secret {
    seed: AtomicU32,
    channel: String,
}

/// Другое зерно: на каждом сайте подменённый отпечаток становится другим.
pub fn new_seed() {
    let token = crate::instance::random_token();
    secret().seed.store(seed_of(&token), Ordering::Relaxed);
}

fn seed_of(token: &str) -> u32 {
    u32::from_str_radix(token.get(..8).unwrap_or_default(), 16).unwrap_or(1)
}

fn secret() -> &'static Secret {
    static SECRET: OnceLock<Secret> = OnceLock::new();
    SECRET.get_or_init(|| {
        let token = crate::instance::random_token();
        Secret {
            seed: AtomicU32::new(seed_of(&token)),
            channel: format!("s{token}"),
        }
    })
}

/// Скрипт страницы с этим выбором. `None` — защита выключена.
pub fn page_script(prefs: &Prefs, tor: bool) -> Option<String> {
    if !prefs.enabled {
        return None;
    }
    // В Tor настоящий пояс выдал бы страну: без своего выбора — UTC, как в Tor Browser.
    let zone = match prefs.timezone.as_str() {
        "" if tor => "UTC",
        zone => zone,
    };
    let config = serde_json::json!({
        "seed": secret().seed.load(Ordering::Relaxed),
        "channel": if cfg!(windows) { "" } else { secret().channel.as_str() },
        "tz": zone,
        "zones": ZONES,
        "lang": prefs.language,
        "canvas": prefs.canvas,
        "audio": prefs.audio,
        "device": prefs.device,
        "machine": prefs.machine,
        "gpus": GPUS,
        "rtc": prefs.no_webrtc,
        "ip": prefs.hide_ip,
        "stay": prefs.stay,
        "deaf": prefs.deaf,
        "replay": prefs.no_replay,
        "voices": prefs.no_voices,
        "gpc": prefs.gpc,
        "traits": prefs.traits,
        "fonts": prefs.fonts,
        "common": if prefs.fonts { FONTS } else { &[] },
        "edge": cfg!(windows) && prefs.edge,
        "window": prefs.window != Window::Real,
        "trail": prefs.trail.days(),
        "origin": prefs.origin,
        "prompts": prefs.prompts,
        "relay": super::hidden::name(),
        "sites": prefs.sites,
        "skip": SKIP,
        "recorders": RECORDERS,
    });
    Some(SCRIPT.replace("__CONFIG__", &config.to_string()))
}

// ---------- что замечено на странице ----------

/// Что замечено: вид (`timezone`, `record`…), кто (сайт скрипта или имя программы записи)
/// и скрыто ли от него настоящее значение (у записи — не загружена ли она).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Item {
    pub kind: &'static str,
    pub by: String,
    pub hidden: bool,
}

const KINDS: &[&str] = &[
    "record", "replay", "actions", "canvas", "gpu", "audio", "fonts", "timezone", "device",
    "battery", "screen", "window", "lang", "rtc", "voices", "media", "browser", "net", "keys",
    "disk", "apps",
];

#[derive(Default)]
struct Seen {
    tabs: HashMap<TabId, Vec<Item>>,
    events: Option<EventLoopProxy<UserEvent>>,
}

thread_local! {
    static SEEN: RefCell<Seen> = RefCell::new(Seen::default());
}

pub fn start(events: EventLoopProxy<UserEvent>) {
    SEEN.with(|s| s.borrow_mut().events = Some(events));
}

/// Замеченное на нынешней странице вкладки.
pub fn seen(tab: TabId) -> Vec<Item> {
    SEEN.with(|s| s.borrow().tabs.get(&tab).cloned().unwrap_or_default())
}

/// Новая страница во вкладке или вкладка закрыта.
pub fn reset(tab: TabId) {
    let had = SEEN.with(|s| s.borrow_mut().tabs.remove(&tab).is_some());
    if had {
        changed(tab);
    }
}

fn changed(tab: TabId) {
    SEEN.with(|s| {
        if let Some(events) = &s.borrow().events {
            let _ = events.send_event(UserEvent::Shield(tab));
        }
    });
}

/// Сообщение скрипта из документа вкладки или её фрейма. `true` — оно наше.
pub fn on_message(tab: TabId, json: &str) -> bool {
    if json.len() > MAX_MESSAGE || !json.contains("\"axsh\"") {
        return false;
    }
    let fresh = clean(json);
    let added = SEEN.with(|s| {
        let mut s = s.borrow_mut();
        let items = s.tabs.entry(tab).or_default();
        let before = items.clone();
        for item in fresh {
            let known = items
                .iter()
                .position(|i| i.kind == item.kind && i.by == item.by);
            match known {
                // Хоть раз ответили правду — значит, не скрыто.
                Some(at) => items[at].hidden &= item.hidden,
                None if items.len() < MAX_ITEMS => items.push(item),
                None => {}
            }
        }
        *items != before
    });
    if added {
        #[cfg(debug_assertions)]
        eprintln!("слежка: во вкладке {tab} замечено {:?}", seen(tab));
        changed(tab);
    }
    true
}

fn clean(json: &str) -> Vec<Item> {
    #[derive(Deserialize)]
    struct Message {
        k: Vec<(String, String, u8)>,
    }
    let Ok(message) = serde_json::from_str::<Message>(json) else {
        return Vec::new();
    };
    message
        .k
        .into_iter()
        .take(MAX_ITEMS)
        .filter_map(|(kind, by, hidden)| {
            let kind = KINDS.iter().copied().find(|k| *k == kind)?;
            let known = if kind == "record" {
                RECORDERS.iter().any(|(name, _)| *name == by)
            } else {
                by.len() <= 253
                    && by
                        .bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b".-_[]".contains(&b))
            };
            known.then_some(Item {
                kind,
                by,
                hidden: hidden != 0,
            })
        })
        .collect()
}

/// Linux: канал из изолированного мира. На Windows сообщения приходят в `adblock::windows`.
#[cfg(target_os = "linux")]
pub fn install(webview: &wry::WebView, tab: TabId) {
    use javascriptcore::ValueExt;
    use webkit2gtk::{
        LoadEvent, UserContentInjectedFrames, UserContentManagerExt, UserScript,
        UserScriptInjectionTime, WebViewExt,
    };
    use wry::WebViewExtUnix;

    let view = webview.webview();
    let Some(manager) = view.user_content_manager() else {
        return;
    };
    if !manager.register_script_message_handler_in_world("bastionShield", WORLD) {
        return;
    }
    let relay = format!(
        "document.addEventListener('{}', (e) => webkit.messageHandlers.bastionShield.postMessage(String(e.detail)));",
        secret().channel
    );
    manager.add_script(&UserScript::for_world(
        &relay,
        UserContentInjectedFrames::AllFrames,
        UserScriptInjectionTime::Start,
        WORLD,
        &[],
        &[],
    ));
    manager.connect_script_message_received(Some("bastionShield"), move |_, result| {
        if let Some(value) = result.js_value() {
            on_message(tab, &value.to_str());
        }
    });
    view.connect_load_changed(move |_, event| {
        if event == LoadEvent::Committed {
            reset(tab);
        }
    });
}

/// macOS: канал тот же, что на Linux, — из изолированного мира.
#[cfg(target_os = "macos")]
pub fn install(webview: &wry::WebView, tab: TabId) {
    use crate::mac::hooks;

    let relay = format!(
        "document.addEventListener('{}', (e) => webkit.messageHandlers.bastionShield.postMessage(String(e.detail)));",
        secret().channel
    );
    hooks::script(webview, "shield", &relay, false, Some(WORLD));
    hooks::listen(webview, "bastionShield", Some(WORLD), move |message| {
        if let Some(text) = hooks::text(message) {
            on_message(tab, &text);
        }
    });
    hooks::hooks(webview).on(hooks::On::Committed, move |_| reset(tab));
}

#[cfg(windows)]
pub fn install(_webview: &wry::WebView, _tab: TabId) {}

#[cfg(test)]
mod tests {
    use super::*;

    fn on() -> Prefs {
        Prefs {
            enabled: true,
            ..Prefs::default()
        }
    }

    #[test]
    fn even_sizes() {
        assert_eq!(even_size(1519.0, 742.0), (1400.0, 700.0));
        assert_eq!(even_size(1400.0, 700.0), (1400.0, 700.0));
        // Узкая половина окна: не ужимаем до нуля.
        assert_eq!(even_size(430.0, 250.0), (430.0, 250.0));
    }

    #[test]
    fn zones_and_languages() {
        for ok in [
            "random",
            "UTC",
            "Europe/Moscow",
            "America/Port-au-Prince",
            "Etc/GMT+3",
        ] {
            assert!(valid_zone(ok), "{ok}");
        }
        for bad in ["", "+03:00", "Europe/Москва", "a b", "'};alert(1)"] {
            assert!(!valid_zone(bad), "{bad}");
        }
        assert!(ZONES.iter().all(|z| valid_zone(z)));
        assert!(valid_language("en-US") && valid_language("ru"));
        assert!(!valid_language("") && !valid_language("EN-us") && !valid_language("en-US,x"));
        assert_eq!(accept_language("en-US"), "en-US,en;q=0.9");
        assert_eq!(accept_language("ru"), "ru");
    }

    #[test]
    fn script_only_when_enabled() {
        assert!(page_script(&Prefs::default(), false).is_none());
        let js = page_script(&on(), false).unwrap_or_default();
        assert!(js.contains(r#""tz":"""#) && !js.contains("__CONFIG__"));
        // В Tor пояс компьютера не отдаём, свой выбор остаётся.
        assert!(page_script(&on(), true).is_some_and(|js| js.contains(r#""tz":"UTC""#)));
        let mut prefs = on();
        prefs.timezone = "Asia/Tokyo".into();
        assert!(page_script(&prefs, true).is_some_and(|js| js.contains(r#""tz":"Asia/Tokyo""#)));
    }

    #[test]
    fn own_machine_and_names() {
        let wild = Machine {
            gpu: 200,
            cores: 0,
            memory: 7,
            screen: "1x1".into(),
        };
        let plain = wild.clean();
        assert_eq!((plain.gpu, plain.cores, plain.memory), (0, 8, 8));
        assert_eq!(plain.screen, "1920x1080");
        let mine = Machine {
            gpu: 2,
            cores: 16,
            memory: 32,
            screen: "2560x1440".into(),
        };
        assert_eq!(mine.clone().clean(), mine);

        let (mut kinds, mut names) = (
            vec!["lang".into(), "nope".into(), "lang".into()],
            vec!["Hotjar".into(), "<b>".into()],
        );
        clean_names(&mut kinds, &mut names);
        assert_eq!((kinds.len(), names.len()), (1, 1));
        let all = recorder_rules(recorder_set(&[]));
        let some = recorder_rules(recorder_set(&names));
        assert!(all.contains("||hotjar.com^") && !some.contains("hotjar"));
        assert!(some.contains("||clarity.ms^"));
    }

    #[test]
    fn language_header_respects_exceptions() {
        let mut prefs = on();
        prefs.language = "en-US".into();
        prefs.sites = vec!["bank.example".into()];
        assert_eq!(prefs.language_for("https://news.example/"), Some("en-US"));
        assert_eq!(prefs.language_for("https://my.bank.example/"), None);
        prefs.enabled = false;
        assert_eq!(prefs.language_for("https://news.example/"), None);
    }

    #[test]
    fn only_known_messages() {
        let items = clean(
            r#"{"axsh":1,"k":[["timezone","a.example",1],["record","Hotjar",0],["record","<b>",0],["nope","a.example",0],["canvas","<img>",0]]}"#,
        );
        assert_eq!(items.len(), 2);
        assert!(items[0].kind == "timezone" && items[0].hidden);
        assert!(items[1].by == "Hotjar" && !items[1].hidden);
        assert!(clean("{}").is_empty());
        assert!(!on_message(0, r#"{"axab":1}"#));
    }

    #[test]
    fn items_live_until_the_next_page() {
        let tab = 900_001;
        assert!(on_message(
            tab,
            r#"{"axsh":1,"k":[["canvas","a.example",1]]}"#
        ));
        assert!(on_message(
            tab,
            r#"{"axsh":1,"k":[["canvas","a.example",0]]}"#
        ));
        assert_eq!(seen(tab).len(), 1);
        assert!(!seen(tab)[0].hidden);
        reset(tab);
        assert!(seen(tab).is_empty());
    }
}
