//! Сайт не открылся или сломался: как это заметить и что предложить.
//!
//! Сеть подвела — об этом говорит движок (`error_page`, на Windows `NavigationCompleted`).
//! Остальное видно по самой странице: через несколько секунд после загрузки у неё
//! спрашивают ([`PROBE`]), пустая ли она, пустила ли, просит ли выключить блокировщик.
//! Предлагаем только то, что может помочь: блокировщик ни при чём, если он ничего не
//! остановил, а прокси — если он выключен. Всё, что здесь выключают, — только для этого
//! сайта, и это можно вернуть одной кнопкой (см. `app::trouble`).

use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use super::{TabId, error_page};

/// Скрипт-вопрос странице; ответ — [`Look`].
pub const PROBE: &str = include_str!("trouble.js");

/// Через сколько смотрим на страницу после загрузки и ещё раз после первого взгляда: чтобы
/// не принять за поломку страницу, которая ещё рисуется, и проверку, которая проходит сама.
pub const LOOKS: [Duration; 2] = [Duration::from_millis(3500), Duration::from_millis(5500)];
/// Страница столько грузится и всё ещё пуста — сайт не отвечает.
pub const SLOW: Duration = Duration::from_secs(25);
/// Столько раз подряд открылась одна и та же страница за [`LOOP_TIME`] — ходит по кругу.
const LOOP: usize = 5;
const LOOP_TIME: Duration = Duration::from_secs(25);
/// Сколько цепочек Tor пробуем подряд, пока сайт не ответит. vsthemes.org пускал с 4–6
/// адресов Tor из десяти: одной новой цепочки мало, а восьми почти всегда хватает.
pub const CIRCUITS: u8 = 8;
/// Сколько ждём ответа с одной цепочкой. С отвергнутого адреса соединение часто просто
/// молчит, а движок ждал бы его минутами.
pub const CIRCUIT_WAIT: Duration = Duration::from_secs(if cfg!(windows) { 20 } else { 30 });
/// Отказ сразу после смены цепочки — от прежнего, только что разорванного соединения.
pub const CIRCUIT_SETTLE: Duration = Duration::from_millis(700);
/// Столько после отказа начавшаяся загрузка — наша же страница ошибки.
pub const OWN_PAGE: Duration = Duration::from_millis(1500);

/// Что приходит в главный цикл.
#[derive(Debug)]
pub enum Event {
    /// Пора посмотреть на страницу. `load` — какая это загрузка вкладки, `round` — который раз.
    Due { tab: TabId, load: u64, round: usize },
    /// Ответ страницы.
    Seen {
        tab: TabId,
        load: u64,
        round: usize,
        /// Код ответа от движка, если страница его не знает (WebKit).
        status: u16,
        raw: String,
    },
    /// С цепочкой Tor номер `attempt` сайт так и не ответил ([`CIRCUIT_WAIT`]).
    Circuit { tab: TabId, attempt: u8 },
    /// Страница не открылась вовсе.
    Failed { tab: TabId, kind: error_page::Kind },
}

/// Что не так с сайтом.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Trouble {
    /// Не пустил: 403, «Access Denied», проверка, которая не проходит.
    Refused,
    /// Пустая страница или вместо неё ошибка скрипта.
    Blank,
    /// Просит выключить блокировщик.
    Adwall,
    /// Картинки не загрузились.
    Images,
    /// Загружается снова и снова.
    Loop,
    /// Ошибка на самом сайте (5xx).
    Down,
    /// Не отвечает: страница грузится слишком долго.
    Slow,
    /// Сеть: адрес не нашёлся, соединение оборвалось.
    Offline,
    /// Сертификат сайта не прошёл проверку.
    Certificate,
    /// Прокси не отвечает.
    Proxy,
    /// Так сказал человек («Сайт не работает?» в окошке щита).
    Asked,
}

/// Что можно сделать.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Step {
    /// Не блокировать рекламу и слежку на сайте.
    NoBlock,
    /// Не подменять и не скрывать данные о браузере на сайте.
    NoSpoof,
    /// И то и другое.
    NoShield,
    /// Открывать сайт мимо прокси или WARP.
    Direct,
    /// Сайт ходил мимо прокси: открыть его через прокси или WARP, как остальные.
    Proxied,
    /// Включить WARP.
    Warp,
    /// Построить новую цепочку Tor.
    Circuit,
    /// Просто открыть ещё раз.
    Retry,
}

/// Как страница выглядит (ответ [`PROBE`]).
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(default)]
pub struct Look {
    /// Код ответа сайта; 0 — движок его не сказал.
    pub status: u16,
    /// Сколько видимого текста (считаем до 1500 знаков).
    pub text: u32,
    /// Видна картинка, видео, фрейм.
    pub media: bool,
    pub input: bool,
    /// Сколько видно «косточек» — серых полосок вместо ещё не загруженного.
    pub bones: u32,
    /// Картинки, которые не загрузились и которые загрузились.
    pub dead: u32,
    pub alive: u32,
    /// `refused`, `down`, `crashed`, `adwall` или пусто.
    pub says: String,
}

/// Код ответа, с которым открылась страница. В WebKit скрипт страницы его не видит, на Linux
/// его говорит сам движок; 0 — узнать негде.
#[cfg(target_os = "linux")]
pub fn status(webview: &wry::WebView) -> u16 {
    use webkit2gtk::{URIResponseExt, WebResourceExt, WebViewExt};
    use wry::WebViewExtUnix;
    webview
        .webview()
        .main_resource()
        .and_then(|page| page.response())
        .and_then(|response| u16::try_from(response.status_code()).ok())
        .unwrap_or_default()
}

#[cfg(not(target_os = "linux"))]
pub fn status(_: &wry::WebView) -> u16 {
    0
}

impl Look {
    pub fn parse(raw: &str) -> Option<Self> {
        serde_json::from_str(raw).ok()
    }

    /// Что не так; `None` — страница выглядит обычной.
    pub fn trouble(&self) -> Option<Trouble> {
        let short = self.text < 1200;
        if self.says == "refused" || (matches!(self.status, 403 | 429) && short) {
            return Some(Trouble::Refused);
        }
        if self.says == "adwall" {
            return Some(Trouble::Adwall);
        }
        if self.says == "down" || ((500..600).contains(&self.status) && short) {
            return Some(Trouble::Down);
        }
        let empty = self.text < 25 && !self.media && !self.input;
        // Отказ и ни слова о нём: проверка «вы не робот» не приняла браузер, и человек
        // смотрит на белую страницу (otto.de, код 400).
        if empty && self.status >= 400 && !matches!(self.status, 401 | 404 | 410) {
            return Some(Trouble::Refused);
        }
        // 404 и похожие: сайт сам сказал, что страницы нет.
        if self.status >= 400 {
            return None;
        }
        let bones = self.bones >= 4 && self.text < 400;
        if empty || bones || self.says == "crashed" {
            return Some(Trouble::Blank);
        }
        (self.dead >= 8 && self.dead * 10 >= (self.dead + self.alive) * 6)
            .then_some(Trouble::Images)
    }
}

/// Что сейчас действует на сайте: от этого зависит, что предлагать.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Facts {
    /// Блокировщик на сайте включён и что-то остановил.
    pub blocked: bool,
    /// Блокировщик на сайте включён.
    pub blocker: bool,
    /// Защита от слежки на сайте включена.
    pub shield: bool,
    pub via: Via,
}

/// Как вкладки ходят в сеть.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Via {
    /// Напрямую, WARP не поставлен.
    #[default]
    Plain,
    /// Напрямую, но WARP под рукой.
    WarpReady,
    Warp,
    /// Свой прокси.
    Custom,
    /// Сайт уже ходит мимо прокси.
    Bypassed,
    Tor,
}

impl Trouble {
    pub fn of_failure(kind: error_page::Kind) -> Self {
        use error_page::Kind;
        match kind {
            Kind::Certificate => Self::Certificate,
            Kind::Proxy => Self::Proxy,
            Kind::Timeout => Self::Slow,
            Kind::Offline | Kind::Tls | Kind::Dns | Kind::Other => Self::Offline,
        }
    }

    /// Сайт не ответил вовсе, а не ответил отказом: дело может быть в адресе.
    pub fn silent(self) -> bool {
        matches!(self, Self::Offline | Self::Slow | Self::Proxy)
    }

    /// Что предложить: сначала то, что помогает чаще. Пусто — помочь нечем.
    /// `tried` — что уже не помогло.
    pub fn steps(self, facts: Facts, tried: &[Step]) -> Vec<Step> {
        let net = |out: &mut Vec<Step>| match facts.via {
            Via::Warp | Via::Custom => out.push(Step::Direct),
            Via::Tor => out.push(Step::Circuit),
            Via::Bypassed => out.push(Step::Proxied),
            Via::Plain | Via::WarpReady => {}
        };
        let mut out = Vec::new();
        match self {
            Self::Refused => {
                if facts.shield {
                    out.push(Step::NoSpoof);
                }
                net(&mut out);
            }
            Self::Blank | Self::Loop | Self::Asked => {
                if facts.blocked || (self == Self::Asked && facts.blocker) {
                    out.push(Step::NoBlock);
                }
                if facts.shield {
                    out.push(Step::NoSpoof);
                }
                net(&mut out);
            }
            Self::Adwall | Self::Images => {
                if facts.blocker && (self == Self::Adwall || facts.blocked) {
                    out.push(Step::NoBlock);
                }
            }
            Self::Down => {
                out.push(Step::Retry);
                net(&mut out);
            }
            Self::Slow | Self::Offline | Self::Proxy => {
                out.push(Step::Retry);
                net(&mut out);
                if facts.via == Via::WarpReady {
                    out.push(Step::Warp);
                }
            }
            // Поддельный сертификат — причина не ходить на сайт, а не обходить проверку.
            Self::Certificate => out.push(Step::Retry),
        }
        // Другая цепочка Tor — каждый раз другой адрес: пробовать можно снова.
        out.retain(|step| matches!(step, Step::Retry | Step::Circuit) || !tried.contains(step));
        // По отдельности не помогло — вместе.
        if tried.contains(&Step::NoBlock)
            && tried.contains(&Step::NoSpoof)
            && !tried.contains(&Step::NoShield)
        {
            out.insert(0, Step::NoShield);
        }
        out
    }
}

/// Загрузки вкладки: считает их и замечает хождение по кругу.
#[derive(Debug, Default)]
pub struct Loads {
    /// Номер загрузки: ответы про прошлую страницу не считаются.
    pub load: u64,
    /// Когда и какая загрузка не удалась: на экране страница ошибки, а не сайт.
    failed: Option<(Instant, u64)>,
    recent: Vec<(Instant, String)>,
}

impl Loads {
    /// Началась загрузка `url`. `true` — та же страница открывается уже который раз подряд.
    pub fn started(&mut self, url: &str, now: Instant) -> bool {
        self.load += 1;
        // Своя страница ошибки (Linux, Mac) приходит отдельной загрузкой сразу за отказом.
        // У WebView2 страница ошибки приходит до отказа: за ним — уже новая попытка.
        self.failed = self
            .failed
            .filter(|(at, _)| !cfg!(windows) && now.duration_since(*at) < OWN_PAGE)
            .map(|(at, _)| (at, self.load));
        let page = url.split(['?', '#']).next().unwrap_or(url);
        self.recent
            .retain(|(at, seen)| now.duration_since(*at) < LOOP_TIME && seen == page);
        self.recent.push((now, page.to_owned()));
        self.recent.len() == LOOP
    }

    /// Страница всё ещё ходит по кругу: открывается снова и снова без человека.
    pub fn looping(&self) -> bool {
        self.recent.len() >= LOOP
    }

    /// Человек сам обновляет страницу или щёлкает ссылки: это не хождение по кругу.
    pub fn by_hand(&mut self) {
        self.recent.clear();
    }

    /// Страница не открылась.
    pub fn fail(&mut self, now: Instant) {
        self.failed = Some((now, self.load));
    }

    /// На экране страница ошибки.
    pub fn failed(&self) -> bool {
        self.failed.is_some_and(|(_, load)| load == self.load)
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;

    fn look(raw: &str) -> Option<Trouble> {
        Look::parse(raw).unwrap().trouble()
    }

    #[test]
    fn ordinary_pages_are_fine() {
        for raw in [
            r#"{"status":200,"text":1500,"media":true,"input":true,"bones":0,"dead":3,"alive":40,"says":""}"#,
            // Плеер или игра: текста нет, но видно видео.
            r#"{"status":200,"text":0,"media":true}"#,
            // Поисковик: одно поле.
            r#"{"status":200,"text":10,"input":true}"#,
            // Нет такой страницы.
            r#"{"status":404,"text":5}"#,
            // Окошко «логин и пароль» закрыли, или сайт объяснил отказ словами.
            r#"{"status":401,"text":0}"#,
            r#"{"status":400,"text":200}"#,
            // Код ответа движок не сказал.
            r#"{"status":0,"text":300}"#,
            // Лента: пара заглушек среди текста.
            r#"{"status":200,"text":1500,"bones":12}"#,
            // Длинная статья на странице с кодом 403.
            r#"{"status":403,"text":1500}"#,
        ] {
            assert_eq!(look(raw), None, "{raw}");
        }
        assert!(Look::parse("null").is_none() && Look::parse("").is_none());
    }

    #[test]
    fn broken_pages_are_noticed() {
        for (raw, want) in [
            (r#"{"status":200,"text":0}"#, Trouble::Blank),
            (
                r#"{"status":200,"text":120,"media":true,"bones":9}"#,
                Trouble::Blank,
            ),
            (
                r#"{"status":200,"text":90,"says":"crashed"}"#,
                Trouble::Blank,
            ),
            (r#"{"status":403,"text":150}"#, Trouble::Refused),
            (r#"{"status":400,"text":0}"#, Trouble::Refused),
            (
                r#"{"status":200,"text":300,"says":"refused"}"#,
                Trouble::Refused,
            ),
            (
                r#"{"status":200,"text":1500,"says":"adwall"}"#,
                Trouble::Adwall,
            ),
            (r#"{"status":503,"text":60}"#, Trouble::Down),
            (r#"{"status":0,"text":60,"says":"down"}"#, Trouble::Down),
            (
                r#"{"status":200,"text":1500,"media":true,"dead":95,"alive":10}"#,
                Trouble::Images,
            ),
        ] {
            assert_eq!(look(raw), Some(want), "{raw}");
        }
    }

    #[test]
    fn offers_only_what_can_help() {
        let all = Facts {
            blocked: true,
            blocker: true,
            shield: true,
            via: Via::Warp,
        };
        let none = Facts::default();
        assert_eq!(
            Trouble::Blank.steps(all, &[]),
            [Step::NoBlock, Step::NoSpoof, Step::Direct]
        );
        assert_eq!(
            Trouble::Refused.steps(all, &[]),
            [Step::NoSpoof, Step::Direct]
        );
        // Защита ни при чём — и предлагать нечего.
        assert!(Trouble::Blank.steps(none, &[]).is_empty());
        assert!(Trouble::Refused.steps(none, &[]).is_empty());
        assert!(Trouble::Adwall.steps(none, &[]).is_empty());
        assert_eq!(Trouble::Offline.steps(none, &[]), [Step::Retry]);
        let ready = Facts {
            via: Via::WarpReady,
            ..none
        };
        assert_eq!(
            Trouble::Offline.steps(ready, &[]),
            [Step::Retry, Step::Warp]
        );
        let tor = Facts {
            via: Via::Tor,
            ..all
        };
        assert_eq!(
            Trouble::Refused.steps(tor, &[]),
            [Step::NoSpoof, Step::Circuit]
        );
        // Не помогла одна цепочка — может помочь другая.
        assert!(
            Trouble::Offline
                .steps(tor, &[Step::Circuit])
                .contains(&Step::Circuit)
        );
        // Мимо Tor не предлагаем никогда.
        for trouble in [Trouble::Blank, Trouble::Offline, Trouble::Asked] {
            assert!(!trouble.steps(tor, &[]).contains(&Step::Direct));
        }
        assert_eq!(Trouble::Certificate.steps(all, &[]), [Step::Retry]);
        // Мимо WARP сайт не открылся: предлагаем вернуть его в WARP, а не ещё раз мимо.
        let bypassed = Facts {
            via: Via::Bypassed,
            ..none
        };
        assert_eq!(
            Trouble::Offline.steps(bypassed, &[]),
            [Step::Retry, Step::Proxied]
        );
        assert_eq!(Trouble::Refused.steps(bypassed, &[]), [Step::Proxied]);
    }

    #[test]
    fn next_step_after_a_failed_one() {
        let facts = Facts {
            blocked: true,
            blocker: true,
            shield: true,
            via: Via::Plain,
        };
        assert_eq!(
            Trouble::Blank.steps(facts, &[Step::NoBlock]),
            [Step::NoSpoof]
        );
        assert_eq!(
            Trouble::Blank.steps(facts, &[Step::NoBlock, Step::NoSpoof]),
            [Step::NoShield]
        );
        assert!(
            Trouble::Blank
                .steps(facts, &[Step::NoBlock, Step::NoSpoof, Step::NoShield])
                .is_empty()
        );
    }

    #[test]
    fn same_page_again_and_again() {
        let mut loads = Loads::default();
        let start = Instant::now();
        let at = |s| start + Duration::from_secs(s);
        for s in 0..4 {
            assert!(!loads.started("https://a.example/?n=1", at(s)));
        }
        assert!(loads.started("https://a.example/?n=2", at(4)));
        // Уже сказали — второй раз не говорим, но круг ещё не кончился.
        assert!(!loads.started("https://a.example/", at(5)));
        assert!(loads.looping());
        loads.by_hand();
        assert!(!loads.looping());
        // Человек сам жмёт «Обновить».
        let mut hand = Loads::default();
        for s in 0..9 {
            hand.by_hand();
            assert!(!hand.started("https://a.example/", at(s)));
        }
        let mut calm = Loads::default();
        for s in 0..9 {
            assert!(!calm.started("https://a.example/", at(s * 10)));
        }
    }

    #[test]
    fn error_page_is_not_the_site() {
        let mut loads = Loads::default();
        let start = Instant::now();
        loads.started("https://a.example/", start);
        assert!(!loads.failed());
        loads.fail(start);
        assert!(loads.failed());
        // Своя страница ошибки — следом, потом человек открыл сайт снова.
        loads.started("https://a.example/", start + Duration::from_millis(50));
        assert_eq!(loads.failed(), !cfg!(windows));
        loads.started("https://a.example/", start + Duration::from_secs(5));
        assert!(!loads.failed());
    }
}
