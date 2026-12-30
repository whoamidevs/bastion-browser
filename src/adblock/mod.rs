//! Блокировка рекламы: списки фильтров EasyList и RuAdList (синтаксис Adblock Plus)
//! и движок Brave (крейт `adblock`).
//!
//! - Запросы страниц к рекламе не уходят в сеть: во вкладке и во всех её фреймах —
//!   скрипты, картинки, фреймы, запросы `fetch`/XHR, в том числе из воркеров сайта.
//!   Переход самой вкладки не запрещается: человек сам открыл этот адрес.
//! - Элементы рекламы на страницах скрыты (косметические правила `##`).
//! - Окошки «Примите cookie» скрыты так же: ещё один список, EasyList Cookie
//!   (своя настройка). Согласия за человека Bastion не даёт: правила списка, которые
//!   ставят сайту куку с ответом (`##+js(set-cookie…)`), движок пропускает.
//!
//! Windows (WebView2, `windows.rs`): каждый запрос проверяет движок в
//! `WebResourceRequested` — микросекунды. Косметику страница (каждый её фрейм)
//! берёт у браузера сама, скриптом `cosmetic.js`: правила своего сайта — сразу
//! при создании документа, общие правила — только для классов и id, которые на ней
//! есть (так делает Brave: весь общий список в каждом фрейме — мегабайты памяти).
//! Linux (WebKitGTK, `linux.rs`): правила переводятся в формат блокировщиков Safari,
//! WebKit один раз компилирует их в профиль и сам применяет к запросам и элементам.
//! macOS (WKWebView, `macos.rs`): те же правила, что на Linux, — их формат и придуман
//! для Safari.
//!
//! Списки — встроенный набор и свежие копии, которые Bastion скачивает раз в 4 дня
//! (`lists.rs`; выключается в настройках, см. PRIVACY.md). Движок собирается в фоне:
//! запуск его не ждёт, а пока его нет, запросы идут как шли. Собранный лежит в профиле,
//! и следующие запуски берут готовый (`cache.rs`).
//!
//! «Не блокировать на этом сайте» — по сайту вкладки: на нём ничего не блокируется
//! и не скрывается, в том числе в его фреймах.

#[cfg(any(windows, test))]
mod cache;
pub mod domain;
#[cfg(target_os = "linux")]
mod linux;
mod lists;
#[cfg(target_os = "macos")]
mod macos;
mod owners;
mod stamp;
mod tally;
#[cfg(any(target_os = "linux", target_os = "macos"))]
mod webkit;
#[cfg(windows)]
mod windows;

use std::{
    cell::RefCell,
    collections::HashMap,
    fmt,
    path::{Path, PathBuf},
    thread,
    time::{Duration, Instant, SystemTime, UNIX_EPOCH},
};

use serde::{Deserialize, Serialize};
use tao::event_loop::EventLoopProxy;

use crate::{events::UserEvent, storage::Paths, tabs::TabId};
use tally::Tally;

/// Папка блокировщика в профиле: скачанные списки, счётчик, правила WebKit.
const FOLDER: &str = "adblock";
const STATE: &str = "state.json";
/// Кто следил (`tally.rs`).
const WATCHERS: &str = "watchers.json";
/// Столько компаний показывает окошко щита.
const WHO: usize = 5;
/// Не вышло скачать списки — следующая попытка не раньше чем через час.
const RETRY: Duration = Duration::from_secs(60 * 60);
/// Первая проверка списков — не сразу при запуске: сначала открываются вкладки.
const FIRST_CHECK: Duration = Duration::from_secs(20);

/// Скрипт страницы: косметика на Windows. На Linux элементы скрывает сам WebKit.
#[cfg(windows)]
pub const PAGE_SCRIPT: &str = include_str!("cosmetic.js");
#[cfg(not(windows))]
pub const PAGE_SCRIPT: &str = "";

/// Настройки блокировщика.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Prefs {
    pub enabled: bool,
    /// Скачивать свежие списки.
    pub updates: bool,
    /// Скрывать окошки «Примите cookie»: ещё один список фильтров.
    pub cookies: bool,
    /// Не загружать программы записи действий (`tabs::shield::recorder_set`, 0 — никакие):
    /// ещё один список.
    pub recorders: u32,
    /// Не загружать счётчики и сбор статистики: ещё два списка.
    pub counters: bool,
    /// Не отправлять отчёты сайтов самим себе: ещё один список.
    pub telemetry: bool,
    /// Не отправлять никакие отчёты, ответа на которые страница не ждёт.
    pub beacons: bool,
    /// Не показывать окошки «Войти через Google», которые выскакивают сами.
    pub prompts: bool,
    /// Вести счёт, какие компании остановлены (`tally.rs`).
    pub stats: bool,
    /// Сайты, на которых ничего не блокировать (вид `sleep::site`).
    pub sites: Vec<String>,
}

impl Prefs {
    fn extra(&self) -> Extra {
        Extra {
            cookies: self.cookies,
            recorders: self.recorders,
            counters: self.counters,
            telemetry: self.telemetry,
            beacons: self.beacons,
            prompts: self.prompts,
        }
    }
}

/// Какие списки нужны сверх основных.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Extra {
    /// Окошки «Примите cookie».
    pub cookies: bool,
    /// Программы записи действий (`tabs::shield::recorder_set`).
    pub recorders: u32,
    /// Счётчики и сбор статистики.
    pub counters: bool,
    /// Отчёты сайтов самим себе.
    pub telemetry: bool,
    /// Отчёты, ответа на которые страница не ждёт: `sendBeacon`, `<a ping>`, нарушения CSP.
    pub beacons: bool,
    /// Окошки «Войти через Google» ([`PROMPTS`]).
    pub prompts: bool,
}

/// Google показывает поверх чужого сайта ваше имя и почту и узнаёт, что вы его открыли:
/// так на каждом десятом из популярных сайтов. Запрос «кто вошёл» и само окошко не
/// загружаются, а кнопка входа на странице работает.
const PROMPTS: &str = "||accounts.google.com/gsi/status$third-party
||accounts.google.com/gsi/iframe/$third-party
";

impl Extra {
    #[cfg(test)]
    pub const ALL: Self = Self {
        cookies: true,
        recorders: u32::MAX,
        counters: true,
        telemetry: true,
        beacons: true,
        prompts: true,
    };

    /// Нужны ли правила против слежки: на Linux и Mac это отдельный набор (`webkit.rs`).
    #[cfg_attr(windows, allow(dead_code))]
    fn tracking(self) -> bool {
        self.recorders != 0 || self.counters || self.telemetry || self.beacons || self.prompts
    }

    /// Правила, которых нет ни в одном списке (все — против слежки). Пусто — таких не нужно.
    fn rules(self) -> String {
        if self.recorders == 0 && !self.beacons && !self.prompts {
            return String::new();
        }
        let mut rules = crate::tabs::shield::recorder_rules(self.recorders);
        if self.beacons {
            rules.push_str("*$ping\n");
        }
        if self.prompts {
            rules.push_str(PROMPTS);
        }
        rules
    }
}

/// Что приходит в главный цикл.
pub enum Event {
    /// Списки прочитаны, движок (Windows) или правила для WebKit (Linux) готовы.
    Built(Box<Built>),
    /// Проверка списков закончилась: какие скачаны заново, или почему не вышло.
    Checked(Result<Vec<&'static str>, String>),
    /// Во вкладках что-то заблокировано: счётчик в интерфейсе устарел.
    Counted,
    /// Linux: WebKit скомпилировал правила (или не смог).
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    Compiled(Result<(), String>),
    /// Linux: готовых правил в профиле не оказалось — собрать заново.
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    Stale,
}

impl fmt::Debug for Event {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Built(built) => write!(f, "Built({:?})", built.lists),
            Self::Checked(result) => write!(f, "Checked({result:?})"),
            Self::Counted => write!(f, "Counted"),
            #[cfg(any(target_os = "linux", target_os = "macos"))]
            Self::Compiled(result) => write!(f, "Compiled({result:?})"),
            #[cfg(any(target_os = "linux", target_os = "macos"))]
            Self::Stale => write!(f, "Stale"),
        }
    }
}

pub struct Built {
    lists: Vec<ListInfo>,
    #[cfg(windows)]
    engine: std::sync::Arc<adblock::Engine>,
    /// Собран только что, а не прочитан из профиля: отметка, с которой его сохранить.
    #[cfg(windows)]
    fresh: Option<String>,
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    rules: webkit::Rules,
    took: Duration,
}

/// Список фильтров, как его показывают настройки.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ListInfo {
    #[serde(skip)]
    pub id: &'static str,
    pub title: &'static str,
    pub version: u64,
    pub modified: String,
    pub downloaded: bool,
}

/// Состояние для настроек и окошка в адресной строке.
#[derive(Debug, Serialize)]
pub struct View<'a> {
    pub enabled: bool,
    pub updates: bool,
    pub cookies: bool,
    pub sites: &'a [String],
    pub lists: &'a [ListInfo],
    /// Когда списки последний раз проверяли (секунды Unix), 0 — ни разу.
    pub checked: u64,
    pub checking: bool,
    pub error: Option<&'a str>,
    /// Заблокировано за всё время.
    pub total: u64,
    /// Движок готов: блокировка уже работает.
    pub ready: bool,
}

/// Что лежит в `state.json`.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Saved {
    checked: u64,
    total: u64,
}

// ---------- горячее состояние: его читают обработчики запросов ----------

/// Нынешняя страница вкладки.
#[derive(Default)]
struct Page {
    /// Вкладка окна инкогнито: в общий счёт компаний не идёт.
    private: bool,
    /// Заблокировано запросов.
    blocked: u32,
    /// Чьих: компания (незнакомая — доменом) → сколько.
    who: HashMap<String, u32>,
}

/// Кого остановили на странице.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Who {
    pub name: String,
    pub n: u32,
}

/// Кто следил за всё время: для настроек.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Watchers {
    pub since: u64,
    pub pages: u64,
    pub blocked: u64,
    pub items: Vec<tally::Watcher>,
}

/// То, что нужно на каждый запрос и в обработчиках webview. Живёт в потоке
/// интерфейса, как и сами обработчики.
#[derive(Default)]
struct Hot {
    enabled: bool,
    ready: bool,
    sites: Vec<String>,
    tabs: HashMap<TabId, Page>,
    total: u64,
    /// Вести счёт компаний.
    stats: bool,
    tally: Tally,
    /// `tally` поменялся, а файл ещё не записан.
    tally_dirty: bool,
    events: Option<EventLoopProxy<UserEvent>>,
    /// Событие `Counted` уже в очереди: второе не нужно.
    pending: bool,
}

thread_local! {
    static HOT: RefCell<Hot> = RefCell::new(Hot::default());
}

/// Движок (или правила WebKit) готов: блокировка работает.
fn mark_ready() {
    HOT.with(|h| h.borrow_mut().ready = true);
}

/// Блокировать сейчас: включено и движок готов.
fn active() -> bool {
    HOT.with(|h| {
        let h = h.borrow();
        h.enabled && h.ready
    })
}

/// На сайте страницы `url` ничего не блокируем: выключено вовсе или для этого сайта.
pub fn site_allowed(url: &str) -> bool {
    HOT.with(|h| {
        let h = h.borrow();
        !h.enabled || crate::tabs::sleep::site_kept(&h.sites, url)
    })
}

/// Заблокировано на странице вкладки.
pub fn blocked(tab: TabId) -> u32 {
    HOT.with(|h| h.borrow().tabs.get(&tab).map_or(0, |p| p.blocked))
}

/// Кого остановили на странице вкладки чаще всех; второе — сколько их всего.
pub fn who(tab: TabId) -> (Vec<Who>, usize) {
    HOT.with(|h| {
        let h = h.borrow();
        let Some(page) = h.tabs.get(&tab) else {
            return (Vec::new(), 0);
        };
        let mut all: Vec<(&String, u32)> = page.who.iter().map(|(name, n)| (name, *n)).collect();
        all.sort_unstable_by(|a, b| (b.1, a.0).cmp(&(a.1, b.0)));
        let top = all
            .iter()
            .take(WHO)
            .map(|(name, n)| Who {
                name: (*name).clone(),
                n: *n,
            })
            .collect();
        (top, all.len())
    })
}

/// Кто следил за всё время.
pub fn watchers() -> Watchers {
    HOT.with(|h| {
        let tally = &h.borrow().tally;
        Watchers {
            since: tally.since,
            pages: tally.pages,
            blocked: tally.blocked,
            items: tally.watchers(),
        }
    })
}

/// Стереть счёт компаний.
pub fn forget_watchers() {
    HOT.with(|h| {
        let mut h = h.borrow_mut();
        h.tally = Tally::default();
        h.tally_dirty = true;
    });
}

/// Чей адрес `url`, остановленный на странице `page`: имя для щита и имя для общего счёта.
fn owner(url: &str, page: &str) -> (String, &'static str) {
    let Some(host) = owners::host(url) else {
        return (tally::OTHERS.to_owned(), tally::OTHERS);
    };
    if let Some(company) = owners::of(host) {
        return (company.to_owned(), company);
    }
    let site = domain::site(host);
    if owners::host(page).is_some_and(|h| domain::site(h) == site) {
        return (site.to_owned(), tally::OWN);
    }
    (site.to_owned(), tally::OTHERS)
}

/// Ещё один запрос вкладки заблокирован: `url` со страницы `page`.
fn count(tab: TabId, url: &str, page: &str) {
    let (name, company) = owner(url, page);
    HOT.with(|h| {
        let mut h = h.borrow_mut();
        let h = &mut *h;
        let page = h.tabs.entry(tab).or_default();
        page.blocked += 1;
        let seen = page.who.entry(name).or_insert(0);
        *seen += 1;
        if h.stats && !page.private {
            h.tally.stopped(company, *seen == 1);
            h.tally_dirty = true;
        }
        h.total += 1;
        notify(h);
    });
}

/// Во вкладке началась новая страница `url`: её счёт — с нуля.
fn reset(tab: TabId, url: &str) {
    HOT.with(|h| {
        let mut h = h.borrow_mut();
        let h = &mut *h;
        let page = h.tabs.entry(tab).or_default();
        let private = page.private;
        let had = page.blocked > 0;
        *page = Page {
            private,
            ..Page::default()
        };
        if h.stats && h.enabled && h.ready && !private && url.starts_with("http") {
            h.tally.page(now());
            h.tally_dirty = true;
        }
        if had {
            notify(h);
        }
    });
}

fn notify(h: &mut Hot) {
    if !h.pending
        && let Some(events) = &h.events
    {
        h.pending = events
            .send_event(UserEvent::Adblock(Event::Counted))
            .is_ok();
    }
}

/// Вкладка закрыта: её счёт больше не нужен.
pub fn forget(tab: TabId) {
    HOT.with(|h| h.borrow_mut().tabs.remove(&tab));
    crate::tabs::shield::reset(tab);
    #[cfg(windows)]
    windows::forget(tab);
}

/// Подключает блокировку к webview вкладки. Звать сразу после сборки, до загрузки.
/// `private` — вкладка окна инкогнито.
pub fn install(webview: &wry::WebView, tab: TabId, private: bool) {
    HOT.with(|h| h.borrow_mut().tabs.entry(tab).or_default().private = private);
    #[cfg(windows)]
    windows::install(webview, tab);
    #[cfg(target_os = "linux")]
    linux::install(webview, tab);
    #[cfg(target_os = "macos")]
    macos::install(webview, tab);
}

// ---------- списки, сборка, обновления: живёт в App ----------

pub struct Manager {
    dir: PathBuf,
    events: EventLoopProxy<UserEvent>,
    updates: bool,
    extra: Extra,
    saved: Saved,
    /// `total` поменялся, а файл ещё не записан.
    dirty: bool,
    lists: Vec<ListInfo>,
    building: bool,
    /// Пока собирали, списки снова поменялись: собрать ещё раз.
    rebuild: bool,
    checking: bool,
    /// Раньше этого времени списки не проверять (после неудачи, при запуске).
    not_before: Instant,
    error: Option<String>,
}

impl Manager {
    /// Читает списки и собирает движок в фоне.
    pub fn start(paths: &Paths, prefs: &Prefs, events: EventLoopProxy<UserEvent>) -> Self {
        let dir = paths.root.join(FOLDER);
        let saved: Saved = crate::storage::read_json(&dir.join(STATE)).unwrap_or_default();
        HOT.with(|h| {
            let mut h = h.borrow_mut();
            h.enabled = prefs.enabled;
            h.sites = prefs.sites.clone();
            h.total = saved.total;
            h.stats = prefs.stats;
            h.tally = crate::storage::read_json(&dir.join(WATCHERS)).unwrap_or_default();
            h.events = Some(events.clone());
        });
        #[cfg(target_os = "linux")]
        linux::prepare(&dir);
        #[cfg(target_os = "macos")]
        macos::prepare(&dir);
        let mut manager = Self {
            dir,
            events,
            updates: prefs.updates,
            extra: prefs.extra(),
            saved,
            dirty: false,
            lists: Vec::new(),
            building: false,
            rebuild: false,
            checking: false,
            not_before: Instant::now() + FIRST_CHECK,
            error: None,
        };
        // Выключена — ни движка, ни списков в памяти: соберутся, когда включат.
        if prefs.enabled {
            manager.load();
        }
        manager
    }

    /// Движок (Linux — правила WebKit) ещё не собран и не собирается.
    fn idle(&self) -> bool {
        !self.building && !HOT.with(|h| h.borrow().ready)
    }

    /// Готовит блокировку: собирает движок или (Linux) читает готовые правила.
    fn load(&mut self) {
        // Linux: правила для тех же списков уже скомпилированы — WebKit их только
        // прочитает, а списки и движок не нужны вовсе.
        #[cfg(any(target_os = "linux", target_os = "macos"))]
        if let Some(lists) = webkit::compiled(&self.dir, self.extra) {
            self.lists = lists;
            self.building = true;
            #[cfg(target_os = "macos")]
            macos::load(self.extra, self.events.clone());
            #[cfg(target_os = "linux")]
            linux::load(self.extra, self.events.clone());
            return;
        }
        self.build();
    }

    fn build(&mut self) {
        if self.building {
            self.rebuild = true;
            return;
        }
        self.building = true;
        let (dir, events) = (self.dir.clone(), self.events.clone());
        let extra = self.extra;
        let spawned = thread::Builder::new()
            .name("adblock".into())
            .spawn(move || {
                #[cfg_attr(not(windows), allow(unused_mut))]
                let mut built = build(&dir, extra);
                // Сначала блокировка, потом запись: ждать диск ей незачем.
                #[cfg(windows)]
                let save = built
                    .fresh
                    .take()
                    .map(|mark| (mark, built.engine.clone(), built.lists.clone()));
                let _ = events.send_event(UserEvent::Adblock(Event::Built(Box::new(built))));
                #[cfg(windows)]
                if let Some((mark, engine, lists)) = save {
                    cache::write(&dir, mark, &engine, &lists);
                }
            });
        if let Err(err) = spawned {
            eprintln!("блокировка рекламы: поток не запустился: {err}");
            self.building = false;
        }
    }

    /// Новые настройки. `true` — включили, выключили или поменяли список сайтов:
    /// открытым страницам нужна перезагрузка (или хотя бы новые правила).
    pub fn set_prefs(&mut self, prefs: &Prefs) -> bool {
        self.updates = prefs.updates;
        let lists_changed = std::mem::replace(&mut self.extra, prefs.extra()) != prefs.extra();
        let changed = HOT.with(|h| {
            let mut h = h.borrow_mut();
            let changed = h.enabled != prefs.enabled || h.sites != prefs.sites;
            h.enabled = prefs.enabled;
            h.sites = prefs.sites.clone();
            h.stats = prefs.stats;
            changed
        });
        if changed {
            #[cfg(target_os = "linux")]
            linux::refresh();
            #[cfg(target_os = "macos")]
            macos::refresh();
        }
        if self.idle() {
            if prefs.enabled {
                self.load();
            }
        } else if lists_changed {
            // Другой набор списков. Собранное прежде работает, пока готовится новое.
            self.build();
        }
        // Выключили — движок больше не нужен: память отдаём.
        #[cfg(windows)]
        if !prefs.enabled && HOT.with(|h| h.borrow().ready) {
            windows::drop_engine();
            HOT.with(|h| h.borrow_mut().ready = false);
        }
        changed
    }

    /// Счётчик в интерфейсе обновлён: следующий заблокированный запрос пришлёт событие.
    pub fn counted(&mut self) {
        HOT.with(|h| {
            let mut h = h.borrow_mut();
            h.pending = false;
            if h.total != self.saved.total {
                self.saved.total = h.total;
                self.dirty = true;
            }
        });
    }

    /// Событие блокировщика. `true` — поменялось то, что видно в настройках.
    pub fn on_event(&mut self, event: Event) -> bool {
        match event {
            Event::Built(built) => {
                eprintln!(
                    "блокировка рекламы: списки готовы за {} мс ({})",
                    built.took.as_millis(),
                    built
                        .lists
                        .iter()
                        .map(|l| format!("{} {}", l.title, l.version))
                        .collect::<Vec<_>>()
                        .join(", ")
                );
                self.lists = built.lists;
                // Пока собирали, блокировку выключили — движок не нужен.
                #[cfg(windows)]
                {
                    self.building = false;
                    if HOT.with(|h| h.borrow().enabled) {
                        windows::set_engine(built.engine);
                        mark_ready();
                    }
                    if std::mem::take(&mut self.rebuild) {
                        self.build();
                    }
                }
                // Linux: сборка закончится, когда WebKit скомпилирует правила (`Compiled`).
                #[cfg(target_os = "linux")]
                linux::compile(built.rules, self.events.clone());
                #[cfg(target_os = "macos")]
                macos::compile(built.rules, self.events.clone());
                true
            }
            Event::Checked(result) => {
                self.checking = false;
                match result {
                    Ok(changed) => {
                        self.error = None;
                        self.saved.checked = now();
                        self.dirty = true;
                        if !changed.is_empty() {
                            eprintln!("блокировка рекламы: новые списки — {}", changed.join(", "));
                            self.build();
                        }
                    }
                    Err(err) => {
                        self.error = Some(err);
                        self.not_before = Instant::now() + RETRY;
                    }
                }
                self.save_if_dirty();
                true
            }
            Event::Counted => {
                self.counted();
                false
            }
            #[cfg(any(target_os = "linux", target_os = "macos"))]
            Event::Compiled(result) => {
                self.building = false;
                if let Err(err) = result {
                    self.error = Some(err);
                }
                if std::mem::take(&mut self.rebuild) {
                    self.build();
                }
                true
            }
            #[cfg(any(target_os = "linux", target_os = "macos"))]
            Event::Stale => {
                self.building = false;
                self.build();
                false
            }
        }
    }

    /// Раз в полминуты: пора ли проверить списки. `true` — проверка началась.
    pub fn tick(&mut self) -> bool {
        self.save_if_dirty();
        let due = now().saturating_sub(self.saved.checked) >= lists::UPDATE_EVERY.as_secs();
        // Блокировка выключена — и списки качать незачем.
        let enabled = HOT.with(|h| h.borrow().enabled);
        if self.updates && enabled && due && Instant::now() >= self.not_before {
            return self.check();
        }
        false
    }

    /// Проверить списки сейчас (кнопка в настройках). `true` — проверка началась.
    pub fn check(&mut self) -> bool {
        if self.checking {
            return false;
        }
        self.checking = true;
        let (dir, events) = (self.dir.clone(), self.events.clone());
        let extra = self.extra;
        let spawned = thread::Builder::new()
            .name("adblock-update".into())
            .spawn(move || {
                let result = lists::update(&dir, extra)
                    .map_err(|err| format!("не вышло скачать списки: {err:#}"));
                let _ = events.send_event(UserEvent::Adblock(Event::Checked(result)));
            });
        if spawned.is_err() {
            self.checking = false;
        }
        self.checking
    }

    pub fn save_if_dirty(&mut self) {
        let total = HOT.with(|h| h.borrow().total);
        if total != self.saved.total {
            self.saved.total = total;
            self.dirty = true;
        }
        let tally = HOT.with(|h| {
            let mut h = h.borrow_mut();
            std::mem::take(&mut h.tally_dirty).then(|| h.tally.clone())
        });
        let state = std::mem::take(&mut self.dirty);
        if !state && tally.is_none() {
            return;
        }
        let result = crate::storage::private_dir(&self.dir)
            .map_err(anyhow::Error::from)
            .and_then(|()| {
                if let Some(tally) = &tally {
                    crate::storage::write_json_later(&self.dir.join(WATCHERS), tally)?;
                }
                if state {
                    crate::storage::write_json_later(&self.dir.join(STATE), &self.saved)?;
                }
                Ok(())
            });
        if let Err(err) = result {
            eprintln!("блокировка рекламы: счётчик не сохранён: {err:#}");
        }
    }

    pub fn view<'a>(&'a self, prefs: &'a Prefs) -> View<'a> {
        let (total, ready) = HOT.with(|h| {
            let h = h.borrow();
            (h.total, h.ready)
        });
        View {
            enabled: prefs.enabled,
            updates: prefs.updates,
            cookies: prefs.cookies,
            sites: &prefs.sites,
            lists: &self.lists,
            checked: self.saved.checked,
            checking: self.checking,
            error: self.error.as_deref(),
            total,
            ready,
        }
    }
}

fn now() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_or(0, |d| d.as_secs())
}

/// Читает списки и собирает из них движок (в фоновом потоке).
fn build(dir: &Path, extra: Extra) -> Built {
    let started = Instant::now();
    domain::install();
    // Эти же списки уже собирали: готовый движок — из профиля.
    #[cfg(windows)]
    let mark = cache::fingerprint(dir, extra);
    #[cfg(windows)]
    if let Some((engine, lists)) = cache::read(dir, &mark) {
        return Built {
            lists,
            engine: std::sync::Arc::new(engine),
            fresh: None,
            took: started.elapsed(),
        };
    }
    let loaded = lists::load(dir, extra);
    let lists = loaded
        .iter()
        .map(|l| ListInfo {
            id: l.id,
            title: l.title,
            version: l.version,
            modified: l.modified.clone(),
            downloaded: l.downloaded,
        })
        .collect::<Vec<ListInfo>>();
    let (mut tracking, mut texts) = (Vec::new(), Vec::new());
    for list in loaded {
        let group = if list.tracking {
            &mut tracking
        } else {
            &mut texts
        };
        group.push(list.text);
    }
    let own = extra.rules();
    if !own.is_empty() {
        tracking.push(own);
    }
    #[cfg(windows)]
    let engine = {
        texts.append(&mut tracking);
        std::sync::Arc::new(engine(texts))
    };
    #[cfg(any(target_os = "linux", target_os = "macos"))]
    let rules = webkit::Rules::build(dir, extra, texts, tracking, &lists);
    Built {
        lists,
        #[cfg(windows)]
        engine,
        #[cfg(windows)]
        fresh: Some(mark),
        #[cfg(any(target_os = "linux", target_os = "macos"))]
        rules,
        took: started.elapsed(),
    }
}

/// Движок из текстов списков.
#[cfg_attr(not(windows), allow(dead_code))]
fn engine(texts: Vec<String>) -> adblock::Engine {
    domain::install();
    let mut set = adblock::lists::FilterSet::new(false);
    for text in texts {
        set.add_filter_list(text, adblock::lists::ParseOptions::default());
    }
    adblock::Engine::new_with_filter_set(set)
}

/// Тип запроса для движка: как его называют правила (`$script`, `$image`…).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(not(windows), allow(dead_code))]
pub enum Kind {
    Frame,
    Script,
    Image,
    Stylesheet,
    Media,
    Xhr,
    Ping,
    Other,
}

impl Kind {
    #[cfg_attr(not(windows), allow(dead_code))]
    fn as_str(self) -> &'static str {
        match self {
            Self::Frame => "sub_frame",
            Self::Script => "script",
            Self::Image => "image",
            Self::Stylesheet => "stylesheet",
            Self::Media => "media",
            Self::Xhr => "xmlhttprequest",
            Self::Ping => "ping",
            Self::Other => "other",
        }
    }
}

/// Блокировать ли запрос `url` со страницы `page`.
#[cfg_attr(not(windows), allow(dead_code))]
fn should_block(engine: &adblock::Engine, url: &str, page: &str, kind: Kind) -> bool {
    match adblock::request::Request::new(url, page, kind.as_str(), "get") {
        Ok(request) => engine.check_network_request(&request).should_block(),
        Err(_) => false,
    }
}

// ---------- косметика: ответы скрипту страницы (cosmetic.js) ----------

/// Больше классов и id за раз не принимаем: страница может прислать что угодно.
const MAX_NAMES: usize = 2000;
const MAX_NAME: usize = 200;
/// Столько последних документов помним (их исключения из общих правил).
const RECENT: usize = 16;

/// Что спрашивает скрипт страницы.
#[derive(Debug, Default, Deserialize)]
#[serde(default)]
#[cfg_attr(not(windows), allow(dead_code))]
struct Ask {
    /// Документ только создан: нужны правила его сайта.
    start: bool,
    /// Классы и id, которых скрипт ещё не спрашивал.
    c: Vec<String>,
    i: Vec<String>,
}

/// Правила сайта документа, которые нужны для общих правил: исключения
/// (`site.ru#@#.ad`) и `$generichide`.
#[cfg_attr(not(windows), allow(dead_code))]
struct Known {
    url: String,
    exceptions: std::collections::HashSet<String>,
    generichide: bool,
}

#[derive(Default)]
#[cfg_attr(not(windows), allow(dead_code))]
struct Cosmetic {
    recent: std::collections::VecDeque<Known>,
}

#[cfg_attr(not(windows), allow(dead_code))]
impl Cosmetic {
    /// Ответ скрипту документа `url` (JSON). `off` — на этом сайте не блокируем.
    /// `None` — отвечать нечего.
    fn answer(
        &mut self,
        engine: &adblock::Engine,
        url: &str,
        off: bool,
        raw: &str,
    ) -> Option<String> {
        let ask: Ask = serde_json::from_str(raw).ok()?;
        if off {
            return Some(r#"{"axab":1,"off":true}"#.into());
        }
        if ask.start {
            let resources = engine.url_cosmetic_resources(url);
            let procedural: Vec<serde_json::Value> = resources
                .procedural_actions
                .iter()
                .filter_map(|p| serde_json::from_str(p).ok())
                .collect();
            let reply = serde_json::json!({
                "axab": 1,
                "s": resources.hide_selectors,
                "p": procedural,
                "g": !resources.generichide,
            });
            self.remember(Known {
                url: url.to_string(),
                exceptions: resources.exceptions,
                generichide: resources.generichide,
            });
            return Some(reply.to_string());
        }
        let names = |list: Vec<String>| -> Vec<String> {
            list.into_iter()
                .filter(|n| !n.is_empty() && n.len() <= MAX_NAME)
                .take(MAX_NAMES)
                .collect()
        };
        let (classes, ids) = (names(ask.c), names(ask.i));
        if classes.is_empty() && ids.is_empty() {
            return None;
        }
        let known = match self.recent.iter().position(|k| k.url == url) {
            Some(i) => self.recent.remove(i)?,
            None => {
                let resources = engine.url_cosmetic_resources(url);
                Known {
                    url: url.to_string(),
                    exceptions: resources.exceptions,
                    generichide: resources.generichide,
                }
            }
        };
        let selectors = if known.generichide {
            Vec::new()
        } else {
            engine.hidden_class_id_selectors(&classes, &ids, &known.exceptions)
        };
        self.remember(known);
        (!selectors.is_empty())
            .then(|| serde_json::json!({ "axab": 1, "s": selectors }).to_string())
    }

    fn remember(&mut self, known: Known) {
        self.recent.retain(|k| k.url != known.url);
        if self.recent.len() >= RECENT {
            self.recent.pop_back();
        }
        self.recent.push_front(known);
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use std::sync::OnceLock;

    use super::*;

    /// Как по умолчанию: все списки, но своих правил нет.
    const LISTS: Extra = Extra {
        recorders: 0,
        beacons: false,
        prompts: false,
        ..Extra::ALL
    };

    /// Движок на встроенных списках — один на все тесты.
    fn real() -> &'static adblock::Engine {
        static ENGINE: OnceLock<adblock::Engine> = OnceLock::new();
        ENGINE.get_or_init(|| {
            let dir = std::env::temp_dir().join("bastion-adblock-no-such-dir");
            let texts = lists::load(&dir, LISTS)
                .into_iter()
                .map(|l| l.text)
                .collect();
            engine(texts)
        })
    }

    #[test]
    fn blocks_ads_from_both_lists() {
        let e = real();
        for (url, page, kind) in [
            (
                "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
                "https://example.com/",
                Kind::Script,
            ),
            (
                "https://securepubads.g.doubleclick.net/tag/js/gpt.js",
                "https://news.example/",
                Kind::Script,
            ),
            (
                "https://an.yandex.ru/system/context.js",
                "https://lenta.ru/",
                Kind::Script,
            ),
            (
                "https://yandex.ru/ads/system/context.js",
                "https://lenta.ru/",
                Kind::Script,
            ),
            (
                "https://ads.adfox.ru/123/getBulk",
                "https://www.rbc.ru/",
                Kind::Xhr,
            ),
            (
                "https://googleads.g.doubleclick.net/pagead/ads?client=1",
                "https://example.com/",
                Kind::Frame,
            ),
            (
                "https://example.com/banners/ad_728x90.gif",
                "https://example.com/",
                Kind::Image,
            ),
        ] {
            assert!(should_block(e, url, page, kind), "{url}");
        }
    }

    #[test]
    fn leaves_ordinary_requests() {
        let e = real();
        for (url, page, kind) in [
            (
                "https://cdn.jsdelivr.net/npm/jquery@3/dist/jquery.min.js",
                "https://example.com/",
                Kind::Script,
            ),
            (
                "https://www.google.com/recaptcha/api.js",
                "https://example.com/",
                Kind::Script,
            ),
            (
                "https://i.ytimg.com/vi/abc/hqdefault.jpg",
                "https://www.youtube.com/",
                Kind::Image,
            ),
            (
                "https://yastatic.net/s3/home-static/_/main.css",
                "https://ya.ru/",
                Kind::Stylesheet,
            ),
            (
                "https://lenta.ru/news/2026/11/27/",
                "https://lenta.ru/",
                Kind::Xhr,
            ),
            (
                "https://github.githubassets.com/assets/app.js",
                "https://github.com/",
                Kind::Script,
            ),
            // Не веб-адрес — движку не по зубам, не блокируем.
            (
                "data:image/png;base64,AAAA",
                "https://example.com/",
                Kind::Image,
            ),
        ] {
            assert!(!should_block(e, url, page, kind), "{url}");
        }
    }

    #[test]
    fn cosmetic_rules_for_sites_and_classes() {
        let e = real();
        // Правила сайта из RuAdList и общие правила (не по классам).
        let lenta = e.url_cosmetic_resources("https://lenta.ru/");
        assert!(!lenta.generichide);
        assert!(lenta.hide_selectors.len() > 100);
        // Общие правила по классам и id.
        let generic = e.hidden_class_id_selectors(
            ["adsbygoogle-box", "SC_TBlock", "content"],
            ["main"],
            &lenta.exceptions,
        );
        assert!(
            generic.iter().any(|s| s == ".adsbygoogle-box"),
            "{generic:?}"
        );
        assert!(generic.iter().any(|s| s == ".SC_TBlock"), "{generic:?}");
        assert!(!generic.iter().any(|s| s == ".content"));
    }

    /// Правила стиля `(селектор, стиль)` из процедурных правил страницы.
    fn styles(e: &adblock::Engine, url: &str) -> Vec<(String, String)> {
        e.url_cosmetic_resources(url)
            .procedural_actions
            .iter()
            .filter_map(|raw| serde_json::from_str::<serde_json::Value>(raw).ok())
            .filter(|p| p["action"]["type"] == "style")
            .filter_map(|p| {
                Some((
                    p["selector"][0]["arg"].as_str()?.to_string(),
                    p["action"]["arg"].as_str()?.to_string(),
                ))
            })
            .collect()
    }

    #[test]
    fn hides_cookie_notices() {
        let e = real();
        // Правила сайта, в том числе русского.
        let hh = e.url_cosmetic_resources("https://hh.ru/");
        assert!(
            hh.hide_selectors
                .contains("#bottom-cookies-policy-informer")
        );
        // Общие правила — по классам и id.
        let generic = e.hidden_class_id_selectors(
            ["cookie-notice", "content"],
            ["onetrust-banner-sdk", "main"],
            &hh.exceptions,
        );
        assert!(
            generic.iter().any(|s| s == "#onetrust-banner-sdk"),
            "{generic:?}"
        );
        assert!(
            !generic.iter().any(|s| s == "#main" || s == ".content"),
            "{generic:?}"
        );
        // Прокрутка, которую сайт выключает под окошком.
        let pubg = styles(e, "https://pubg.com/");
        assert!(
            pubg.iter()
                .any(|(s, css)| s == "body,html" && css.contains("overflow: auto")),
            "{pubg:?}"
        );
        // Согласия за человека не даём: скриптов списка в странице нет.
        assert!(hh.injected_script.is_empty());
        assert!(
            e.url_cosmetic_resources("https://powerball.com/")
                .injected_script
                .is_empty()
        );
    }

    #[test]
    fn cookie_notices_are_optional() {
        let dir = std::env::temp_dir().join("bastion-adblock-no-such-dir");
        let texts = lists::load(&dir, Extra::default())
            .into_iter()
            .map(|l| l.text)
            .collect();
        let e = engine(texts);
        let hh = e.url_cosmetic_resources("https://hh.ru/");
        assert!(
            !hh.hide_selectors
                .contains("#bottom-cookies-policy-informer")
        );
        let generic = e.hidden_class_id_selectors(
            ["adsbygoogle-box"],
            ["onetrust-banner-sdk"],
            &hh.exceptions,
        );
        assert_eq!(generic, [".adsbygoogle-box"]);
    }

    #[test]
    fn answers_page_script() {
        let e = real();
        let mut c = Cosmetic::default();
        let url = "https://lenta.ru/news/1";
        let start: serde_json::Value = serde_json::from_str(
            &c.answer(e, url, false, r#"{"axab":1,"start":true}"#)
                .unwrap(),
        )
        .unwrap();
        assert_eq!(start["g"], true);
        assert!(start["s"].as_array().unwrap().len() > 100);
        let generic = c
            .answer(
                e,
                url,
                false,
                r#"{"axab":1,"c":["adsbygoogle-box","content"],"i":["main"]}"#,
            )
            .unwrap();
        assert!(generic.contains(".adsbygoogle-box"), "{generic}");
        // Нечего скрывать — нечего и отвечать.
        assert_eq!(
            c.answer(e, url, false, r#"{"axab":1,"c":["no-such-class-x1"]}"#),
            None
        );
        assert_eq!(c.answer(e, url, false, r#"{"axab":1}"#), None);
        assert_eq!(c.answer(e, url, false, "не json"), None);
        // Сайт в списке «не блокировать».
        assert_eq!(
            c.answer(e, url, true, r#"{"axab":1,"start":true}"#)
                .as_deref(),
            Some(r#"{"axab":1,"off":true}"#)
        );
        // Мусор от страницы: длинные и пустые имена отбрасываются, документы — не больше RECENT.
        let junk = format!(r#"{{"axab":1,"c":["{}",""]}}"#, "a".repeat(MAX_NAME + 1));
        assert_eq!(c.answer(e, url, false, &junk), None);
        for n in 0..RECENT + 5 {
            let _ = c.answer(
                e,
                &format!("https://s{n}.example/"),
                false,
                r#"{"axab":1,"start":true}"#,
            );
        }
        assert_eq!(c.recent.len(), RECENT);
    }

    #[test]
    fn checks_take_microseconds() {
        let e = real();
        let urls = [
            "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js",
            "https://cdn.example.com/static/app.0123456789.js",
            "https://www.example.com/images/photo.jpg?w=640",
            "https://mc.yandex.ru/watch/123456",
        ];
        // Лучшая из коротких серий: соседние тесты идут в то же время и отнимают процессор,
        // а среднее по всем запросам мерило бы и их.
        let (series, rounds) = (400, 5u32);
        let limit = Duration::from_micros(100);
        let measure = || {
            (0..series)
                .map(|_| {
                    let started = Instant::now();
                    for _ in 0..rounds {
                        for url in urls {
                            let _ = should_block(e, url, "https://news.example.com/", Kind::Script);
                        }
                    }
                    started.elapsed() / (rounds * urls.len() as u32)
                })
                .min()
                .unwrap()
        };
        // Общую машину CI иногда притормаживают вдвое на секунду и дольше: тогда
        // меряем ещё, порог тот же.
        let mut each = measure();
        for _ in 0..5 {
            if each < limit {
                break;
            }
            std::thread::sleep(Duration::from_secs(1));
            each = each.min(measure());
        }
        // В выпуске ~2 мкс; в тестах наш код без оптимизации (движок — с ней,
        // см. Cargo.toml) и машина CI медленнее.
        assert!(each < limit, "{each:?} на запрос");
    }

    #[test]
    fn page_counters() {
        let tab = 9_000_001;
        let page = "https://www.shop.example/a";
        assert_eq!(blocked(tab), 0);
        count(tab, "https://mc.yandex.ru/metrika/tag.js", page);
        count(tab, "https://mc.yandex.ru/watch/1", page);
        count(tab, "https://stats.shop.example/e", page);
        count(tab, "", page);
        assert_eq!(blocked(tab), 4);
        let (top, all) = who(tab);
        assert_eq!((top[0].name.as_str(), top[0].n, all), ("Яндекс", 2, 3));
        reset(tab, page);
        assert_eq!((blocked(tab), who(tab).1), (0, 0));
        count(tab, "https://mc.yandex.ru/watch/1", page);
        forget(tab);
        assert_eq!(blocked(tab), 0);
    }

    #[test]
    fn whose_request() {
        let page = "https://www.shop.example/";
        let of = |url| owner(url, page);
        assert_eq!(
            of("https://www.google-analytics.com/g/collect"),
            ("Google".to_owned(), "Google")
        );
        // Общий счёт не знает ни сайта, где был человек, ни редких чужих доменов.
        assert_eq!(
            of("https://log.shop.example/v1"),
            ("shop.example".to_owned(), tally::OWN)
        );
        assert_eq!(
            of("https://t.rare-tracker.example/"),
            ("rare-tracker.example".to_owned(), tally::OTHERS)
        );
        assert_eq!(of("").1, tally::OTHERS);
    }

    #[test]
    fn watchers_count_pages_but_not_private_windows() {
        let (tab, private) = (9_000_002, 9_000_003);
        HOT.with(|h| {
            let mut h = h.borrow_mut();
            (h.enabled, h.ready, h.stats) = (true, true, true);
            h.tabs.entry(private).or_default().private = true;
        });
        let page = "https://shop.example/";
        for id in [tab, private] {
            reset(id, page);
            reset(id, "about:blank");
            reset(id, page);
            count(id, "https://bat.bing.com/bat.js", page);
            count(id, "https://bat.bing.com/action/0", page);
        }
        let seen = watchers();
        assert_eq!((seen.pages, seen.blocked, seen.items.len()), (2, 2, 1));
        assert_eq!((seen.items[0].n, seen.items[0].pages), (2, 1));
        assert!(seen.since > 0);
        // Выключено — счёта нет, но щит считает.
        HOT.with(|h| h.borrow_mut().stats = false);
        reset(tab, page);
        count(tab, "https://bat.bing.com/bat.js", page);
        assert_eq!((watchers().blocked, blocked(tab)), (2, 1));
        forget_watchers();
        assert_eq!(watchers().items, []);
    }

    #[test]
    fn allowed_sites() {
        HOT.with(|h| {
            let mut h = h.borrow_mut();
            h.enabled = true;
            h.sites = vec!["example.com".into()];
        });
        assert!(site_allowed("https://www.example.com/page"));
        assert!(site_allowed("https://example.com/"));
        assert!(!site_allowed("https://notexample.com/"));
        assert!(!site_allowed("https://lenta.ru/"));
        HOT.with(|h| h.borrow_mut().enabled = false);
        assert!(site_allowed("https://lenta.ru/"));
    }
}
