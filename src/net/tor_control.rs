//! Цепочка Tor: через какие узлы идут страницы и цела ли она.
//!
//! Спрашиваем сам `tor` по его порту управления (control-spec). Порт слушает только
//! 127.0.0.1, пароль — файл `control_auth_cookie` в папке данных. Страна узла — из базы
//! GeoIP, которая лежит рядом с `tor`: в сеть за ней не ходим.
//!
//! Соединения вкладок `tor` узнаёт по паролю SOCKS5 (см. «новая цепочка» в [`super::tor`]),
//! по нему же находим их цепочку.

use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write as _},
    net::{IpAddr, SocketAddr, TcpStream},
    path::Path,
    thread,
    time::Duration,
};

use serde::Serialize;

/// Узел цепочки.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Hop {
    /// Имя, которое узлу дал владелец.
    pub name: String,
    /// `None` — мост: его адрес `tor` не сообщает.
    pub ip: Option<IpAddr>,
    /// Код страны (`de`); `None` — в базе нет.
    pub country: Option<String>,
}

/// Что случилось с цепочкой соединений, вошедших с паролем `key`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    Built {
        key: String,
        hops: Vec<Hop>,
    },
    /// Закрылась сама: ею давно не пользовались.
    Gone {
        key: String,
    },
    /// Прервалась: отключился узел или связь с ним.
    Broken {
        key: String,
        reason: String,
    },
}

/// Строка о цепочке: из события `CIRC` или из `circuit-status`.
#[derive(Debug, PartialEq, Eq)]
struct Circuit {
    id: String,
    status: String,
    /// Отпечаток и имя каждого узла.
    path: Vec<(String, String)>,
    /// Пароль SOCKS5; `None` — цепочка пока ничья или служебная.
    key: Option<String>,
    reason: Option<String>,
}

/// `12 BUILT $FP~name,$FP=name PURPOSE=GENERAL SOCKS_USERNAME="bastion" SOCKS_PASSWORD="…"`
fn circuit(line: &str) -> Option<Circuit> {
    let mut words = line.split_ascii_whitespace().peekable();
    let id = words.next()?.to_string();
    let status = words.next()?.to_string();
    let path = match words.peek() {
        Some(word) if word.starts_with('$') => words
            .next()?
            .split(',')
            .filter_map(|node| {
                let node = node.strip_prefix('$')?;
                let (print, name) = node.split_once(['~', '=']).unwrap_or((node, ""));
                Some((print.to_string(), name.to_string()))
            })
            .collect(),
        _ => Vec::new(),
    };
    let mut fields: HashMap<&str, &str> = words.filter_map(|word| word.split_once('=')).collect();
    Some(Circuit {
        id,
        status,
        path,
        key: fields
            .remove("SOCKS_PASSWORD")
            .map(|v| v.trim_matches('"').to_string())
            .filter(|v| !v.is_empty()),
        reason: fields.remove("REASON").map(str::to_string),
    })
}

/// Цепочку закрыли не из-за обрыва: ею не пользуются или об этом попросили.
fn quiet(reason: Option<&str>) -> bool {
    matches!(reason, None | Some("FINISHED" | "REQUESTED" | "NONE"))
}

/// Разговор с `tor`: команды и события, которые приходят между ответами.
struct Control {
    input: BufReader<TcpStream>,
    output: TcpStream,
    events: Vec<String>,
}

fn broken(text: impl Into<String>) -> std::io::Error {
    std::io::Error::other(text.into())
}

impl Control {
    fn open(addr: SocketAddr, cookie: &[u8]) -> std::io::Result<Self> {
        let output = TcpStream::connect_timeout(&addr, Duration::from_secs(5))?;
        let mut control = Self {
            input: BufReader::new(output.try_clone()?),
            output,
            events: Vec::new(),
        };
        let hex: String = cookie.iter().map(|b| format!("{b:02x}")).collect();
        control.ask(&format!("AUTHENTICATE {hex}"))?;
        Ok(control)
    }

    /// Ответ из одной или нескольких строк: `250-…`, `250+…` с данными до точки, `250 …`.
    fn reply(&mut self) -> std::io::Result<(bool, Vec<String>)> {
        let mut out = Vec::new();
        loop {
            let line = self.line()?;
            let (Some(code), Some(kind)) = (line.get(..3), line.get(3..4)) else {
                return Err(broken("непонятный ответ tor"));
            };
            let (event, good) = (code == "650", code.starts_with('2'));
            let text = line[4..].to_string();
            let last = kind == " ";
            if kind == "+" {
                out.push(text);
                loop {
                    let data = self.line()?;
                    if data == "." {
                        break;
                    }
                    out.push(data);
                }
                continue;
            }
            out.push(text);
            if last {
                return if event {
                    self.events.append(&mut out);
                    Ok((true, Vec::new()))
                } else if good {
                    Ok((false, out))
                } else {
                    Err(broken(out.join(" ")))
                };
            }
        }
    }

    fn line(&mut self) -> std::io::Result<String> {
        let mut line = String::new();
        if self.input.read_line(&mut line)? == 0 {
            return Err(std::io::ErrorKind::UnexpectedEof.into());
        }
        Ok(line.trim_end().to_string())
    }

    fn ask(&mut self, command: &str) -> std::io::Result<Vec<String>> {
        self.output.write_all(format!("{command}\r\n").as_bytes())?;
        loop {
            let (event, lines) = self.reply()?;
            if !event {
                return Ok(lines);
            }
        }
    }

    /// Следующее событие.
    fn event(&mut self) -> std::io::Result<String> {
        while self.events.is_empty() {
            self.reply()?;
        }
        Ok(self.events.remove(0))
    }

    fn hop(&mut self, print: &str, name: &str) -> Hop {
        // `r имя отпечаток дайджест дата время IP порт порт`
        let ip = self
            .ask(&format!("GETINFO ns/id/{print}"))
            .ok()
            .and_then(|lines| {
                let r = lines.iter().find_map(|l| l.strip_prefix("r "))?;
                r.split_ascii_whitespace().nth(5)?.parse::<IpAddr>().ok()
            });
        let country = ip
            .and_then(|ip| self.ask(&format!("GETINFO ip-to-country/{ip}")).ok())
            .and_then(|lines| Some(lines.first()?.split_once('=')?.1.to_string()))
            .filter(|code| code.len() == 2 && code.bytes().all(|b| b.is_ascii_lowercase()));
        Hop {
            name: name.to_string(),
            ip,
            country,
        }
    }

    fn circuits(&mut self) -> std::io::Result<Vec<Circuit>> {
        // Одна цепочка приходит строкой `circuit-status=…`, несколько — блоком.
        Ok(self
            .ask("GETINFO circuit-status")?
            .iter()
            .filter_map(|line| circuit(line.strip_prefix("circuit-status=").unwrap_or(line)))
            .collect())
    }
}

/// Пароль порта управления: новый при каждом запуске `tor`.
pub const COOKIE: &str = "control_auth_cookie";

/// Готовые цепочки вкладок: пароль → номер. Страницы идут по самой новой.
type Known = HashMap<String, String>;

/// Следит за цепочками, пока жив `tor`. Звать в своём потоке.
pub fn watch(addr: SocketAddr, data: &Path, notify: &dyn Fn(Change)) -> std::io::Result<()> {
    let file = data.join(COOKIE);
    let mut cookie = std::fs::read(&file);
    for _ in 0..20 {
        if cookie.is_ok() {
            break;
        }
        thread::sleep(Duration::from_millis(100));
        cookie = std::fs::read(&file);
    }
    let mut control = Control::open(addr, &cookie?)?;
    // Одна цепочка на вкладки вместо пары сразу: показываем ровно ту, по которой идут
    // страницы. Старый tor такой настройки не знает — у него и пар нет.
    let _ = control.ask("SETCONF ConfluxEnabled=0");
    control.ask("SETEVENTS CIRC STREAM")?;
    let mut known = Known::new();
    loop {
        let event = control.event()?;
        if let Some(line) = event.strip_prefix("CIRC ") {
            let Some(now) = circuit(line) else { continue };
            if matches!(now.status.as_str(), "CLOSED" | "FAILED") {
                let Some(key) = known
                    .iter()
                    .find(|(_, id)| **id == now.id)
                    .map(|(key, _)| key.clone())
                else {
                    continue;
                };
                known.remove(&key);
                notify(match now.reason {
                    reason if quiet(reason.as_deref()) => Change::Gone { key },
                    reason => Change::Broken {
                        key,
                        reason: reason.unwrap_or_default(),
                    },
                });
            }
        } else if event.starts_with("STREAM ") && event.contains(" SUCCEEDED ") {
            // Соединение пошло по цепочке: какой она стала для своего пароля.
            for now in control.circuits()? {
                let Some(key) = now.key else { continue };
                if now.status != "BUILT" || known.get(&key).is_some_and(|id| !newer(&now.id, id)) {
                    continue;
                }
                let hops = now
                    .path
                    .iter()
                    .map(|(print, name)| control.hop(print, name))
                    .collect();
                known.insert(key.clone(), now.id);
                notify(Change::Built { key, hops });
            }
        }
    }
}

/// Номера цепочек только растут.
fn newer(a: &str, b: &str) -> bool {
    a.parse::<u64>().unwrap_or(0) > b.parse::<u64>().unwrap_or(0)
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use std::{net::TcpListener, sync::mpsc};

    use super::*;

    #[test]
    fn reads_circuits() {
        let line = "7 BUILT $AAAA~guard,$BBBB=middle,$CCCC BUILD_FLAGS=IS_INTERNAL,NEED_CAPACITY \
                    PURPOSE=GENERAL SOCKS_USERNAME=\"bastion\" SOCKS_PASSWORD=\"k1\"";
        let c = circuit(line).unwrap();
        assert_eq!((c.id.as_str(), c.status.as_str()), ("7", "BUILT"));
        assert_eq!(
            c.path,
            [("AAAA", "guard"), ("BBBB", "middle"), ("CCCC", "")]
                .map(|(a, b)| (a.to_string(), b.to_string()))
        );
        assert_eq!(c.key.as_deref(), Some("k1"));
        let c = circuit("8 LAUNCHED PURPOSE=GENERAL").unwrap();
        assert!(c.path.is_empty() && c.key.is_none());
        assert_eq!(circuit(""), None);
        assert!(newer("10", "9") && !newer("9", "10"));
    }

    #[test]
    fn only_a_real_break_counts() {
        assert!(quiet(Some("FINISHED")) && quiet(Some("REQUESTED")) && quiet(None));
        assert!(!quiet(Some("DESTROYED")) && !quiet(Some("CHANNEL_CLOSED")));
    }

    /// Поддельный `tor`: цепочка строится, показывается с адресами и странами, потом рвётся.
    #[test]
    fn follows_a_chain_until_it_breaks() {
        let dir = tempfile::tempdir().unwrap();
        std::fs::write(dir.path().join(COOKIE), [0xab; 32]).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = listener.local_addr().unwrap();
        let server = thread::spawn(move || {
            let (mut out, _) = listener.accept().unwrap();
            let input = BufReader::new(out.try_clone().unwrap());
            for line in input.lines().map_while(Result::ok) {
                let answer = match line.as_str() {
                    l if l.starts_with("AUTHENTICATE abab") => "250 OK\r\n",
                    "SETCONF ConfluxEnabled=0" => "552 Unrecognized option\r\n",
                    "SETEVENTS CIRC STREAM" => {
                        "250 OK\r\n650 CIRC 4 BUILT $AA~a\r\n650 STREAM 9 SUCCEEDED 5 x.example:443\r\n"
                    }
                    "GETINFO circuit-status" => {
                        "250+circuit-status=\r\n4 BUILT $AA~a PURPOSE=GENERAL\r\n\
                         5 BUILT $AA~a,$BB~b PURPOSE=GENERAL SOCKS_PASSWORD=\"k\"\r\n.\r\n250 OK\r\n"
                    }
                    // Событие вклинилось перед ответом.
                    "GETINFO ns/id/AA" => {
                        "650 CIRC 5 CLOSED $AA~a,$BB~b REASON=DESTROYED REMOTE_REASON=FINISHED\r\n\
                         250+ns/id/AA=\r\nr a xx yy 2026-12-24 10:00:00 192.0.2.7 443 0\r\ns Fast\r\n.\r\n250 OK\r\n"
                    }
                    "GETINFO ip-to-country/192.0.2.7" => {
                        "250-ip-to-country/192.0.2.7=de\r\n250 OK\r\n"
                    }
                    _ => "552 Unrecognized key\r\n",
                };
                out.write_all(answer.as_bytes()).unwrap();
                if line == "GETINFO ns/id/BB" {
                    break;
                }
            }
        });
        let (tx, rx) = mpsc::channel();
        assert!(watch(addr, dir.path(), &|c| tx.send(c).unwrap()).is_err());
        server.join().unwrap();
        let hop = |name: &str, ip: Option<&str>, country: Option<&str>| Hop {
            name: name.into(),
            ip: ip.map(|ip| ip.parse().unwrap()),
            country: country.map(Into::into),
        };
        let key = || "k".to_string();
        assert_eq!(
            rx.try_iter().collect::<Vec<_>>(),
            [
                Change::Built {
                    key: key(),
                    hops: vec![
                        hop("a", Some("192.0.2.7"), Some("de")),
                        hop("b", None, None)
                    ]
                },
                Change::Broken {
                    key: key(),
                    reason: "DESTROYED".into()
                },
            ]
        );
    }
}
