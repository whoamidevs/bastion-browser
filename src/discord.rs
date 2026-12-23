//! Статус в Discord (Rich Presence): «Играет в Bastion» в профиле.
//!
//! Bastion говорит только с программой Discord на этом же компьютере — через её
//! именованный канал (Windows) или сокет (Linux, macOS); сам в сеть он при этом не
//! ходит. Увидят статус другие люди, поэтому по умолчанию всё выключено, а что именно
//! в нём написано, решают настройки (см. `App::sync_discord`).
//!
//! Канал живёт в отдельном потоке: Discord может быть закрыт, запускаться или молчать,
//! и ждать его в главном цикле нельзя. Канал закрылся — Discord сам убирает статус.
//!
//! Кадр: код операции и длина (по 4 байта, little-endian), дальше JSON.

use std::{
    io::{self, Read, Write},
    sync::mpsc::{self, Receiver, RecvTimeoutError, Sender},
    thread,
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tao::event_loop::EventLoopProxy;

use crate::events::UserEvent;

/// Приложение Bastion в Discord (<https://discord.com/developers/applications>): его имя
/// и значок видны в статусе. Это не секрет. В настройках можно вписать своё.
const APP_ID: &str = "1585419784215072933";

/// Discord принимает 5 обновлений статуса за 20 секунд, лишние теряет.
const SEND_EVERY: Duration = Duration::from_secs(5);
/// После перехода адрес и заголовок приходят по очереди: ждём оба.
const SETTLE: Duration = Duration::from_secs(1);
/// Discord не запущен: как часто искать его снова.
const RETRY: Duration = Duration::from_secs(15);
/// Discord не знает такого ID приложения: сам он не появится, но сбой мог быть и временным.
const RETRY_BAD_ID: Duration = Duration::from_secs(300);
/// Как часто проверять, что Discord не закрыли.
const POLL: Duration = Duration::from_secs(10);
/// Дольше не ждём ответа Discord.
const ANSWER: Duration = Duration::from_secs(5);
/// Строка статуса в Discord — от 2 до 128 знаков.
const MIN_LINE: usize = 2;
const MAX_LINE: usize = 128;
/// Больше этого Discord не присылает: иначе на том конце не Discord.
const MAX_FRAME: usize = 1 << 20;

const OP_HANDSHAKE: u32 = 0;
const OP_FRAME: u32 = 1;
const OP_CLOSE: u32 = 2;
const OP_PING: u32 = 3;
const OP_PONG: u32 = 4;

/// Что показывать в статусе.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Show {
    /// Только то, что открыт Bastion.
    #[default]
    App,
    /// Сайт активной вкладки: `youtube.com`.
    Site,
    /// Заголовок страницы и сайт.
    Page,
    /// Своя строка.
    Text,
}

/// Строки статуса.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Activity {
    pub details: String,
    pub state: Option<String>,
    /// С какого времени идёт счётчик (секунды Unix); `None` — без него.
    pub start: Option<u64>,
}

impl Activity {
    fn json(&self) -> Value {
        let mut v = json!({ "details": self.details });
        if let Some(state) = &self.state {
            v["state"] = json!(state);
        }
        if let Some(start) = self.start {
            v["timestamps"] = json!({ "start": start });
        }
        v
    }
}

/// Чего хотят настройки: статус и приложение, от имени которого он.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Wanted {
    pub app_id: String,
    pub activity: Activity,
}

/// Что сейчас со статусом — для настроек.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(tag = "state", rename_all = "snake_case")]
pub enum State {
    #[default]
    Off,
    /// Не задан ID приложения.
    NoId,
    /// Discord не запущен или не отвечает.
    Waiting,
    /// Discord не знает такого ID приложения.
    BadId,
    Connected {
        user: String,
    },
}

/// ID приложения: свой из настроек или встроенный.
pub fn app_id(own: &str) -> Option<&str> {
    [own, APP_ID].into_iter().find(|id| !id.is_empty())
}

/// ID приложения Discord — число из 17–20 цифр.
pub fn valid_id(id: &str) -> bool {
    (17..=20).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_digit())
}

/// Строка для статуса: без переносов и лишних пробелов, обрезана до [`MAX_LINE`].
/// Слишком короткую Discord не примет — `None`.
pub fn line(text: &str) -> Option<String> {
    let clean = text
        .split(|c: char| c.is_whitespace() || c.is_control())
        .filter(|w| !w.is_empty())
        .collect::<Vec<_>>()
        .join(" ");
    // Discord написан на JavaScript и считает длину в UTF-16: эмодзи — это два знака.
    let len = |s: &str| s.encode_utf16().count();
    if len(&clean) < MIN_LINE {
        return None;
    }
    if len(&clean) <= MAX_LINE {
        return Some(clean);
    }
    let mut out = String::new();
    let mut used = 1;
    for c in clean.chars() {
        used += c.len_utf16();
        if used > MAX_LINE {
            break;
        }
        out.push(c);
    }
    Some(format!("{}…", out.trim_end()))
}

/// Сайт для статуса: `https://www.youtube.com/watch` → `youtube.com`. Адреса домашней и
/// рабочей сети, IP и файлы — `None`: друзьям они ничего не скажут, а о вас — могут.
pub fn site(url: &str) -> Option<String> {
    let url = url::Url::parse(url).ok()?;
    if !matches!(url.scheme(), "http" | "https") {
        return None;
    }
    let Some(url::Host::Domain(host)) = url.host() else {
        return None;
    };
    let host = host.trim_end_matches('.');
    let (_, zone) = host.rsplit_once('.')?;
    const LOCAL: [&str; 8] = [
        "local",
        "localhost",
        "lan",
        "home",
        "internal",
        "intranet",
        "corp",
        "arpa",
    ];
    if LOCAL.contains(&zone) {
        return None;
    }
    let short = host
        .strip_prefix("www.")
        .filter(|rest| rest.contains('.'))
        .unwrap_or(host);
    // `xn--80ak6aa92e.xn--p1ai` в статусе не прочесть.
    line(&idna::domain_to_unicode(short).0)
}

/// Поток статуса. Запускается, когда статус впервые включили.
#[derive(Default)]
pub struct Presence {
    worker: Option<Sender<Option<Wanted>>>,
    wanted: Option<Wanted>,
}

impl Presence {
    /// Показать `wanted` или убрать статус. То же самое второй раз не отправляет.
    pub fn set(&mut self, wanted: Option<Wanted>, events: &EventLoopProxy<UserEvent>) {
        if self.wanted == wanted {
            return;
        }
        self.wanted.clone_from(&wanted);
        if self.worker.is_none() {
            let events = events.clone();
            let (tx, rx) = mpsc::channel();
            let spawned = thread::Builder::new()
                .name("discord".into())
                .spawn(move || {
                    run(&rx, &connect, |state| {
                        let _ = events.send_event(UserEvent::Discord(state));
                    });
                });
            if let Err(err) = spawned {
                eprintln!("Discord: поток не запустился: {err}");
                return;
            }
            self.worker = Some(tx);
        }
        if let Some(worker) = &self.worker {
            let _ = worker.send(wanted);
        }
    }
}

#[derive(Debug)]
enum Fail {
    /// Discord не запущен, закрылся или молчит.
    Gone(io::Error),
    BadId,
}

impl From<io::Error> for Fail {
    fn from(err: io::Error) -> Self {
        Self::Gone(err)
    }
}

/// Держит статус в Discord, пока жив отправитель: сам находит запущенный Discord,
/// переподключается, не шлёт чаще [`SEND_EVERY`].
fn run(
    rx: &Receiver<Option<Wanted>>,
    connect: &dyn Fn(&str) -> Result<Client, Fail>,
    mut report: impl FnMut(State),
) {
    let mut wanted: Option<Wanted> = None;
    let mut client: Option<Client> = None;
    let mut shown: Option<Activity> = None;
    // Когда можно подключаться и когда — отправлять.
    let mut retry_at = Instant::now();
    let mut send_at = Instant::now();
    let mut last = State::Off;
    let mut tell = |state: State| {
        if state != last {
            last = state.clone();
            report(state);
        }
    };
    loop {
        let message = match &wanted {
            // Выключено: поток спит, пока не включат.
            None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
            Some(w) => {
                let wait = if client.is_none() {
                    retry_at.saturating_duration_since(Instant::now())
                } else if shown.as_ref() != Some(&w.activity) {
                    send_at.saturating_duration_since(Instant::now())
                } else {
                    POLL
                };
                rx.recv_timeout(wait)
            }
        };
        match message {
            Ok(new) => {
                let same_app =
                    matches!((&wanted, &new), (Some(a), Some(b)) if a.app_id == b.app_id);
                if !same_app {
                    // Канал закрыт — Discord убирает статус.
                    client = None;
                    shown = None;
                    retry_at = Instant::now();
                }
                let settled = wanted.as_ref().map(|w| &w.activity) == shown.as_ref();
                if client.is_some() && settled {
                    send_at = send_at.max(Instant::now() + SETTLE);
                }
                if new.is_none() {
                    tell(State::Off);
                }
                wanted = new;
                continue;
            }
            Err(RecvTimeoutError::Disconnected) => return,
            Err(RecvTimeoutError::Timeout) => {}
        }
        let Some(want) = &wanted else { continue };
        let result = match &mut client {
            None => connect(&want.app_id).map(|new| {
                tell(State::Connected {
                    user: new.user.clone(),
                });
                client = Some(new);
            }),
            Some(client) if shown.as_ref() != Some(&want.activity) => {
                client.show(&want.activity).map(|()| {
                    shown = Some(want.activity.clone());
                    send_at = Instant::now() + SEND_EVERY;
                })
            }
            Some(client) => client.poll(),
        };
        if let Err(fail) = result {
            client = None;
            shown = None;
            let (state, wait) = match fail {
                Fail::BadId => (State::BadId, RETRY_BAD_ID),
                Fail::Gone(_) => (State::Waiting, RETRY),
            };
            retry_at = Instant::now() + wait;
            tell(state);
        }
    }
}

/// Подключённый Discord.
struct Client {
    pipe: Pipe,
    /// Прочитанное, но ещё не разобранное.
    buf: Vec<u8>,
    /// Имя аккаунта Discord.
    user: String,
    nonce: u64,
}

fn connect(app_id: &str) -> Result<Client, Fail> {
    let mut last = io::Error::from(io::ErrorKind::NotFound);
    // Discord, Canary и PTB, открытые вместе, занимают каналы 0, 1, 2…
    for path in paths() {
        match Pipe::open(&path) {
            Ok(pipe) => match Client::start(pipe, app_id) {
                Err(Fail::Gone(err)) => last = err,
                done => return done,
            },
            Err(err) if err.kind() == io::ErrorKind::NotFound => {}
            Err(err) => last = err,
        }
    }
    Err(Fail::Gone(last))
}

impl Client {
    fn start(pipe: Pipe, app_id: &str) -> Result<Self, Fail> {
        let mut client = Self {
            pipe,
            buf: Vec::new(),
            user: String::new(),
            nonce: 0,
        };
        client.send(OP_HANDSHAKE, &json!({ "v": 1, "client_id": app_id }))?;
        let ready = client.answer(|v| v["evt"] == "READY" || v["evt"] == "ERROR")?;
        if ready["evt"] == "ERROR" {
            return Err(refused(&ready["data"]));
        }
        let user = &ready["data"]["user"];
        client.user = [&user["global_name"], &user["username"]]
            .into_iter()
            .find_map(|n| n.as_str().filter(|n| !n.is_empty()))
            .unwrap_or_default()
            .to_string();
        Ok(client)
    }

    fn show(&mut self, activity: &Activity) -> Result<(), Fail> {
        self.nonce += 1;
        let nonce = self.nonce.to_string();
        self.send(
            OP_FRAME,
            &json!({
                "cmd": "SET_ACTIVITY",
                "nonce": nonce,
                "args": { "pid": std::process::id(), "activity": activity.json() },
            }),
        )?;
        let reply = self.answer(|v| v["nonce"] == nonce.as_str())?;
        if reply["evt"] == "ERROR" {
            // Повтор той же строки не поможет: ждём следующей.
            eprintln!("Discord не принял статус: код {}", reply["data"]["code"]);
        }
        Ok(())
    }

    /// Отвечает на пинги и замечает, что Discord закрыли.
    fn poll(&mut self) -> Result<(), Fail> {
        self.fill(Duration::from_millis(1))?;
        while self.next()?.is_some() {}
        Ok(())
    }

    /// Ждёт сообщение, которое подходит `fits`; прочие пропускает.
    fn answer(&mut self, fits: impl Fn(&Value) -> bool) -> Result<Value, Fail> {
        let until = Instant::now() + ANSWER;
        loop {
            while let Some(v) = self.next()? {
                if fits(&v) {
                    return Ok(v);
                }
            }
            let left = until.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(io::Error::from(io::ErrorKind::TimedOut).into());
            }
            self.fill(left)?;
        }
    }

    fn fill(&mut self, wait: Duration) -> io::Result<()> {
        let mut chunk = [0; 4096];
        let n = self.pipe.read(&mut chunk, wait)?;
        self.buf.extend_from_slice(&chunk[..n]);
        Ok(())
    }

    /// Следующее целое сообщение из прочитанного.
    fn next(&mut self) -> Result<Option<Value>, Fail> {
        while let Some((op, body)) = take_frame(&mut self.buf)? {
            match op {
                OP_FRAME => return Ok(Some(body)),
                OP_PING => self.send(OP_PONG, &body)?,
                OP_CLOSE => return Err(refused(&body)),
                _ => {}
            }
        }
        Ok(None)
    }

    fn send(&mut self, op: u32, body: &Value) -> io::Result<()> {
        // Одной записью: на Windows Discord читает заголовок и тело из одного куска.
        self.pipe.0.write_all(&frame(op, body))
    }
}

/// Discord отказал: незнакомый ID приложения (4000, 4007) или что-то временное.
fn refused(data: &Value) -> Fail {
    let code = data["code"].as_i64().unwrap_or_default();
    if matches!(code, 4000 | 4007) {
        return Fail::BadId;
    }
    eprintln!("Discord закрыл канал: код {code}");
    Fail::Gone(io::Error::from(io::ErrorKind::ConnectionAborted))
}

fn frame(op: u32, body: &Value) -> Vec<u8> {
    let body = body.to_string();
    let mut out = Vec::with_capacity(8 + body.len());
    out.extend_from_slice(&op.to_le_bytes());
    out.extend_from_slice(&u32::try_from(body.len()).unwrap_or(0).to_le_bytes());
    out.extend_from_slice(body.as_bytes());
    out
}

/// Забирает из `buf` первый кадр, если он пришёл целиком.
fn take_frame(buf: &mut Vec<u8>) -> io::Result<Option<(u32, Value)>> {
    let Some((head, rest)) = buf.split_first_chunk::<8>() else {
        return Ok(None);
    };
    let [o0, o1, o2, o3, l0, l1, l2, l3] = *head;
    let op = u32::from_le_bytes([o0, o1, o2, o3]);
    let len = u32::from_le_bytes([l0, l1, l2, l3]) as usize;
    if len > MAX_FRAME {
        return Err(io::ErrorKind::InvalidData.into());
    }
    let Some(body) = rest.get(..len) else {
        return Ok(None);
    };
    let body = serde_json::from_slice(body)?;
    buf.drain(..8 + len);
    Ok(Some((op, body)))
}

#[cfg(windows)]
fn paths() -> Vec<std::path::PathBuf> {
    (0..10)
        .map(|n| format!(r"\\.\pipe\discord-ipc-{n}").into())
        .collect()
}

/// Там же, где сокет ищет библиотека Discord, и где его держат Flatpak и Snap.
#[cfg(unix)]
fn paths() -> Vec<std::path::PathBuf> {
    let base = ["XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"]
        .into_iter()
        .find_map(|k| std::env::var_os(k).filter(|v| !v.is_empty()))
        .map_or_else(|| "/tmp".into(), std::path::PathBuf::from);
    [
        "",
        "app/com.discordapp.Discord",
        ".flatpak/com.discordapp.Discord/xdg-run",
        "snap.discord",
    ]
    .into_iter()
    .flat_map(|sub| {
        let dir = base.join(sub);
        (0..10).map(move |n| dir.join(format!("discord-ipc-{n}")))
    })
    .collect()
}

#[cfg(windows)]
struct Pipe(std::fs::File);
#[cfg(unix)]
struct Pipe(std::os::unix::net::UnixStream);

impl Pipe {
    #[cfg(windows)]
    fn open(path: &std::path::Path) -> io::Result<Self> {
        use std::os::windows::fs::OpenOptionsExt;
        /// Тот, кто держит канал, узнает, кто подключился, но действовать от его имени не сможет.
        const SECURITY_IDENTIFICATION: u32 = 0x0001_0000;
        std::fs::OpenOptions::new()
            .read(true)
            .write(true)
            .security_qos_flags(SECURITY_IDENTIFICATION)
            .open(path)
            .map(Self)
    }

    #[cfg(unix)]
    fn open(path: &std::path::Path) -> io::Result<Self> {
        let stream = std::os::unix::net::UnixStream::connect(path)?;
        stream.set_write_timeout(Some(ANSWER))?;
        Ok(Self(stream))
    }

    /// Читает, что пришло за `wait`; ничего — 0. Канал закрыт — ошибка.
    #[cfg(windows)]
    fn read(&mut self, buf: &mut [u8], wait: Duration) -> io::Result<usize> {
        use std::os::windows::io::AsRawHandle;
        use windows::Win32::{Foundation::HANDLE, System::Pipes::PeekNamedPipe};
        let until = Instant::now() + wait;
        loop {
            let mut ready = 0u32;
            // SAFETY: описатель открыт, пока жив файл; `ready` живёт дольше вызова.
            unsafe {
                PeekNamedPipe(
                    HANDLE(self.0.as_raw_handle()),
                    None,
                    0,
                    None,
                    Some(&raw mut ready),
                    None,
                )
            }?;
            if ready > 0 {
                return self.0.read(buf);
            }
            // Чтение канала нельзя прервать, поэтому ждём данных, не читая.
            if Instant::now() >= until {
                return Ok(0);
            }
            thread::sleep(Duration::from_millis(20));
        }
    }

    #[cfg(unix)]
    fn read(&mut self, buf: &mut [u8], wait: Duration) -> io::Result<usize> {
        self.0
            .set_read_timeout(Some(wait.max(Duration::from_millis(1))))?;
        match self.0.read(buf) {
            Ok(0) => Err(io::ErrorKind::UnexpectedEof.into()),
            Err(err)
                if matches!(
                    err.kind(),
                    io::ErrorKind::WouldBlock
                        | io::ErrorKind::TimedOut
                        | io::ErrorKind::Interrupted
                ) =>
            {
                Ok(0)
            }
            done => done,
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    #[test]
    fn sites_for_the_status() {
        let is = |url: &str, want: Option<&str>| assert_eq!(site(url).as_deref(), want, "{url}");
        is("https://www.youtube.com/watch?v=1", Some("youtube.com"));
        is(
            "https://user:secret@mail.example.com:8443/x",
            Some("mail.example.com"),
        );
        is("https://xn--e1afmkfd.xn--p1ai/", Some("пример.рф"));
        is("https://www.com/", Some("www.com"));
        // Домашняя сеть, IP, файлы и свои страницы — не для чужих глаз.
        for url in [
            "http://192.168.1.1/admin",
            "http://[::1]/",
            "http://localhost:3000/",
            "http://nas.local/",
            "http://router/",
            "https://wiki.corp/",
            "file:///C:/Users/me/diary.html",
            "bastion://settings",
            "about:blank",
        ] {
            is(url, None);
        }
    }

    #[test]
    fn lines_fit_discord() {
        assert_eq!(line("  a\n\tb \u{7} c "), Some("a b c".into()));
        assert_eq!(line("x"), None);
        assert_eq!(line(" \n"), None);
        assert_eq!(line(&"я".repeat(128)).unwrap(), "я".repeat(128));
        for long in ["я".repeat(129), "😀".repeat(100)] {
            let cut = line(&long).unwrap();
            assert!(cut.encode_utf16().count() <= 128);
            assert!(cut.ends_with('…'));
        }
    }

    #[test]
    fn ids() {
        assert!(valid_id("1234567890123456789"));
        for bad in ["", "123", "12345678901234567a", "123456789012345678901"] {
            assert!(!valid_id(bad), "{bad}");
        }
        assert_eq!(app_id("1234567890123456789"), Some("1234567890123456789"));
        assert!(valid_id(APP_ID));
        assert_eq!(app_id(""), Some(APP_ID));
    }

    #[test]
    fn frames_arrive_in_pieces() {
        let whole = [frame(1, &json!({"a": 1})), frame(3, &json!({}))].concat();
        let mut buf = Vec::new();
        let mut got = Vec::new();
        for byte in whole {
            buf.push(byte);
            got.extend(take_frame(&mut buf).unwrap());
        }
        assert_eq!(got, [(1, json!({"a": 1})), (3, json!({}))]);
        assert!(buf.is_empty());
        // Не Discord: длина в гигабайты.
        assert!(take_frame(&mut vec![255; 8]).is_err());
    }

    mod wire {
        use super::*;

        /// Два конца канала: наш и Discord.
        #[cfg(unix)]
        fn pipes() -> (Pipe, Pipe) {
            let (ours, theirs) = std::os::unix::net::UnixStream::pair().unwrap();
            (Pipe(ours), Pipe(theirs))
        }

        #[cfg(windows)]
        fn pipes() -> (Pipe, Pipe) {
            use std::os::windows::io::{FromRawHandle, RawHandle};
            use std::sync::atomic::{AtomicU32, Ordering};
            #[link(name = "kernel32")]
            unsafe extern "system" {
                fn CreateNamedPipeW(
                    name: *const u16,
                    open_mode: u32,
                    pipe_mode: u32,
                    instances: u32,
                    out_size: u32,
                    in_size: u32,
                    timeout: u32,
                    security: *const std::ffi::c_void,
                ) -> RawHandle;
            }
            const PIPE_ACCESS_DUPLEX: u32 = 3;
            static NEXT: AtomicU32 = AtomicU32::new(0);
            let name = format!(
                r"\\.\pipe\bastion-test-{}-{}",
                std::process::id(),
                NEXT.fetch_add(1, Ordering::Relaxed)
            );
            let wide: Vec<u16> = name.encode_utf16().chain([0]).collect();
            // SAFETY: имя заканчивается нулём и живёт дольше вызова, описатель — только наш.
            let theirs = unsafe {
                let handle = CreateNamedPipeW(
                    wide.as_ptr(),
                    PIPE_ACCESS_DUPLEX,
                    0,
                    1,
                    4096,
                    4096,
                    0,
                    std::ptr::null(),
                );
                assert!(handle as isize != -1, "{}", io::Error::last_os_error());
                std::fs::File::from_raw_handle(handle)
            };
            (Pipe::open(name.as_ref()).unwrap(), Pipe(theirs))
        }

        /// Discord на том конце сокета.
        struct Fake(Client);

        impl Fake {
            fn pair() -> (Pipe, Self) {
                let (ours, theirs) = pipes();
                let fake = Self(Client {
                    pipe: theirs,
                    buf: Vec::new(),
                    user: String::new(),
                    nonce: 0,
                });
                (ours, fake)
            }

            fn recv(&mut self) -> (u32, Value) {
                loop {
                    if let Some(got) = take_frame(&mut self.0.buf).unwrap() {
                        return got;
                    }
                    self.0.fill(ANSWER).unwrap();
                }
            }

            fn welcome(&mut self) {
                let hello = json!({"v": 1, "client_id": "42"});
                assert_eq!(self.recv(), (OP_HANDSHAKE, hello));
                let ready = json!({"cmd": "DISPATCH", "evt": "READY", "data": {"user": {"username": "nigh", "global_name": null}}});
                self.0.send(OP_FRAME, &ready).unwrap();
            }

            /// Статус, который прислал Bastion.
            fn activity(&mut self) -> Value {
                let (op, v) = self.recv();
                assert_eq!((op, &v["cmd"]), (OP_FRAME, &json!("SET_ACTIVITY")));
                assert_eq!(v["args"]["pid"], std::process::id());
                let reply = json!({"cmd": "SET_ACTIVITY", "evt": null, "nonce": v["nonce"]});
                self.0.send(OP_FRAME, &reply).unwrap();
                v["args"]["activity"].clone()
            }
        }

        fn want(details: &str) -> Option<Wanted> {
            Some(Wanted {
                app_id: "42".into(),
                activity: Activity {
                    details: details.into(),
                    state: None,
                    start: Some(7),
                },
            })
        }

        #[test]
        fn shows_updates_and_clears() {
            let (pipe, mut fake) = Fake::pair();
            let pipe = std::sync::Mutex::new(Some(pipe));
            let (tx, rx) = mpsc::channel();
            let (states, seen) = mpsc::channel();
            let worker = thread::spawn(move || {
                let connect = |id: &str| Client::start(pipe.lock().unwrap().take().unwrap(), id);
                run(&rx, &connect, |s| states.send(s).unwrap());
            });
            tx.send(want("первый")).unwrap();
            fake.welcome();
            let on = State::Connected {
                user: "nigh".into(),
            };
            assert_eq!(seen.recv_timeout(ANSWER).unwrap(), on);
            let first = json!({"details": "первый", "timestamps": {"start": 7}});
            assert_eq!(fake.activity(), first);
            // Частые смены сливаются в одну, и не раньше SEND_EVERY.
            let sent = Instant::now();
            for title in ["второй", "третий", "последний"] {
                tx.send(want(title)).unwrap();
            }
            fake.0.fill(ANSWER * 2).unwrap();
            assert!(sent.elapsed() > SEND_EVERY - Duration::from_millis(500));
            assert_eq!(fake.activity()["details"], "последний");
            // Выключили: канал закрыт, Discord убирает статус.
            tx.send(None).unwrap();
            assert_eq!(seen.recv_timeout(ANSWER).unwrap(), State::Off);
            assert!(fake.0.fill(ANSWER).is_err());
            drop(tx);
            worker.join().unwrap();
        }

        #[test]
        fn answers_pings_and_notices_the_end() {
            let (pipe, mut fake) = Fake::pair();
            let discord = thread::spawn(move || {
                fake.welcome();
                fake
            });
            let mut client = Client::start(pipe, "42").ok().unwrap();
            let mut fake = discord.join().unwrap();
            client.poll().unwrap();
            fake.0.send(OP_PING, &json!({"n": 1})).unwrap();
            client.poll().unwrap();
            assert_eq!(fake.recv(), (OP_PONG, json!({"n": 1})));
            drop(fake);
            assert!(matches!(client.poll(), Err(Fail::Gone(_))));
        }

        #[test]
        fn unknown_app() {
            let (pipe, mut fake) = Fake::pair();
            let close = json!({"code": 4000, "message": "Invalid Client ID"});
            fake.0.send(OP_CLOSE, &close).unwrap();
            assert!(matches!(Client::start(pipe, "42"), Err(Fail::BadId)));
        }
    }
}
