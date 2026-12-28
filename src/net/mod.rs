//! Прокси для всех вкладок и панели ИИ — кнопкой на панели: бесплатный WARP
//! от Cloudflare, который Bastion ставит и держит сам (см. [`warp`]).
//!
//! Первое нажатие: человек соглашается с условиями Cloudflare в окошке кнопки,
//! Bastion скачивает `usque`, регистрирует WARP и один раз перезапускается. Дальше
//! кнопка включает и выключает прокси сразу: движок ходит через свой релей на
//! 127.0.0.1 (см. [`relay`]), а тот ведёт соединения напрямую или в WARP.
//!
//! Релей поднимается, только если WARP уже поставлен: до первого нажатия движок
//! ходит напрямую, как раньше, и релея нет вовсе. Прокси движку WebView2 на ходу
//! не подсунуть — поэтому и нужен тот единственный перезапуск.
//!
//! Вместо WARP можно выбрать свой прокси («Настройки → Прокси»): например, свой
//! `usque socks` на `socks5://127.0.0.1:18080`. Кнопка включает и выключает его так же.
//! `BASTION_PROXY=socks5://…` подставляет свой прокси на один запуск — для проверок.
//!
//! Локальная сеть и сам компьютер (`localhost`, 192.168.…, 10.…) идут мимо прокси,
//! как у WARP: роутер и домашний сервер открываются и с включённым прокси.

pub mod address;
pub mod dpi;
mod peer;
pub mod relay;
pub mod tor;
pub mod tor_control;
pub mod warp;

use std::{
    net::{Ipv4Addr, SocketAddr},
    path::{Path, PathBuf},
    sync::{
        Arc, Mutex, OnceLock, PoisonError,
        atomic::{AtomicBool, Ordering},
    },
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use tao::event_loop::EventLoopProxy;

pub use relay::Health;
use relay::{Relay, Route, Upstream};
use tor_control::{Change, Hop};
pub use warp::{Step, Tunnel};

use crate::events::UserEvent;

/// Включён ли режим Tor в этом запуске. Решается до первого webview и до выхода не
/// меняется: включили или выключили — Bastion перезапускается.
static TOR: OnceLock<bool> = OnceLock::new();

pub fn tor_on() -> bool {
    TOR.get().copied().unwrap_or(false)
}

/// Адрес релея, с которым запущен движок; `None` — движок ходит напрямую.
/// Задаётся один раз, до первого webview: у всех webview профиля он обязан
/// совпадать (WebView2 не создаст webview с другим `--proxy-server`).
static ENGINE: OnceLock<Option<SocketAddr>> = OnceLock::new();

/// Релей, через который ходит движок (SOCKS5), — для аргументов WebView2 и WebKitGTK.
pub fn engine_proxy() -> Option<SocketAddr> {
    ENGINE.get().copied().flatten()
}

/// Загрузки Bastion (расширения из магазинов) и вопросы помощника к ИИ идут той же
/// дорогой, что и вкладки:
/// через релей движка, а он — напрямую или в WARP/свой прокси, как сейчас стоит
/// кнопка. Иначе страница магазина открывается через WARP, а сам пакет curl
/// пытается взять напрямую — и там, где магазин доступен только через прокси,
/// «Установить в Bastion» не работает. `socks5h`: имя сайта разрешает релей, как
/// у вкладок. Релея нет — curl идёт напрямую, как раньше.
pub fn route_curl(cmd: &mut std::process::Command) {
    if let Some(relay) = engine_proxy() {
        cmd.arg("--proxy").arg(format!("socks5h://{relay}"));
    }
}

/// Режим Tor: все запросы самого Bastion (подсказки, перевод, списки фильтров,
/// обновления) — через Tor, как и вкладки. Звать там, где создаётся curl. До запуска
/// релея сюда приходит только установка WebView2, без которого окна не будет вовсе.
pub fn guard_curl(cmd: &mut std::process::Command) {
    if tor_on() {
        route_curl(cmd);
    }
}

/// Порт, который никто не слушает: соединение не откроется вовсе. Для режима Tor,
/// когда релей не поднялся: движок без `--proxy-server` пошёл бы напрямую.
const NOWHERE: SocketAddr = SocketAddr::new(std::net::IpAddr::V4(Ipv4Addr::LOCALHOST), 9);

/// Мимо прокси: сам компьютер и локальные сети (как в WARP), включая CGNAT
/// (Tailscale). Chromium и GLib понимают одинаковую запись.
const BYPASS: &[&str] = &[
    "localhost",
    "*.localhost",
    "*.local",
    "127.0.0.0/8",
    "::1",
    "10.0.0.0/8",
    "172.16.0.0/12",
    "192.168.0.0/16",
    "169.254.0.0/16",
    "100.64.0.0/10",
    "fc00::/7",
    "fe80::/10",
];

/// В режиме Tor мимо идёт только сам компьютер: сайт не должен узнать о домашней сети,
/// а имя вроде `router` — уйти в системный DNS.
const BYPASS_TOR: &[&str] = &["localhost", "*.localhost", "127.0.0.0/8", "::1"];

/// Что ещё нужно движку, чтобы ничего не ушло мимо Tor:
/// - имена сайтов не разрешает сам, даже заранее: их спрашивает Tor;
/// - WebRTC не шлёт UDP в обход прокси (а сам `RTCPeerConnection` убирает [`NO_WEBRTC`]);
/// - QUIC — это UDP, Tor его не носит.
const TOR_ARGS: &str = "--host-resolver-rules=\"MAP * ~NOTFOUND , EXCLUDE localhost , EXCLUDE *.localhost , EXCLUDE 127.0.0.1\" \
     --force-webrtc-ip-handling-policy=disable_non_proxied_udp \
     --webrtc-ip-handling-policy=disable_non_proxied_udp --disable-quic";

/// Режим Tor: страницам не достаётся WebRTC — он узнаёт настоящий адрес компьютера.
pub const NO_WEBRTC: &str = "for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', \
     'RTCDataChannel', 'RTCIceTransport']) { try { delete window[k]; } catch {} }";

/// Аргументы WebView2 для прокси движка: релей и обход локальной сети.
/// `<local>` — имена без точки (`router`, `nas`).
pub fn browser_args() -> Option<String> {
    let relay = engine_proxy()?;
    if tor_on() {
        return Some(format!(
            "--proxy-server=socks5://{relay} --proxy-bypass-list={} {TOR_ARGS}",
            BYPASS_TOR.join(";")
        ));
    }
    Some(format!(
        "--proxy-server=socks5://{relay} --proxy-bypass-list=<local>;{}",
        BYPASS.join(";")
    ))
}

/// WebKitGTK: прокси ставится на окружение один раз, для всех его webview, — через
/// первый webview (интерфейс), до первой вкладки. wry умеет только без списка
/// исключений, а без него и localhost ушёл бы в прокси.
#[cfg(target_os = "linux")]
pub fn apply_to(webview: &wry::WebView) {
    use webkit2gtk::{
        NetworkProxyMode, NetworkProxySettings, WebContextExt as _, WebViewExt as _,
        WebsiteDataManagerExt as _,
    };
    use wry::WebViewExtUnix as _;
    let Some(relay) = engine_proxy() else { return };
    let uri = format!("socks5://{relay}");
    let Some(context) = webview.webview().context() else {
        return;
    };
    if let Some(manager) = context.website_data_manager() {
        let mut settings = NetworkProxySettings::new(
            Some(uri.as_str()),
            if tor_on() { BYPASS_TOR } else { BYPASS },
        );
        manager.set_network_proxy_settings(NetworkProxyMode::Custom, Some(&mut settings));
    }
}

/// WebKit на Mac: прокси ставится на хранилище данных webview, до первого запроса. Обход
/// прокси движок понимает только по именам, поэтому адреса домашней сети решает релей.
#[cfg(target_os = "macos")]
pub fn apply_to(webview: &wry::WebView) {
    use std::{ffi::CString, os::raw::c_char};

    use objc2::{rc::Retained, runtime::NSObject};
    use objc2_foundation::{NSArray, NSObjectNSKeyValueCoding, ns_string};

    #[link(name = "Network", kind = "framework")]
    unsafe extern "C" {
        fn nw_endpoint_create_host(host: *const c_char, port: *const c_char) -> *mut NSObject;
        fn nw_proxy_config_create_socksv5(endpoint: *mut NSObject) -> *mut NSObject;
        fn nw_proxy_config_set_failover_allowed(config: *mut NSObject, allowed: bool);
        fn nw_proxy_config_add_excluded_domain(config: *mut NSObject, domain: *const c_char);
    }

    let Some(relay) = engine_proxy() else { return };
    let (Ok(host), Ok(port)) = (
        CString::new(relay.ip().to_string()),
        CString::new(relay.port().to_string()),
    ) else {
        return;
    };
    let store = crate::mac::data_store(&crate::mac::raw(webview));
    // SAFETY: функции Network.framework (macOS 14) возвращают свои ссылки на объекты
    // Objective-C; строки живы на время вызовов, вызов в главном потоке.
    unsafe {
        let endpoint = Retained::from_raw(nw_endpoint_create_host(host.as_ptr(), port.as_ptr()));
        let config = endpoint.and_then(|endpoint| {
            Retained::from_raw(nw_proxy_config_create_socksv5(
                Retained::as_ptr(&endpoint).cast_mut(),
            ))
        });
        let Some(config) = config else {
            eprintln!("прокси не встал: система не приняла адрес релея");
            return;
        };
        let raw = Retained::as_ptr(&config).cast_mut();
        // Релей не отвечает — страница не открывается, а не идёт мимо прокси.
        nw_proxy_config_set_failover_allowed(raw, false);
        nw_proxy_config_add_excluded_domain(raw, c"localhost".as_ptr());
        nw_proxy_config_add_excluded_domain(raw, c"127.0.0.1".as_ptr());
        if !tor_on() {
            nw_proxy_config_add_excluded_domain(raw, c"local".as_ptr());
        }
        store.setValue_forKey(
            Some(&NSArray::from_retained_slice(&[config])),
            ns_string!("proxyConfigurations"),
        );
    }
}

/// События WARP из фоновых потоков.
#[derive(Debug)]
pub enum WarpEvent {
    Step(Step),
    Installed(Result<(), String>),
    /// Туннель запуска `run` подключился или отвалился.
    Tunnel {
        run: u64,
        tunnel: Tunnel,
    },
    /// Режим Tor: что с Tor запуска `run`.
    Tor {
        run: u64,
        event: tor::Event,
    },
}

/// Через что идут вкладки, когда прокси включён («Настройки → Прокси»).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Встроенный WARP (и он же, если в файле настроек непонятное значение).
    #[default]
    Warp,
    /// Свой прокси по адресу.
    Custom,
}

/// Выбор из настроек.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Choice {
    pub mode: Mode,
    /// Адрес своего прокси (проверенный).
    pub custom: String,
    /// IPv6 внутри туннеля WARP.
    pub ipv6: bool,
    /// Домены, которые идут напрямую, мимо прокси.
    pub bypass: Vec<String>,
    /// Режим Tor: как подключаться к Tor и свои мосты.
    pub tor_on: bool,
    pub tor: tor::Mode,
    /// Цепочка прервалась — не строить новую, пока человек не попросит.
    pub tor_stop: bool,
    pub tor_bridges: String,
}

/// Откуда прокси.
enum Source {
    /// WARP ещё не поставлен: первое нажатие кнопки его ставит.
    Absent,
    /// Выбран свой прокси, но адреса нет.
    Unset,
    /// Свой WARP.
    Warp,
    /// Режим Tor: только Tor, всегда включён.
    Tor,
    /// Свой прокси: из настроек или из `BASTION_PROXY` (`env`, на этот запуск).
    Custom {
        addr: String,
        route: Route,
        env: bool,
    },
}

impl Source {
    /// Нужен ли движку релей.
    fn relayed(&self) -> bool {
        matches!(self, Self::Warp | Self::Tor | Self::Custom { .. })
    }
}

/// Что сделали с новым выбором в настройках.
#[derive(Debug, PartialEq, Eq)]
pub enum Reconf {
    Applied,
    /// Движок запущен без релея: Bastion перезапускается.
    Restart,
}

/// Установка WARP.
enum Setup {
    Idle,
    Running(Step),
    /// Нажали «Отменить»: ждём, пока поток установки уберёт за собой.
    Stopping,
    Failed(String),
}

/// Что делать после нажатия кнопки.
#[derive(Debug, PartialEq, Eq)]
pub enum Toggle {
    Changed,
    Same,
    /// WARP ещё не поставлен — окошко кнопки предложит поставить.
    NeedsSetup,
    /// Релей не поднялся при запуске — поможет только перезапуск.
    NeedsRestart,
}

/// Что делать после события WARP.
#[derive(Debug, PartialEq, Eq)]
pub enum After {
    Nothing,
    /// Только обновить кнопку.
    Show,
    /// WARP поставлен и сразу включён.
    Ready,
    /// WARP поставлен, но движок запущен без релея: Bastion перезапускается.
    Restart,
    /// Туннель отвалился, хотя работал.
    Lost,
    /// Tor подключился. `waited` — так долго, что открытые страницы успели сдаться.
    TorUp {
        waited: bool,
    },
    /// Цепочка прервалась, соединения разорваны. `halted` — новой ждать команды.
    ChainBroken {
        halted: bool,
    },
}

const STARTING_TOR: tor::Status = tor::Status::Connecting {
    way: tor::Way::Direct,
    percent: 0,
};
/// Столько движок ждёт ответа прокси; дольше — показывает ошибку вместо страницы.
const PAGE_PATIENCE: Duration = Duration::from_secs(25);

/// Прокси вкладок: откуда он, включён ли, релей движка и запущенный WARP.
pub struct TabProxy {
    root: PathBuf,
    events: EventLoopProxy<UserEvent>,
    relay: Option<Relay>,
    source: Source,
    on: bool,
    sidecar: Option<warp::Sidecar>,
    /// Номер запуска `usque`: события прежних запусков не считаются.
    run: u64,
    tunnel: Tunnel,
    setup: Setup,
    /// «Отменить» в окошке: поток установки видит флаг и выходит.
    cancel: Arc<AtomicBool>,
    /// WARP поставлен, Bastion вот-вот перезапустится.
    restarting: bool,
    /// IPv6 внутри туннеля WARP.
    ipv6: bool,
    tor: Option<tor::Sidecar>,
    tor_choice: (tor::Mode, String),
    tor_status: tor::Status,
    /// Пароль SOCKS5 у Tor: новый — новая цепочка.
    circuit: String,
    /// Узлы цепочки, по которой идут страницы.
    chain: Option<Vec<Hop>>,
    tor_stop: bool,
    /// Цепочка прервалась, и человек ещё не разрешил новую: страницы стоят.
    halted: bool,
    /// С какого времени Tor подключается.
    since: Instant,
}

/// Состояние для кнопки и её окошка.
#[derive(Debug, Serialize)]
pub struct View<'a> {
    /// Прокси готов: кнопка просто включает и выключает его.
    pub ready: bool,
    pub on: bool,
    /// `absent`, `installing`, `failed`, `restarting`, `restart`, `off`, `connecting`,
    /// `up`, `down` или `broken` (цепочка Tor прервалась, ждём человека).
    pub state: &'static str,
    /// Шаг установки: `download`, `search`, `register` или `cancel` (отменяют).
    pub step: Option<&'static str>,
    /// Что пошло не так при установке.
    pub error: Option<&'a str>,
    /// `warp`, `custom` или `tor`.
    pub kind: &'static str,
    /// Адрес своего прокси.
    pub addr: &'a str,
    /// Свой прокси задан переменной `BASTION_PROXY`: настройки на этот запуск не действуют.
    pub env: bool,
    /// Под эту систему есть WARP.
    pub supported: bool,
    /// Режим Tor: путь (`direct`, `snowflake`, `obfs4`, `custom`) и готовность в процентах.
    pub way: Option<tor::Way>,
    pub percent: u8,
    /// Цепочка Tor от компьютера к сайту; `None` — ещё не построена.
    pub chain: Option<&'a [Hop]>,
}

fn send(events: &EventLoopProxy<UserEvent>, event: WarpEvent) {
    let _ = events.send_event(UserEvent::Warp(event));
}

impl TabProxy {
    /// До первого webview: решает, с каким прокси запустится движок.
    pub fn start(
        root: &Path,
        saved_on: bool,
        choice: &Choice,
        events: &EventLoopProxy<UserEvent>,
    ) -> Self {
        let _ = TOR.set(choice.tor_on);
        let env = std::env::var("BASTION_PROXY")
            .ok()
            .filter(|_| !tor_on())
            .map(|raw| raw.trim().to_string())
            .filter(|raw| !raw.is_empty())
            .and_then(|raw| match address::parse(&raw) {
                Ok(Some(route)) => Some(Source::Custom {
                    addr: raw,
                    route,
                    env: true,
                }),
                _ => {
                    eprintln!("BASTION_PROXY не подошёл ({raw}) — берём настройки");
                    None
                }
            });
        let (source, on) = match env {
            Some(env) => (env, true),
            None => {
                let source = Self::source_for(root, choice);
                let on = tor_on() || (saved_on && source.relayed());
                (source, on)
            }
        };
        let relay = if source.relayed() {
            let events = Mutex::new(events.clone());
            let notify = move |health| {
                let events = events.lock().unwrap_or_else(PoisonError::into_inner);
                let _ = events.send_event(UserEvent::Proxy(health));
            };
            let first = if tor_on() { Route::Hold } else { Route::Direct };
            match Relay::start(first, notify) {
                Ok(relay) => {
                    relay.set_bypass(choice.bypass.clone());
                    Some(relay)
                }
                Err(err) => {
                    eprintln!("прокси: релей не запустился, вкладки идут напрямую: {err}");
                    None
                }
            }
        } else {
            None
        };
        let _ = ENGINE.set(match &relay {
            Some(relay) => Some(relay.addr()),
            None => tor_on().then_some(NOWHERE),
        });
        let mut proxy = Self {
            root: root.to_path_buf(),
            events: events.clone(),
            relay,
            source,
            on,
            sidecar: None,
            run: 0,
            tunnel: Tunnel::Connecting,
            setup: Setup::Idle,
            cancel: Arc::new(AtomicBool::new(false)),
            restarting: false,
            ipv6: choice.ipv6,
            tor: None,
            tor_choice: (choice.tor, choice.tor_bridges.clone()),
            tor_status: STARTING_TOR,
            circuit: tor::circuit().unwrap_or_default(),
            chain: None,
            tor_stop: choice.tor_stop,
            halted: false,
            since: Instant::now(),
        };
        proxy.engage();
        proxy
    }

    fn source_for(root: &Path, choice: &Choice) -> Source {
        if tor_on() {
            return Source::Tor;
        }
        match choice.mode {
            Mode::Warp if warp::installed(root) => Source::Warp,
            Mode::Warp => Source::Absent,
            Mode::Custom => match address::parse(&choice.custom) {
                Ok(Some(route)) => Source::Custom {
                    addr: choice.custom.clone(),
                    route,
                    env: false,
                },
                _ => Source::Unset,
            },
        }
    }

    /// Новый выбор в «Настройки → Прокси». `on` — включён ли прокси по настройкам.
    pub fn reconfigure(&mut self, choice: &Choice, on: bool) -> Reconf {
        self.tor_stop = choice.tor_stop;
        if matches!(self.source, Source::Tor) {
            let tor = (choice.tor, choice.tor_bridges.clone());
            if self.tor_choice != tor {
                self.tor_choice = tor;
                self.restart_tor();
            }
            return Reconf::Applied;
        }
        if matches!(self.source, Source::Custom { env: true, .. }) {
            if let Some(relay) = &self.relay {
                relay.set_bypass(choice.bypass.clone());
            }
            return Reconf::Applied;
        }
        if self.ipv6 != choice.ipv6 {
            self.ipv6 = choice.ipv6;
            // Запущенный WARP поднимется заново с новым IPv6.
            self.sidecar = None;
        }
        let source = Self::source_for(&self.root, choice);
        if source.relayed() && self.relay.is_none() {
            self.source = source;
            self.on = on;
            self.restarting = true;
            return Reconf::Restart;
        }
        self.on = on && source.relayed();
        self.source = source;
        if let Some(relay) = &self.relay {
            relay.set_bypass(choice.bypass.clone());
        }
        self.engage();
        Reconf::Applied
    }

    /// Трафик сейчас идёт через прокси.
    pub fn active(&self) -> bool {
        self.on && self.relay.is_some() && self.source.relayed()
    }

    /// Свой прокси (из настроек или `BASTION_PROXY`).
    pub fn is_custom(&self) -> bool {
        matches!(self.source, Source::Custom { .. })
    }

    /// Прокси из `BASTION_PROXY`: его «включён» не сохраняется.
    pub fn is_env(&self) -> bool {
        matches!(self.source, Source::Custom { env: true, .. })
    }

    /// Куда идут вкладки — для сообщений.
    pub fn target(&self) -> &str {
        match &self.source {
            Source::Custom { addr, .. } => addr,
            Source::Tor => "Tor",
            _ => "Cloudflare WARP",
        }
    }

    /// Нажатие кнопки.
    pub fn set_on(&mut self, on: bool) -> Toggle {
        // В режиме Tor выключать нечего: без Tor он не ходит никуда.
        if matches!(self.source, Source::Tor) {
            return Toggle::Same;
        }
        if matches!(self.source, Source::Absent | Source::Unset) {
            return if on { Toggle::NeedsSetup } else { Toggle::Same };
        }
        if self.relay.is_none() {
            return Toggle::NeedsRestart;
        }
        if self.on == on {
            return Toggle::Same;
        }
        self.on = on;
        self.engage();
        Toggle::Changed
    }

    /// Ведёт релей туда, куда сейчас нужно, и держит WARP запущенным, только пока он нужен.
    fn engage(&mut self) {
        if matches!(self.source, Source::Tor) {
            if self.tor.is_none() {
                self.restart_tor();
            }
            return;
        }
        let Some(relay) = &self.relay else { return };
        let route = match (&self.source, self.on) {
            (Source::Custom { route, .. }, true) => route.clone(),
            (Source::Warp, true) => {
                if self.sidecar.is_none() {
                    self.run += 1;
                    self.tunnel = Tunnel::Connecting;
                    let (events, run) = (Mutex::new(self.events.clone()), self.run);
                    let notify = move |tunnel| {
                        let events = events.lock().unwrap_or_else(PoisonError::into_inner);
                        send(&events, WarpEvent::Tunnel { run, tunnel });
                    };
                    match warp::Sidecar::start(&self.root, self.ipv6, notify) {
                        Ok(sidecar) => self.sidecar = Some(sidecar),
                        Err(err) => {
                            eprintln!("warp: не запустился: {err}");
                            self.tunnel = Tunnel::Down;
                        }
                    }
                }
                match &self.sidecar {
                    Some(sidecar) => Route::Socks5(sidecar.upstream()),
                    // Включено, но WARP не поднялся: соединения не идут никуда, а не мимо.
                    None => Route::Socks5(Upstream {
                        host: Ipv4Addr::LOCALHOST.to_string(),
                        port: 9,
                        auth: None,
                    }),
                }
            }
            _ => Route::Direct,
        };
        relay.set_route(route);
        if !self.on || !matches!(self.source, Source::Warp) {
            // Выключили — WARP останавливается: фоном в Cloudflare ничего не уходит.
            self.sidecar = None;
        }
        if self.on && self.is_custom() {
            relay.check();
        }
    }

    /// Запускает Tor (заново — с нынешними настройками). Пока он не подключился,
    /// соединения ждут.
    fn restart_tor(&mut self) {
        let Some(relay) = &self.relay else {
            self.tor_status = tor::Status::Down {
                error: "Не удалось открыть локальный порт. Перезапустите Bastion.".into(),
            };
            return;
        };
        relay.set_route(Route::Hold);
        // Прежний tor держит папку данных: сначала он уходит.
        self.tor = None;
        self.run += 1;
        self.since = Instant::now();
        self.tor_status = STARTING_TOR;
        self.chain = None;
        self.halted = false;
        let (events, run) = (self.events.clone(), self.run);
        let notify = move |event| send(&events, WarpEvent::Tor { run, event });
        let bridges = tor::parse_bridges(&self.tor_choice.1).unwrap_or_default();
        match tor::Sidecar::start(&self.root, self.tor_choice.0, bridges, notify) {
            Ok(tor) => self.tor = Some(tor),
            Err(err) => {
                self.tor_status = tor::Status::Down {
                    error: format!("Tor не запустился: {err}"),
                };
            }
        }
    }

    fn tor_route(&self) -> Route {
        match &self.tor_status {
            _ if self.halted => Route::Hold,
            tor::Status::Up { socks, .. } => Route::Tor(Upstream {
                host: socks.ip().to_string(),
                port: socks.port(),
                auth: Some(("bastion".into(), self.circuit.clone())),
            }),
            _ => Route::Hold,
        }
    }

    /// «Новая цепочка»: соединения рвутся, следующие Tor поведёт через другие узлы.
    /// `false` — Tor ещё не подключён.
    pub fn new_circuit(&mut self) -> bool {
        let (Some(circuit), tor::Status::Up { .. }) = (tor::circuit(), &self.tor_status) else {
            return false;
        };
        self.circuit = circuit;
        self.chain = None;
        self.halted = false;
        if let Some(relay) = &self.relay {
            relay.set_route(self.tor_route());
        }
        true
    }

    /// Новость о цепочке. О прежних (после «Новой цепочки») молчим.
    fn on_chain(&mut self, change: Change) -> After {
        match change {
            Change::Built { key, hops } if key == self.circuit => {
                // Адресов в журнал не пишем: его прикладывают к сообщениям о проблемах.
                tor::note(&format!(
                    "цепочка из {} узлов, адреса у {}, страны у {}",
                    hops.len(),
                    hops.iter().filter(|h| h.ip.is_some()).count(),
                    hops.iter().filter(|h| h.country.is_some()).count()
                ));
                self.chain = Some(hops);
                After::Show
            }
            Change::Gone { key } if key == self.circuit => {
                self.chain = None;
                After::Show
            }
            Change::Broken { key, reason } if key == self.circuit => {
                tor::note(&format!(
                    "цепочка прервалась ({reason}), соединения разорваны"
                ));
                // Новый пароль: ни одно соединение не продолжит прежнюю цепочку.
                self.new_circuit();
                self.halted = self.tor_stop;
                if let Some(relay) = &self.relay {
                    relay.set_route(self.tor_route());
                }
                After::ChainBroken {
                    halted: self.halted,
                }
            }
            _ => After::Nothing,
        }
    }

    fn on_tor(&mut self, status: tor::Status) -> After {
        let was_up = matches!(self.tor_status, tor::Status::Up { .. });
        let up = matches!(status, tor::Status::Up { .. });
        if was_up && !up {
            self.since = Instant::now();
            self.chain = None;
            self.halted = self.tor_stop;
        }
        self.tor_status = status;
        if let Some(relay) = &self.relay {
            relay.set_route(self.tor_route());
        }
        if up {
            After::TorUp {
                waited: self.since.elapsed() > PAGE_PATIENCE,
            }
        } else if was_up {
            After::Lost
        } else {
            After::Show
        }
    }

    /// «Скопировать журнал WARP»: сводка и строки WARP из журнала.
    pub fn warp_log(&self) -> String {
        if tor_on() {
            return tor::log_text();
        }
        warp::log_text(&self.root, self.ipv6, self.view().state)
    }

    /// Журнал WARP для «Сообщить о проблеме»: если WARP включён сейчас, не поставился
    /// в этом запуске или его включали за последние дни. Иначе — `None`.
    pub fn warp_report(&self) -> Option<String> {
        let now = (matches!(self.source, Source::Warp) && self.on)
            || matches!(self.setup, Setup::Failed(_));
        warp::report_text(&self.root, self.ipv6, self.view().state, now)
    }

    /// Окошко кнопки: «Включить» — поставить WARP.
    pub fn begin_setup(&mut self) {
        if !matches!(self.source, Source::Absent)
            || matches!(self.setup, Setup::Running(_) | Setup::Stopping)
        {
            return;
        }
        if !warp::supported() {
            self.setup =
                Setup::Failed("WARP есть только для Windows, Linux и macOS на x64 и ARM64".into());
            return;
        }
        self.setup = Setup::Running(Step::Download);
        // У каждой установки свой флаг: отмена прежней не задевает новую.
        self.cancel = Arc::new(AtomicBool::new(false));
        let cancel = Arc::clone(&self.cancel);
        let (root, events) = (self.root.clone(), self.events.clone());
        let spawned = std::thread::Builder::new()
            .name("bastion-warp-setup".into())
            .spawn(move || {
                let step = |step| send(&events, WarpEvent::Step(step));
                let result = warp::install(&root, &step, &cancel);
                match &result {
                    Err(err) if err == warp::CANCELLED => eprintln!("warp: установка отменена"),
                    Err(err) => eprintln!("warp: не поставлен: {err}"),
                    Ok(()) => {}
                }
                send(&events, WarpEvent::Installed(result));
            });
        if let Err(err) = spawned {
            self.setup = Setup::Failed(format!("не удалось начать: {err}"));
        }
    }

    /// Окошко кнопки: «Отменить» установку.
    pub fn cancel_setup(&mut self) {
        if matches!(self.setup, Setup::Running(_)) {
            self.cancel.store(true, Ordering::SeqCst);
            self.setup = Setup::Stopping;
        }
    }

    pub fn on_warp(&mut self, event: WarpEvent) -> After {
        match event {
            WarpEvent::Tor { run, .. } if run != self.run => After::Nothing,
            WarpEvent::Tor { event, .. } => match event {
                tor::Event::Status(status) => self.on_tor(status),
                tor::Event::Chain(change) => self.on_chain(change),
            },
            WarpEvent::Step(step) => {
                if matches!(self.setup, Setup::Running(_)) {
                    self.setup = Setup::Running(step);
                }
                After::Show
            }
            WarpEvent::Installed(Err(err)) => {
                // Отменили — окошко возвращается к «Включить WARP», без ошибки.
                self.setup = if err == warp::CANCELLED || matches!(self.setup, Setup::Stopping) {
                    Setup::Idle
                } else {
                    Setup::Failed(err)
                };
                After::Show
            }
            WarpEvent::Installed(Ok(())) => {
                self.setup = Setup::Idle;
                if !matches!(self.source, Source::Absent) {
                    return After::Show;
                }
                self.source = Source::Warp;
                self.on = true;
                if self.relay.is_none() {
                    self.restarting = true;
                    return After::Restart;
                }
                self.engage();
                After::Ready
            }
            WarpEvent::Tunnel { run, tunnel } => {
                if run != self.run || self.sidecar.is_none() {
                    return After::Nothing;
                }
                let was = std::mem::replace(&mut self.tunnel, tunnel);
                if was == Tunnel::Up && tunnel == Tunnel::Down {
                    After::Lost
                } else if was == tunnel {
                    After::Nothing
                } else {
                    After::Show
                }
            }
        }
    }

    pub fn view(&self) -> View<'_> {
        let health = self.relay.as_ref().map(Relay::health);
        let state = match (&self.source, &self.setup) {
            _ if self.restarting => "restarting",
            (Source::Tor, _) if self.halted => "broken",
            (Source::Tor, _) => match &self.tor_status {
                tor::Status::Up { .. } => "up",
                tor::Status::Connecting { .. } => "connecting",
                tor::Status::Down { .. } => "down",
            },
            (Source::Unset, _) => "unset",
            (Source::Absent, Setup::Running(_) | Setup::Stopping) => "installing",
            (Source::Absent, Setup::Failed(_)) => "failed",
            (Source::Absent, Setup::Idle) => "absent",
            _ if self.relay.is_none() => "restart",
            _ if !self.on => "off",
            (Source::Custom { .. }, _) => match health {
                Some(Health::Up) => "up",
                Some(Health::Down) => "down",
                _ => "connecting",
            },
            _ => match (self.tunnel, health) {
                (Tunnel::Down, _) | (_, Some(Health::Down)) => "down",
                (Tunnel::Up, _) => "up",
                _ => "connecting",
            },
        };
        let (step, error) = match &self.setup {
            Setup::Running(Step::Download) => (Some("download"), None),
            Setup::Running(Step::Search) => (Some("search"), None),
            Setup::Running(Step::Register) => (Some("register"), None),
            Setup::Stopping => (Some("cancel"), None),
            Setup::Failed(err) => (None, Some(err.as_str())),
            Setup::Idle => (None, None),
        };
        let (way, percent, error) = match (&self.source, &self.tor_status) {
            (Source::Tor, tor::Status::Connecting { way, percent }) => (Some(*way), *percent, None),
            (Source::Tor, tor::Status::Up { way, .. }) => (Some(*way), 100, None),
            (Source::Tor, tor::Status::Down { error }) => (None, 0, Some(error.as_str())),
            _ => (None, 0, error),
        };
        let (kind, addr, env) = match &self.source {
            Source::Custom { addr, env, .. } => ("custom", addr.as_str(), *env),
            Source::Unset => ("custom", "", false),
            Source::Tor => ("tor", "", false),
            _ => ("warp", "", false),
        };
        View {
            ready: self.source.relayed() && self.relay.is_some(),
            on: self.on,
            state,
            step,
            error,
            kind,
            addr,
            env,
            supported: warp::supported() || self.is_custom(),
            way,
            percent,
            chain: self.chain.as_deref(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bypass_list_is_one_token() {
        // В аргументах WebView2 список — одно слово: пробел разорвал бы его.
        assert!(BYPASS.iter().all(|h| !h.contains([' ', ';', '"'])));
    }
}
