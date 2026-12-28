//! Режим Tor: всё, что открывает Bastion, идёт только через сеть Tor. Bastion сам
//! запускает `tor` из своей папки и держит его, пока открыт.
//!
//! - Режим включается на весь запуск ([`super::tor_on`]): движку нужны другие аргументы,
//!   поэтому Bastion один раз перезапускается, как и при первом включении WARP.
//! - Какие узлы в цепочке и цела ли она — [`super::tor_control`].
//! - `tor` и `lyrebird` (мосты) — из Tor Expert Bundle от Tor Project. Их кладёт
//!   установщик в папку `tor` рядом с exe (packaging/tor), на Mac — в Bastion.app; на Linux берём системный `tor`.
//! - Порт SOCKS5 на 127.0.0.1 выбирает сам Tor, а мы читаем его из вывода. Пока Tor не
//!   подключился, релей держит соединения и никуда их не ведёт ([`super::Route::Hold`]).
//! - Настройки уходят в `tor` через stdin (`-f -`): мосты человека не попадают ни в
//!   командную строку, ни в файлы.
//! - Где Tor блокируют, помогают мосты. «Авто» пробует напрямую, потом Snowflake и obfs4
//!   со встроенными мостами Tor Project (`pt_config.json`), а что сработало, помнит в
//!   `tor/way` и в следующий раз пробует первым. Свои мосты вписывают в настройках.
//! - Новая цепочка — новый пароль SOCKS5: соединения с разными паролями Tor никогда не
//!   ведёт по одной цепочке (`IsolateSOCKSAuth`, включён по умолчанию).

use std::{
    collections::VecDeque,
    fs,
    io::{BufRead, BufReader, Write as _},
    net::SocketAddr,
    path::{Component, Path, PathBuf},
    process::{Child, Command, Stdio},
    sync::{
        Arc, Mutex, MutexGuard, PoisonError,
        atomic::{AtomicBool, Ordering},
        mpsc::{self, RecvTimeoutError},
    },
    thread,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};

use super::tor_control::{self, Change};

const TOR: &str = if cfg!(windows) { "tor.exe" } else { "tor" };
/// Больше мостов Tor ни к чему, а строка моста длиннее не бывает.
pub const MAX_BRIDGES: usize = 20;
pub const MAX_BRIDGE: usize = 1024;
/// Виды мостов, которые понимает `lyrebird`.
const TRANSPORTS: &[&str] = &["obfs4", "webtunnel", "snowflake", "meek_lite"];
/// Сколько ждать следующего шага подключения, прежде чем пробовать другой путь.
/// Мосты поднимаются дольше: Snowflake сначала ищет добровольца.
const PATIENCE_DIRECT: Duration = Duration::from_secs(30);
const PATIENCE_BRIDGE: Duration = Duration::from_secs(75);
/// Пауза перед новой попыткой, когда не подошёл ни один путь или `tor` упал.
const PAUSE: Duration = Duration::from_secs(5);

/// Как подключаться к Tor («Настройки → Tor»).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    /// Напрямую, а не вышло — через встроенные мосты.
    #[default]
    Auto,
    Direct,
    Snowflake,
    Obfs4,
    /// Свои мосты.
    Custom,
}

/// Путь одной попытки.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Way {
    Direct,
    Snowflake,
    Obfs4,
    Custom,
}

impl Way {
    const ALL: [Self; 4] = [Self::Direct, Self::Snowflake, Self::Obfs4, Self::Custom];

    fn key(self) -> &'static str {
        match self {
            Self::Direct => "direct",
            Self::Snowflake => "snowflake",
            Self::Obfs4 => "obfs4",
            Self::Custom => "custom",
        }
    }

    fn patience(self) -> Duration {
        if self == Self::Direct {
            PATIENCE_DIRECT
        } else {
            PATIENCE_BRIDGE
        }
    }
}

/// Что происходит с Tor.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Status {
    /// Подключается этим путём, готово на столько процентов.
    Connecting { way: Way, percent: u8 },
    /// Подключён; SOCKS5 Tor слушает здесь.
    Up { way: Way, socks: SocketAddr },
    /// Не вышло; Bastion попробует ещё раз сам.
    Down { error: String },
}

/// Мосты из настроек: по одному в строке, как их выдаёт Tor Project. Строка уходит в
/// настройки `tor`, поэтому пропускаем только похожее на мост. `Err` — первая негодная.
pub fn parse_bridges(text: &str) -> Result<Vec<String>, String> {
    let mut out: Vec<String> = Vec::new();
    for raw in text.lines() {
        let line = raw.trim();
        let line = line
            .strip_prefix("Bridge ")
            .or_else(|| line.strip_prefix("bridge "))
            .unwrap_or(line)
            .trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if !is_bridge(line) {
            return Err(line.chars().take(60).collect());
        }
        if !out.iter().any(|b| b == line) {
            out.push(line.to_string());
        }
        if out.len() == MAX_BRIDGES {
            break;
        }
    }
    Ok(out)
}

fn is_bridge(line: &str) -> bool {
    if line.len() > MAX_BRIDGE || !line.bytes().all(|b| (b' '..=b'~').contains(&b)) {
        return false;
    }
    let mut words = line.split_ascii_whitespace();
    let Some(first) = words.next() else {
        return false;
    };
    // Без имени транспорта — обычный мост: сразу адрес.
    let addr = if TRANSPORTS.contains(&first) {
        words.next()
    } else {
        Some(first)
    };
    addr.is_some_and(|a| a.parse::<SocketAddr>().is_ok())
}

/// Папка с `tor`, `lyrebird` и `pt_config.json`; `None` — установка повреждена.
pub fn home() -> Option<PathBuf> {
    #[cfg(debug_assertions)]
    if let Some(dir) = std::env::var_os("BASTION_TOR_DIR") {
        return Some(PathBuf::from(dir));
    }
    let beside = std::env::current_exe().ok()?.parent()?.join("tor");
    if beside.join(TOR).is_file() {
        return Some(beside);
    }
    // В Bastion.app рядом с программой лежит только код, всё остальное — в Resources.
    #[cfg(target_os = "macos")]
    if let Some(inside) = beside
        .ancestors()
        .nth(2)
        .map(|contents| contents.join("Resources/tor"))
        && inside.join(TOR).is_file()
    {
        return Some(inside);
    }
    #[cfg(target_os = "linux")]
    if Path::new("/usr/bin/tor").is_file() {
        return Some(PathBuf::from("/usr/bin"));
    }
    None
}

/// Встроенные мосты и как запускать `lyrebird` — `pt_config.json` из Tor Expert Bundle.
#[derive(Debug, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
struct PtConfig {
    pluggable_transports: std::collections::BTreeMap<String, String>,
    bridges: std::collections::BTreeMap<String, Vec<String>>,
}

impl PtConfig {
    fn load(home: &Path) -> Self {
        let path = home.join("pluggable_transports").join("pt_config.json");
        match fs::read(&path).map(|raw| serde_json::from_slice(&raw)) {
            Ok(Ok(config)) => config,
            Ok(Err(err)) => {
                note(&format!("pt_config.json не разобран: {err}"));
                Self::default()
            }
            Err(err) => {
                note(&format!("нет pt_config.json: {err}"));
                Self::default()
            }
        }
    }

    /// Строки `ClientTransportPlugin …`. Путь — относительный: `tor` запущен из `home`,
    /// а пробелы и кириллицу в этой строке он не понимает.
    fn plugins(&self) -> Vec<String> {
        let dir = if cfg!(windows) {
            "pluggable_transports\\"
        } else {
            "pluggable_transports/"
        };
        self.pluggable_transports
            .values()
            .map(|line| line.replace("${pt_path}", dir))
            .filter(|line| line.starts_with("ClientTransportPlugin ") && !line.contains('\n'))
            .collect()
    }

    fn builtin(&self, way: Way) -> Vec<String> {
        self.bridges
            .get(way.key())
            .map(|list| list.iter().filter(|b| is_bridge(b)).cloned().collect())
            .unwrap_or_default()
    }
}

/// Пути по порядку для выбора из настроек.
fn ways(mode: Mode, saved: Option<Way>) -> Vec<Way> {
    match mode {
        Mode::Direct => vec![Way::Direct],
        Mode::Snowflake => vec![Way::Snowflake],
        Mode::Obfs4 => vec![Way::Obfs4],
        Mode::Custom => vec![Way::Custom],
        Mode::Auto => {
            let mut all = vec![Way::Direct, Way::Snowflake, Way::Obfs4];
            if let Some(at) = saved.and_then(|w| all.iter().position(|x| *x == w)) {
                let first = all.remove(at);
                all.insert(0, first);
            }
            all
        }
    }
}

/// Где база стран: рядом с `tor` (установщик) или там, куда её кладёт Linux.
fn geoip(home: &Path) -> Option<&'static str> {
    if home.join("geoip").is_file() {
        return Some("");
    }
    Path::new("/usr/share/tor/geoip")
        .is_file()
        .then_some("/usr/share/tor/")
}

/// Настройки `tor` на одну попытку.
fn torrc(data: &str, geoip: Option<&str>, plugins: &[String], bridges: &[String]) -> String {
    let mut out = format!(
        "SocksPort 127.0.0.1:auto KeepAliveIsolateSOCKSAuth\n\
         ControlPort 127.0.0.1:auto\n\
         CookieAuthentication 1\n\
         DataDirectory {data}\n\
         ClientOnly 1\n\
         AvoidDiskWrites 1\n\
         DormantCanceledByStartup 1\n\
         Log notice stdout\n"
    );
    // Mac: система не закрывает дочерние программы вместе с Bastion, поэтому за ним
    // следит сам `tor`. На Windows и Linux это делает `warp::tie_to_bastion`.
    if cfg!(target_os = "macos") {
        out.push_str(&format!(
            "__OwningControllerProcess {}\n",
            std::process::id()
        ));
    }
    if let Some(dir) = geoip {
        out.push_str(&format!("GeoIPFile {dir}geoip\nGeoIPv6File {dir}geoip6\n"));
    }
    if !bridges.is_empty() {
        out.push_str("UseBridges 1\n");
        for line in plugins {
            out.push_str(line);
            out.push('\n');
        }
        for bridge in bridges {
            out.push_str("Bridge ");
            out.push_str(bridge);
            out.push('\n');
        }
    }
    out
}

/// Путь `to` от папки `from`. `tor` на Windows открывает файлы старым API и не найдёт
/// папку с буквами не из кодировки системы (имя пользователя), а в относительном пути
/// между установкой и профилем таких букв нет. Диски разные — путь как есть.
fn relative(from: &Path, to: &Path) -> PathBuf {
    let (a, b): (Vec<_>, Vec<_>) = (from.components().collect(), to.components().collect());
    let same = a.iter().zip(&b).take_while(|(x, y)| x == y).count();
    if same == 0 || matches!(b.get(same), Some(Component::Prefix(_))) {
        return to.to_path_buf();
    }
    let mut out = PathBuf::new();
    for _ in same..a.len() {
        out.push("..");
    }
    out.extend(&b[same..]);
    out
}

/// Что сказал `tor` строкой вывода.
#[derive(Debug, PartialEq, Eq)]
enum Said {
    Socks(SocketAddr),
    Control(SocketAddr),
    Percent(u8),
    Problem(String),
}

/// `Dec 24 15:06:28.000 [notice] Bootstrapped 5% (conn): Connecting to a relay`
fn read_line(line: &str) -> Option<Said> {
    let at = line.find('[')?;
    let (level, text) = line[at + 1..].split_once("] ")?;
    if let Some(rest) = text.strip_prefix("Bootstrapped ") {
        return rest.split_once('%')?.0.parse().ok().map(Said::Percent);
    }
    if let Some(addr) = text.strip_prefix("Opened Socks listener connection (ready) on ") {
        return addr.trim().parse().ok().map(Said::Socks);
    }
    if let Some(addr) = text.strip_prefix("Opened Control listener connection (ready) on ") {
        return addr.trim().parse().ok().map(Said::Control);
    }
    matches!(level, "warn" | "err").then(|| Said::Problem(text.to_string()))
}

/// Последние строки о Tor — для «Скопировать журнал».
static RECENT: Mutex<VecDeque<String>> = Mutex::new(VecDeque::new());

fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}

pub(super) fn note(text: &str) {
    eprintln!("tor: {text}");
    let mut recent = lock(&RECENT);
    if recent.len() == 300 {
        recent.pop_front();
    }
    recent.push_back(text.to_string());
}

/// Журнал Tor этого запуска. Адреса сайтов `tor` в него не пишет (`SafeLogging`).
pub fn log_text() -> String {
    let lines: Vec<String> = lock(&RECENT).iter().cloned().collect();
    format!(
        "Bastion {} · {} {}\n{}",
        crate::update::current_string(),
        std::env::consts::OS,
        std::env::consts::ARCH,
        lines.join("\n")
    )
}

/// Пароль SOCKS5 для новой цепочки. `None` — система не дала случайных байтов.
pub fn circuit() -> Option<String> {
    let mut bytes = [0u8; 16];
    getrandom::fill(&mut bytes).ok()?;
    Some(bytes.iter().map(|b| format!("{b:02x}")).collect())
}

/// Новость для кнопки: ход подключения или цепочка.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Event {
    Status(Status),
    Chain(Change),
}

type Notify = Box<dyn Fn(Event) + Send>;

/// Запущенный Tor. Умирает вместе с этим объектом.
pub struct Sidecar {
    stop: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
    worker: Option<thread::JoinHandle<()>>,
}

impl Sidecar {
    pub fn start(
        root: &Path,
        mode: Mode,
        bridges: Vec<String>,
        notify: impl Fn(Event) + Send + 'static,
    ) -> std::io::Result<Self> {
        Self::start_in(home(), root, mode, bridges, notify)
    }

    fn start_in(
        home: Option<PathBuf>,
        root: &Path,
        mode: Mode,
        bridges: Vec<String>,
        notify: impl Fn(Event) + Send + 'static,
    ) -> std::io::Result<Self> {
        let stop = Arc::new(AtomicBool::new(false));
        let child = Arc::new(Mutex::new(None));
        let run = Run {
            home,
            dir: root.join("tor"),
            mode,
            bridges,
            stop: Arc::clone(&stop),
            child: Arc::clone(&child),
            notify: Arc::new(Mutex::new(Box::new(notify))),
        };
        let worker = thread::Builder::new()
            .name("bastion-tor".into())
            .spawn(move || run.supervise())?;
        Ok(Self {
            stop,
            child,
            worker: Some(worker),
        })
    }
}

impl Drop for Sidecar {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::SeqCst);
        kill(&self.child);
        // Папку данных держит один tor: следующий не запустится, пока жив этот.
        if let Some(worker) = self.worker.take() {
            let _ = worker.join();
        }
    }
}

fn kill(slot: &Mutex<Option<Child>>) {
    if let Some(mut child) = lock(slot).take() {
        let _ = child.kill();
        let _ = child.wait();
    }
}

struct Run {
    home: Option<PathBuf>,
    dir: PathBuf,
    mode: Mode,
    bridges: Vec<String>,
    stop: Arc<AtomicBool>,
    child: Arc<Mutex<Option<Child>>>,
    notify: Arc<Mutex<Notify>>,
}

impl Run {
    fn stopped(&self) -> bool {
        self.stop.load(Ordering::SeqCst)
    }

    fn say(&self, status: Status) {
        if !self.stopped() {
            lock(&self.notify)(Event::Status(status));
        }
    }

    fn pause(&self, how_long: Duration) {
        let until = Instant::now() + how_long;
        while !self.stopped() && Instant::now() < until {
            thread::sleep(Duration::from_millis(100));
        }
    }

    fn supervise(self) {
        let Some(home) = self.home.clone() else {
            note("нет папки tor рядом с программой");
            self.say(Status::Down {
                error: "Не найден сам Tor. Скачайте установщик Bastion и запустите его: он добавит Tor.".into(),
            });
            return;
        };
        if let Err(err) = crate::storage::private_dir(&self.dir) {
            note(&format!("нет папки данных: {err}"));
            self.say(Status::Down {
                error: format!("Не удалось создать папку для Tor: {err}"),
            });
            return;
        }
        let config = PtConfig::load(&home);
        let saved = self.dir.join("way");
        while !self.stopped() {
            let last = fs::read_to_string(&saved)
                .ok()
                .and_then(|key| Way::ALL.into_iter().find(|w| w.key() == key.trim()));
            let mut error = String::new();
            for way in ways(self.mode, last) {
                if self.stopped() {
                    return;
                }
                let bridges = match way {
                    Way::Direct => Vec::new(),
                    Way::Custom => self.bridges.clone(),
                    _ => config.builtin(way),
                };
                if way != Way::Direct && bridges.is_empty() {
                    error = if way == Way::Custom {
                        "Впишите мосты в настройках Tor".into()
                    } else {
                        format!("Нет встроенных мостов {}", way.key())
                    };
                    note(&error);
                    continue;
                }
                match self.attempt(&home, way, &config.plugins(), &bridges, &saved) {
                    // Работал и завершился: начинаем с того же пути.
                    Ok(()) => {
                        error = "Tor остановился".into();
                        break;
                    }
                    Err(err) => error = err,
                }
            }
            if self.stopped() {
                return;
            }
            note(&format!("не подключился: {error}"));
            self.say(Status::Down { error });
            self.pause(PAUSE);
        }
    }

    /// Одна попытка: до обрыва, если Tor подключился (`Ok`), или до неудачи.
    fn attempt(
        &self,
        home: &Path,
        way: Way,
        plugins: &[String],
        bridges: &[String],
        saved: &Path,
    ) -> Result<(), String> {
        note(&format!("подключаюсь, путь: {}", way.key()));
        self.say(Status::Connecting { way, percent: 0 });
        // `tor` открывает порт управления раньше, чем пишет новый пароль: со старым не пустит.
        let _ = fs::remove_file(self.dir.join("data").join(tor_control::COOKIE));
        let data = relative(home, &self.dir.join("data"));
        let mut cmd = Command::new(home.join(TOR));
        cmd.current_dir(home)
            // Без настроек системы: только наши, из stdin.
            .args(["--defaults-torrc", "bastion-no-such-file"])
            .args(["--ignore-missing-torrc", "-f", "-"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null());
        super::warp::hide_and_tie(&mut cmd);
        let mut child = cmd
            .spawn()
            .map_err(|err| format!("Tor не запустился: {err}"))?;
        super::warp::tie_to_bastion(&child);
        let written = child.stdin.take().map(|mut stdin| {
            stdin
                .write_all(torrc(&data.to_string_lossy(), geoip(home), plugins, bridges).as_bytes())
        });
        let stdout = child.stdout.take();
        *lock(&self.child) = Some(child);
        // Уничтожают прямо сейчас: `kill` мог не застать этот процесс.
        if self.stopped() {
            kill(&self.child);
            return Ok(());
        }
        if let Some(Err(err)) = written {
            kill(&self.child);
            return Err(format!("Tor не принял настройки: {err}"));
        }
        let (tx, rx) = mpsc::channel();
        if let Some(stdout) = stdout {
            let reader = thread::Builder::new()
                .name("bastion-tor-log".into())
                .spawn(move || {
                    for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                        if let Some(said) = read_line(&line)
                            && tx.send(said).is_err()
                        {
                            break;
                        }
                    }
                });
            if let Err(err) = reader {
                kill(&self.child);
                return Err(format!("Tor не запустился: {err}"));
            }
        }
        let result = self.follow(way, &rx, saved);
        kill(&self.child);
        result
    }

    /// Следит за цепочкой, пока жив этот `tor`: с ним закроется и порт управления.
    /// Перестал видеть её раньше — ставит `blind`.
    fn watch(&self, addr: SocketAddr, blind: &Arc<AtomicBool>) {
        let (data, notify) = (self.dir.join("data"), Arc::clone(&self.notify));
        let lost = Arc::clone(blind);
        let spawned = thread::Builder::new()
            .name("bastion-tor-chain".into())
            .spawn(move || {
                let tell = |change| lock(&notify)(Event::Chain(change));
                if let Err(err) = tor_control::watch(addr, &data, &tell) {
                    note(&format!("цепочку больше не видно: {err}"));
                }
                lost.store(true, Ordering::SeqCst);
            });
        if let Err(err) = spawned {
            note(&format!("цепочку не показать: {err}"));
            blind.store(true, Ordering::SeqCst);
        }
    }

    fn follow(&self, way: Way, rx: &mpsc::Receiver<Said>, saved: &Path) -> Result<(), String> {
        let (mut socks, mut percent, mut up) = (None, 0u8, false);
        let mut problem = None;
        let mut control = None;
        let blind = Arc::new(AtomicBool::new(false));
        let mut moved = Instant::now();
        loop {
            match rx.recv_timeout(Duration::from_millis(500)) {
                Ok(Said::Socks(addr)) => socks = Some(addr),
                Ok(Said::Control(addr)) if control.is_none() => {
                    control = Some(addr);
                    self.watch(addr, &blind);
                }
                Ok(Said::Control(_)) => {}
                Ok(Said::Percent(now)) if now > percent => {
                    percent = now;
                    moved = Instant::now();
                    note(&format!("готово на {now}%"));
                    if now < 100 {
                        self.say(Status::Connecting { way, percent });
                    }
                }
                Ok(Said::Percent(_)) => {}
                Ok(Said::Problem(text)) => {
                    note(&text);
                    problem = Some(text);
                }
                Err(RecvTimeoutError::Timeout) => {}
                // Вывод закрыт: tor завершился.
                Err(RecvTimeoutError::Disconnected) => {
                    return if up || self.stopped() {
                        Ok(())
                    } else {
                        Err(problem.unwrap_or_else(|| "Tor сразу завершился".into()))
                    };
                }
            }
            if self.stopped() {
                return Ok(());
            }
            // Обрыв остался бы незамеченным: такой `tor` закрываем и запускаем заново.
            if blind.load(Ordering::SeqCst) {
                return if up {
                    Ok(())
                } else {
                    Err("Не видно цепочку Tor".into())
                };
            }
            if !up
                && percent == 100
                && let Some(socks) = socks
            {
                up = true;
                let _ = fs::write(saved, way.key());
                self.say(Status::Up { way, socks });
            }
            if !up && moved.elapsed() > way.patience() {
                return Err(match way {
                    Way::Direct => "Сеть Tor не отвечает напрямую".into(),
                    _ => "Мосты не отвечают".into(),
                });
            }
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    const OBFS4: &str =
        "obfs4 192.0.2.1:443 0123456789ABCDEF0123456789ABCDEF01234567 cert=abc/+ iat-mode=0";

    #[test]
    fn reads_tor_output() {
        let line = |text: &str| read_line(&format!("Dec 24 15:06:27.656 {text}"));
        assert_eq!(
            line("[notice] Bootstrapped 14% (handshake): Handshaking with a relay"),
            Some(Said::Percent(14))
        );
        assert_eq!(
            line("[notice] Opened Socks listener connection (ready) on 127.0.0.1:34865"),
            Some(Said::Socks("127.0.0.1:34865".parse().unwrap()))
        );
        assert_eq!(
            line("[notice] Opened Control listener connection (ready) on 127.0.0.1:41"),
            Some(Said::Control("127.0.0.1:41".parse().unwrap()))
        );
        assert_eq!(
            line("[warn] Problem bootstrapping."),
            Some(Said::Problem("Problem bootstrapping.".into()))
        );
        assert_eq!(line("[notice] Starting with guard context"), None);
        assert_eq!(read_line("не tor"), None);
    }

    #[test]
    fn bridges_are_checked() {
        let text = format!(
            "# от бота\r\nBridge {OBFS4}\n\n{OBFS4}\n192.0.2.7:9001 ABCD\nwebtunnel [2001:db8::1]:443 AB url=https://a.example/x ver=0.0.1\n"
        );
        let list = parse_bridges(&text).unwrap();
        assert_eq!(list.len(), 3, "повтор и пояснение убраны");
        assert_eq!(list[0], OBFS4);
        for bad in [
            "привет",
            "https://bridges.torproject.org",
            "ExitNodes {ru}",
            "obfs4 не-адрес",
            "ClientTransportPlugin x exec calc.exe",
        ] {
            assert!(parse_bridges(bad).is_err(), "{bad}");
        }
        assert!(parse_bridges("").unwrap().is_empty());
    }

    #[test]
    fn auto_starts_with_what_worked() {
        use Way::{Direct, Obfs4, Snowflake};
        assert_eq!(ways(Mode::Auto, None), [Direct, Snowflake, Obfs4]);
        assert_eq!(ways(Mode::Auto, Some(Obfs4)), [Obfs4, Direct, Snowflake]);
        assert_eq!(ways(Mode::Auto, Some(Way::Custom)).len(), 3);
        assert_eq!(ways(Mode::Snowflake, Some(Direct)), [Snowflake]);
    }

    #[test]
    fn builtin_bridges_come_from_the_bundle() {
        let config: PtConfig = serde_json::from_str(&format!(
            r#"{{"recommendedDefault":"obfs4","pluggableTransports":{{"lyrebird":"ClientTransportPlugin obfs4,webtunnel exec ${{pt_path}}lyrebird.exe"}},"bridges":{{"obfs4":["{OBFS4}","мусор"]}}}}"#
        ))
        .unwrap();
        assert_eq!(config.builtin(Way::Obfs4), [OBFS4]);
        assert!(config.builtin(Way::Snowflake).is_empty());
        let plugins = config.plugins();
        assert_eq!(plugins.len(), 1);
        assert!(plugins[0].contains("exec pluggable_transports") && !plugins[0].contains('$'));
        let rc = torrc("data", None, &plugins, &config.builtin(Way::Obfs4));
        assert!(rc.contains("UseBridges 1\n") && rc.contains(&format!("\nBridge {OBFS4}\n")));
        assert!(!torrc("data", None, &plugins, &[]).contains("Bridge"));
    }

    #[test]
    fn data_dir_is_relative_to_tor() {
        assert_eq!(
            relative(
                Path::new("/u/Имя/Programs/Bastion/tor"),
                Path::new("/u/Имя/Bastion/data/tor/data"),
            ),
            Path::new("../../../Bastion/data/tor/data")
        );
    }

    /// Поддельный `tor`: напрямую молчит, через мосты подключается. Проверяем весь путь:
    /// перебор, порт, память о том, что сработало, и смерть процесса вместе с `Sidecar`.
    #[cfg(target_os = "linux")]
    #[test]
    fn sidecar_moves_on_to_bridges_and_stops() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let home = dir.path().join("home");
        fs::create_dir_all(home.join("pluggable_transports")).unwrap();
        fs::write(
            home.join("pluggable_transports/pt_config.json"),
            format!(r#"{{"bridges":{{"obfs4":["{OBFS4}"]}}}}"#),
        )
        .unwrap();
        let tor = home.join("tor");
        fs::write(
            &tor,
            "#!/bin/sh\nrc=$(cat)\necho $$ > pid\n\
             case \"$rc\" in *UseBridges*) ;; *) echo '1 [warn] заблокирован'; exit 1;; esac\n\
             echo '1 [notice] Opened Socks listener connection (ready) on 127.0.0.1:4242'\n\
             echo '1 [notice] Bootstrapped 50% (x): x'\n\
             echo '1 [notice] Bootstrapped 100% (done): Done'\nexec sleep 60\n",
        )
        .unwrap();
        fs::set_permissions(&tor, fs::Permissions::from_mode(0o755)).unwrap();
        let (tx, rx) = mpsc::channel();
        let root = dir.path().join("profile");
        let sidecar = Sidecar::start_in(Some(home.clone()), &root, Mode::Auto, vec![], move |s| {
            if let Event::Status(s) = s {
                let _ = tx.send(s);
            }
        })
        .unwrap();
        let seen: Vec<Status> =
            std::iter::from_fn(|| rx.recv_timeout(Duration::from_secs(10)).ok())
                .take(4)
                .collect();
        let connecting = |way, percent| Status::Connecting { way, percent };
        assert_eq!(
            seen,
            [
                connecting(Way::Direct, 0),
                // Snowflake в наборе нет — сразу obfs4.
                connecting(Way::Obfs4, 0),
                connecting(Way::Obfs4, 50),
                Status::Up {
                    way: Way::Obfs4,
                    socks: "127.0.0.1:4242".parse().unwrap()
                },
            ]
        );
        assert_eq!(fs::read_to_string(root.join("tor/way")).unwrap(), "obfs4");
        let pid = fs::read_to_string(home.join("pid")).unwrap();
        let proc = PathBuf::from(format!("/proc/{}", pid.trim()));
        assert!(proc.exists());
        drop(sidecar);
        assert!(!proc.exists(), "tor остановлен вместе с Bastion");
    }

    /// Порт управления не пускает: обрыв не заметить, поэтому такой `tor` закрывается.
    #[cfg(target_os = "linux")]
    #[test]
    fn tor_without_a_visible_chain_is_stopped() {
        use std::os::unix::fs::PermissionsExt;
        let dir = tempfile::tempdir().unwrap();
        let (home, root) = (dir.path().join("home"), dir.path().join("profile"));
        fs::create_dir_all(&home).unwrap();
        // Пароль от прошлого запуска не должен дожить до нового.
        let cookie = root.join("tor/data").join(tor_control::COOKIE);
        fs::create_dir_all(cookie.parent().unwrap()).unwrap();
        fs::write(&cookie, "old").unwrap();
        // Порт, на котором никто не отвечает.
        let closed = std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap();
        let tor = home.join("tor");
        fs::write(
            &tor,
            format!(
                "#!/bin/sh\ncat > /dev/null\ntest -e '{0}' && exit 1\nprintf new > '{0}'\n\
                 echo '1 [notice] Opened Socks listener connection (ready) on 127.0.0.1:4242'\n\
                 echo '1 [notice] Bootstrapped 100% (done): Done'\nsleep 1\n\
                 echo '1 [notice] Opened Control listener connection (ready) on {closed}'\n\
                 exec sleep 60\n",
                cookie.display()
            ),
        )
        .unwrap();
        fs::set_permissions(&tor, fs::Permissions::from_mode(0o755)).unwrap();
        let (tx, rx) = mpsc::channel();
        let _sidecar = Sidecar::start_in(Some(home), &root, Mode::Direct, vec![], move |s| {
            if let Event::Status(s) = s {
                let _ = tx.send(s);
            }
        })
        .unwrap();
        let next = || rx.recv_timeout(Duration::from_secs(10)).unwrap();
        assert!(matches!(next(), Status::Connecting { .. }));
        assert!(matches!(next(), Status::Up { .. }));
        assert!(matches!(next(), Status::Down { .. }));
    }

    /// Настоящий `tor` принимает наши настройки (без сети: `--verify-config`).
    #[cfg(target_os = "linux")]
    #[test]
    fn real_tor_accepts_the_config() {
        if !Path::new("/usr/bin/tor").is_file() {
            return;
        }
        let dir = tempfile::tempdir().unwrap();
        let mut child = Command::new("/usr/bin/tor")
            .current_dir(dir.path())
            .args(["--defaults-torrc", "bastion-no-such-file"])
            .args(["--ignore-missing-torrc", "-f", "-", "--verify-config"])
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .spawn()
            .unwrap();
        let plugin = "ClientTransportPlugin obfs4 exec pluggable_transports/lyrebird".to_string();
        child
            .stdin
            .take()
            .unwrap()
            .write_all(torrc("data dir", Some(""), &[plugin], &[OBFS4.into()]).as_bytes())
            .unwrap();
        let out = child.wait_with_output().unwrap();
        let text = String::from_utf8_lossy(&out.stdout);
        assert!(text.contains("Configuration was valid"), "{text}");
    }
}
