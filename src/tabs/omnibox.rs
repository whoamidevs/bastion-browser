//! Разбор ввода адресной строки: адрес или поиск в выбранной поисковой системе.

use std::{
    net::Ipv4Addr,
    sync::{Mutex, PoisonError},
    time::{Duration, Instant},
};

use serde::{Deserialize, Deserializer, Serialize};
use url::{Url, form_urlencoded};

use super::TabId;
use crate::ipc::MAX_INPUT;

/// Внутренний адрес новой вкладки. Такая вкладка не создаёт webview вообще.
pub const NEWTAB: &str = "bastion://newtab";
/// Самый длинный свой адрес поиска.
pub const MAX_TEMPLATE: usize = 1024;
const AI_BASE: &str = "https://www.google.com/search";
/// Стартовая страница AI Mode без запроса.
pub const AI_HOME: &str = "https://www.google.com/search?udm=50";

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Target {
    Url(String),
    Search(String),
}

impl Target {
    pub fn into_url(self, search: Search) -> String {
        match self {
            Target::Url(u) => u,
            Target::Search(q) => search_url(&q, search),
        }
    }
}

/// Поисковая система адресной строки. В настройках хранится строкой:
/// duckduckgo, google, yandex, bing, brave, startpage, ecosia или custom.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    #[default]
    DuckDuckGo,
    Google,
    Yandex,
    Bing,
    Brave,
    Startpage,
    Ecosia,
    /// Свой адрес с `%s` на месте запроса.
    Custom,
}

impl Engine {
    const BUILT_IN: [Engine; 7] = [
        Engine::DuckDuckGo,
        Engine::Google,
        Engine::Yandex,
        Engine::Bing,
        Engine::Brave,
        Engine::Startpage,
        Engine::Ecosia,
    ];

    /// Адрес страницы результатов без запроса.
    fn base(self) -> &'static str {
        match self {
            Engine::DuckDuckGo | Engine::Custom => "https://duckduckgo.com/",
            Engine::Google => "https://www.google.com/search",
            Engine::Yandex => "https://yandex.ru/search/",
            Engine::Bing => "https://www.bing.com/search",
            Engine::Brave => "https://search.brave.com/search",
            Engine::Startpage => "https://www.startpage.com/sp/search",
            Engine::Ecosia => "https://www.ecosia.org/search",
        }
    }

    /// В каком параметре адреса лежит запрос.
    fn param(self) -> &'static str {
        match self {
            Engine::Yandex => "text",
            Engine::Startpage => "query",
            _ => "q",
        }
    }

    /// Домен этой системы. Путь проверяет [`Engine::owns`].
    fn on_host(self, host: &str) -> bool {
        let host = host.strip_prefix("www.").unwrap_or(host);
        match self {
            Engine::DuckDuckGo => domain(host, "duckduckgo.com"),
            Engine::Google => brand(host, "google"),
            Engine::Yandex => brand(host, "yandex") || host == "ya.ru",
            Engine::Bing => domain(host, "bing.com"),
            Engine::Brave => host == "search.brave.com",
            Engine::Startpage => domain(host, "startpage.com"),
            Engine::Ecosia => domain(host, "ecosia.org"),
            Engine::Custom => false,
        }
    }

    /// Страница результатов этой системы: домен и путь.
    fn owns(self, host: &str, path: &str) -> bool {
        let search = path.trim_end_matches('/') == "/search";
        self.on_host(host)
            && match self {
                Engine::DuckDuckGo => true,
                Engine::Startpage => {
                    search || matches!(path, "/sp/search" | "/do/search" | "/do/dsearch")
                }
                _ => search,
            }
    }
}

/// Неизвестная система (или мусор в файле настроек) — DuckDuckGo,
/// а не отказ читать все настройки целиком.
pub fn lenient_engine<'de, D: Deserializer<'de>>(d: D) -> Result<Engine, D::Error> {
    let v = serde_json::Value::deserialize(d)?;
    Ok(Engine::deserialize(v).unwrap_or_default())
}

/// Куда уходит поиск: система из настроек и свой адрес для `Engine::Custom`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Search<'a> {
    pub engine: Engine,
    pub custom: &'a str,
}

impl Default for Search<'_> {
    fn default() -> Self {
        Self {
            engine: Engine::DuckDuckGo,
            custom: "",
        }
    }
}

/// Свой адрес поиска: http(s), с `%s` на месте запроса, и запрос не может
/// поменять сайт (`%s` только в пути или параметрах).
pub fn valid_template(template: &str) -> bool {
    if template.len() > MAX_TEMPLATE || !template.contains("%s") {
        return false;
    }
    let host = |fill: &str| {
        Url::parse(&template.replace("%s", fill))
            .ok()
            .filter(|u| matches!(u.scheme(), "http" | "https"))
            .and_then(|u| u.host_str().map(str::to_string))
    };
    host("a").is_some_and(|a| host("b").is_some_and(|b| a == b))
}

fn domain(host: &str, name: &str) -> bool {
    host == name
        || host
            .strip_suffix(name)
            .is_some_and(|sub| sub.ends_with('.'))
}

/// `google.com`, `google.ru`, `google.co.uk`: имя и короткая доменная зона.
fn brand(host: &str, name: &str) -> bool {
    host.strip_prefix(name)
        .and_then(|rest| rest.strip_prefix('.'))
        .is_some_and(|zone| {
            !zone.is_empty()
                && zone.len() <= 6
                && zone.split('.').count() <= 2
                && zone
                    .split('.')
                    .all(|l| !l.is_empty() && l.chars().all(|c| c.is_ascii_lowercase()))
        })
}

fn clean(q: &str) -> Option<String> {
    let q = q.trim();
    (!q.is_empty()).then(|| q.to_string())
}

/// Домен одной из поисковых систем. Быстрая проверка перед [`search_query`].
pub fn is_search_host(host: &str) -> bool {
    Engine::BUILT_IN.into_iter().any(|e| e.on_host(host))
}

/// Запрос со страницы результатов любой поддерживаемой системы или своего адреса
/// (`custom` — шаблон с `%s`, пустой — без него). AI Mode Google поиском не считается.
pub fn search_query(url: &str, custom: &str) -> Option<String> {
    let u = Url::parse(url).ok()?;
    if !matches!(u.scheme(), "http" | "https") {
        return None;
    }
    let host = u.host_str()?;
    if let Some(engine) = Engine::BUILT_IN
        .into_iter()
        .find(|e| e.owns(host, u.path()))
    {
        if engine == Engine::Google && u.query_pairs().any(|(k, v)| k == "udm" && v == "50") {
            return None;
        }
        // Старые ссылки Startpage передают запрос в `q`.
        let keys: &[&str] = match engine {
            Engine::Startpage => &["query", "q"],
            _ => &[engine.param()],
        };
        return keys
            .iter()
            .find_map(|key| u.query_pairs().find(|(k, _)| k == key))
            .and_then(|(_, v)| clean(&v));
    }
    custom_query(&u, custom)
}

/// Метка на месте `%s`, чтобы найти запрос в адресе по шаблону.
const MARK: &str = "bastionquerymark";

fn custom_query(u: &Url, template: &str) -> Option<String> {
    if !valid_template(template) {
        return None;
    }
    let t = Url::parse(&template.replace("%s", MARK)).ok()?;
    if t.host_str() != u.host_str() {
        return None;
    }
    let pair = t
        .query_pairs()
        .find(|(_, v)| v.contains(MARK))
        .map(|(k, v)| (k.into_owned(), v.into_owned()));
    if let Some((key, value)) = pair {
        let (pre, post) = value.split_once(MARK)?;
        if t.path() != u.path() {
            return None;
        }
        let (_, got) = u.query_pairs().find(|(k, _)| *k == key)?;
        return clean(got.strip_prefix(pre)?.strip_suffix(post)?);
    }
    let (pre, post) = t.path().split_once(MARK)?;
    let middle = u.path().strip_prefix(pre)?.strip_suffix(post)?;
    // В пути «+» — это плюс, а не пробел: декодируем только %XX.
    let decoded = form_urlencoded::parse(format!("q={}", middle.replace('+', "%2B")).as_bytes())
        .next()
        .map(|(_, v)| v.into_owned())?;
    clean(&decoded)
}

pub fn resolve(input: &str) -> Option<Target> {
    let s = input.trim();
    if s.is_empty() || s.len() > MAX_INPUT {
        return None;
    }
    if s == NEWTAB {
        return Some(Target::Url(NEWTAB.into()));
    }
    // «? youtube.com» — искать, а не открывать, как в Chrome. Так же просит искать
    // интерфейс, когда выбрали строку поиска, а набран адрес.
    if let Some(query) = s.strip_prefix('?').map(str::trim).filter(|q| !q.is_empty()) {
        return Some(Target::Search(query.to_string()));
    }
    if let Ok(u) = Url::parse(s) {
        match u.scheme() {
            "http" | "https" | "file" => return Some(Target::Url(u.into())),
            "about" if s == "about:blank" => return Some(Target::Url(s.into())),
            _ => {}
        }
    }
    if !s.chars().any(char::is_whitespace) && looks_like_host(s) {
        let scheme = if is_local(s) { "http" } else { "https" };
        if let Ok(u) = Url::parse(&format!("{scheme}://{s}"))
            && u.host().is_some()
        {
            return Some(Target::Url(u.into()));
        }
    }
    Some(Target::Search(s.to_string()))
}

pub fn search_url(query: &str, search: Search) -> String {
    if search.engine == Engine::Custom && valid_template(search.custom) {
        // %20 вместо «+»: в пути адреса плюс остался бы плюсом.
        let q = form_urlencoded::byte_serialize(query.as_bytes())
            .collect::<String>()
            .replace('+', "%20");
        if let Ok(u) = Url::parse(&search.custom.replace("%s", &q)) {
            return u.into();
        }
    }
    let engine = match search.engine {
        Engine::Custom => Engine::DuckDuckGo,
        e => e,
    };
    Url::parse_with_params(engine.base(), &[(engine.param(), query)])
        .map(String::from)
        .unwrap_or_else(|_| engine.base().to_string())
}

pub fn ai_url(query: &str) -> String {
    Url::parse_with_params(AI_BASE, &[("udm", "50"), ("q", query)])
        .map(String::from)
        .unwrap_or_else(|_| AI_HOME.to_string())
}

/// Ввод адресной строки — его набрал человек. Как [`resolve`], но `data:` здесь
/// адрес, а не поиск: со страниц и из других программ такие адреса не открываются
/// (см. [`is_navigable`]), а человек может открыть набранный сам.
pub fn resolve_typed(input: &str) -> Option<Target> {
    let s = input.trim();
    if scheme(s) == "data"
        && s.len() <= MAX_INPUT
        && let Ok(u) = Url::parse(s)
    {
        return Some(Target::Url(u.into()));
    }
    resolve(input)
}

fn scheme(url: &str) -> String {
    url.split(':').next().unwrap_or("").to_ascii_lowercase()
}

/// Набранный адрес страницы истории: `bastion://history`, а по привычке и
/// `chrome://history`, `edge://history` (с `/…`, `?…` или `#…` после).
pub fn is_history_address(input: &str) -> bool {
    let s = input.trim().to_ascii_lowercase();
    ["bastion://history", "chrome://history", "edge://history"]
        .iter()
        .any(|prefix| {
            s.strip_prefix(prefix)
                .is_some_and(|rest| rest.is_empty() || rest.starts_with(['/', '?', '#']))
        })
}

/// Адрес страницы, а не ссылка на приложение: такие схемы браузер открывает сам.
pub fn is_page(url: &str) -> bool {
    matches!(
        scheme(url).as_str(),
        "http" | "https" | "about" | "data" | "blob" | "file"
    )
}

/// Обработчик навигации спрашивают и о фреймах (WebKitGTK), а не только о переходе
/// всей вкладки (WebView2).
const SEES_FRAMES: bool = cfg!(not(windows));

/// Куда вкладка переходит сама: по ссылкам, скриптам и фреймам страниц.
///
/// `about:` — только `about:blank`. `data:` со страницы — готовая фишинговая
/// страница под «пустым» адресом, поэтому на Windows вкладка открывает его,
/// только если человек набрал его сам (см. [`allow_typed`]). WebKitGTK спрашивает
/// и о фреймах, где `data:` и `about:srcdoc` — обычное дело, а отличить фрейм от
/// всей вкладки обработчик не может: там они проходят, как раньше.
pub fn is_navigable(url: &str) -> bool {
    match scheme(url).as_str() {
        "http" | "https" | "blob" | "file" => true,
        "about" => is_blank(url) || (SEES_FRAMES && url.eq_ignore_ascii_case("about:srcdoc")),
        "data" => SEES_FRAMES,
        _ => false,
    }
}

/// `about:blank`, в том числе с `#…` или `?…` (так Chromium помечает заблокированное).
fn is_blank(url: &str) -> bool {
    url.get(..11)
        .is_some_and(|head| head.eq_ignore_ascii_case("about:blank"))
        && matches!(url.as_bytes().get(11), None | Some(b'#' | b'?'))
}

/// Переход внутри той же страницы — к якорю (`#…`) того же адреса. Движок такую
/// страницу не грузит заново и о конце загрузки не сообщает: вкладку загружающейся
/// не считаем, иначе крутилка и полоска загрузки остались бы навсегда.
pub fn same_document(from: &str, to: &str) -> bool {
    let (Ok(mut from), Ok(mut to)) = (Url::parse(from), Url::parse(to)) else {
        return false;
    };
    if to.fragment().is_none() || !matches!(to.scheme(), "http" | "https" | "file") {
        return false;
    }
    from.set_fragment(None);
    to.set_fragment(None);
    from == to
}

/// Сколько набранный `data:` ждёт, пока вкладка по нему перейдёт.
const TYPED_FOR: Duration = Duration::from_secs(10);

/// Вкладка, которой можно один раз перейти по набранному в адресной строке `data:`.
static TYPED: Mutex<Option<(TabId, Instant)>> = Mutex::new(None);

/// Человек набрал `data:` для вкладки `tab`: её следующий переход по `data:` — его.
pub fn allow_typed(tab: TabId) {
    *TYPED.lock().unwrap_or_else(PoisonError::into_inner) = Some((tab, Instant::now()));
}

/// Переход вкладки `tab` по `url` — это набранный человеком `data:` (разрешение одноразовое).
pub fn take_typed(tab: TabId, url: &str) -> bool {
    if scheme(url) != "data" {
        return false;
    }
    let mut typed = TYPED.lock().unwrap_or_else(PoisonError::into_inner);
    let ok = typed.is_some_and(|(t, at)| t == tab && at.elapsed() < TYPED_FOR);
    if ok {
        *typed = None;
    }
    ok
}

fn host_part(s: &str) -> &str {
    s.split(['/', '?', '#']).next().unwrap_or("")
}

fn strip_port(host_port: &str) -> &str {
    match host_port.rsplit_once(':') {
        Some((host, port)) if !port.is_empty() && port.bytes().all(|b| b.is_ascii_digit()) => host,
        _ => host_port,
    }
}

fn is_local(s: &str) -> bool {
    let host = strip_port(host_part(s));
    let host = host.to_ascii_lowercase();
    // `app.localhost` — тоже этот компьютер, и шифрования там обычно нет.
    host == "localhost"
        || host.ends_with(".localhost")
        || host == "[::1]"
        || host
            .parse::<Ipv4Addr>()
            .is_ok_and(|ip| ip.is_private() || ip.is_loopback())
}

fn looks_like_host(s: &str) -> bool {
    let host_port = host_part(s);
    if host_port.starts_with('[') {
        return host_port.contains(']');
    }
    let host = strip_port(host_port);
    if host.eq_ignore_ascii_case("localhost") || host.parse::<Ipv4Addr>().is_ok() {
        return true;
    }
    // «node.js», «readme.txt» — имя файла или библиотеки, а не сайт: такой зоны нет.
    // С портом это всё же чей-то сервер.
    if host.len() == host_port.len()
        && host
            .rsplit_once('.')
            .is_some_and(|(_, end)| FILES.contains(&end.to_ascii_lowercase().as_str()))
    {
        return false;
    }
    // Точка в конце — полное имя, как его пишет DNS: `example.com.`.
    let labels: Vec<&str> = host.strip_suffix('.').unwrap_or(host).split('.').collect();
    let Some((tld, names)) = labels.split_last() else {
        return false;
    };
    // `_` бывает в именах поддоменов (`my_site.example.com`), но не самого сайта.
    let word = |l: &str, low: bool| {
        !l.is_empty()
            && l.chars()
                .all(|c| c.is_alphanumeric() || c == '-' || (low && c == '_'))
    };
    !names.is_empty()
        && names.iter().rev().enumerate().all(|(i, l)| word(l, i > 0))
        && tld.chars().count() >= 2
        && (tld.chars().all(char::is_alphabetic) || punycode(tld))
}

/// Расширения файлов, с которыми ищут, а не заходят на сайт. Доменных зон с такими именами
/// нет (`.py`, `.rs`, `.sh`, `.md`, `.zip` и `.java` — есть, их здесь быть не должно).
const FILES: &[&str] = &[
    "js", "jsx", "ts", "tsx", "css", "html", "htm", "php", "json", "xml", "yml", "yaml", "toml",
    "txt", "log", "ini", "cfg", "csv", "pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "exe",
    "dll", "msi", "bat", "apk", "iso", "rar", "png", "jpg", "jpeg", "gif", "svg", "webp", "avi",
    "mkv", "wav", "cpp", "hpp", "sql", "lua",
];

/// Имя с национальными буквами, как его пишет DNS: `xn--p1ai` — это `рф`.
fn punycode(label: &str) -> bool {
    label
        .get(..4)
        .is_some_and(|head| head.eq_ignore_ascii_case("xn--"))
        && label.len() > 4
}

/// Адрес для человека: `президент.рф` вместо `xn--d1abbgf6aiiy.xn--p1ai` и
/// `/wiki/Озеро` вместо `/wiki/%D0%9E…`. `None` — показывать как есть.
///
/// Имя сайта — только в русской зоне (`.рф`, `.рус`, `.бел`) и без смеси русских букв
/// с латинскими в одном слове: выдать себя за чужой сайт похожими буквами там нельзя.
/// `аррlе.com` из русских букв так и останется `xn--…`. Показанное ведёт ровно туда же.
pub fn readable(url: &str) -> Option<String> {
    let parsed = Url::parse(url).ok()?;
    if !matches!(parsed.scheme(), "http" | "https") {
        return None;
    }
    let mut out = letters(url);
    if let Some(name) = parsed.host_str().and_then(readable_host) {
        out = out.replacen(parsed.host_str()?, &name, 1);
    }
    (out != url && Url::parse(&out).is_ok_and(|same| same == parsed)).then_some(out)
}

/// Имя сайта русскими буквами, см. [`readable`].
pub fn readable_host(host: &str) -> Option<String> {
    if !host.rsplit('.').next().is_some_and(punycode) {
        return None;
    }
    let (name, ok) = idna::domain_to_unicode(host);
    let latin = |l: &str| l.is_ascii() && !punycode(l);
    let russian = |l: &str| {
        !l.is_empty()
            && l.chars().all(
                |c| matches!(c, 'а'..='я' | 'ё' | 'і' | 'ў' | 'ї' | 'є' | 'ґ' | '0'..='9' | '-'),
            )
    };
    let zone = name.rsplit('.').next().is_some_and(russian);
    (ok.is_ok() && zone && name.split('.').all(|l| latin(l) || russian(l))).then_some(name)
}

/// Буквы, записанные как `%D0%9E`, — буквами. Остальные знаки (пробел, `/`, `&`, кавычки,
/// невидимые и пишущиеся справа налево) остаются `%XX`: они поменяли бы смысл адреса.
fn letters(url: &str) -> String {
    let bytes = url.as_bytes();
    let hex = |i: usize| {
        let digit = |i: usize| bytes.get(i).and_then(|&b| char::from(b).to_digit(16));
        if bytes.get(i) != Some(&b'%') {
            return None;
        }
        u8::try_from((digit(i + 1)? << 4) | digit(i + 2)?).ok()
    };
    let mut out = String::with_capacity(url.len());
    let mut i = 0;
    while i < url.len() {
        // Одна буква — две или три тройки `%XX`.
        let found = [2, 3].into_iter().find_map(|n| {
            let raw: Option<Vec<u8>> = (0..n).map(|k| hex(i + 3 * k)).collect();
            let text = String::from_utf8(raw?).ok()?;
            let letter = text.chars().next().filter(|c| c.is_alphabetic())?;
            let plain = matches!(letter, '\u{c0}'..='\u{24f}' | '\u{370}'..='\u{52f}'
                | '\u{3040}'..='\u{30ff}' | '\u{4e00}'..='\u{9fff}' | '\u{ac00}'..='\u{d7a3}');
            (plain && text.chars().count() == 1).then_some((letter, 3 * n))
        });
        if let Some((letter, len)) = found {
            out.push(letter);
            i += len;
        } else if let Some(c) = url[i..].chars().next() {
            out.push(c);
            i += c.len_utf8();
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_typed_history_addresses() {
        for input in [
            "bastion://history",
            " chrome://history/ ",
            "CHROME://HISTORY",
            "edge://history/?q=wry",
            "chrome://history/#/search?query=wry",
        ] {
            assert!(is_history_address(input), "{input}");
        }
        for input in [
            "chrome://historyx",
            "chrome://settings",
            "history",
            "https://history/",
            "bastion://newtab",
        ] {
            assert!(!is_history_address(input), "{input}");
        }
    }

    #[test]
    fn anchor_on_same_page_is_not_a_load() {
        assert!(same_document(
            "https://a.ru/p?x=1",
            "https://a.ru/p?x=1#top"
        ));
        assert!(same_document("https://a.ru/p#one", "https://a.ru/p#two"));
        assert!(same_document("https://a.ru/p#one", "https://a.ru/p#one"));
        // Без якоря — та же страница заново, это загрузка.
        assert!(!same_document("https://a.ru/p", "https://a.ru/p"));
        assert!(!same_document("https://a.ru/p#one", "https://a.ru/p"));
        assert!(!same_document("https://a.ru/p", "https://a.ru/q#top"));
        assert!(!same_document(
            "https://a.ru/p?x=1",
            "https://a.ru/p?x=2#top"
        ));
        assert!(!same_document("bastion://newtab", "https://a.ru/#top"));
        assert!(!same_document("data:text/html,x", "data:text/html,x#y"));
    }

    fn url(s: &str) -> Option<Target> {
        Some(Target::Url(s.to_string()))
    }

    #[test]
    fn urls() {
        assert_eq!(resolve("example.com"), url("https://example.com/"));
        assert_eq!(
            resolve("  https://rust-lang.org/learn "),
            url("https://rust-lang.org/learn")
        );
        assert_eq!(resolve("localhost:3000"), url("http://localhost:3000/"));
        assert_eq!(
            resolve("192.168.1.1/admin"),
            url("http://192.168.1.1/admin")
        );
        assert_eq!(resolve("пример.рф"), url("https://xn--e1afmkfd.xn--p1ai/"));
        assert_eq!(
            resolve("github.com/tauri-apps/wry"),
            url("https://github.com/tauri-apps/wry")
        );
        assert_eq!(resolve(NEWTAB), url(NEWTAB));
    }

    #[test]
    fn searches() {
        for q in [
            "rust webview",
            "javascript:alert(1)",
            "data:text/html,hi",
            "version 1.2",
            "c++",
            "a.b1",
            // Имена файлов и библиотек — не сайты.
            "node.js",
            "readme.txt",
            "Index.HTML",
            "etc.",
            "snake_case.value",
        ] {
            assert_eq!(resolve(q), Some(Target::Search(q.to_string())), "{q}");
        }
        assert_eq!(resolve("   "), None);
    }

    #[test]
    fn odd_but_real_hosts() {
        for (typed, open) in [
            ("xn--e1afmkfd.xn--p1ai/a", "https://xn--e1afmkfd.xn--p1ai/a"),
            ("example.com.", "https://example.com./"),
            ("my_site.example.com", "https://my_site.example.com/"),
            ("node.js:3000", "https://node.js:3000/"),
            ("nodejs.org/index.html", "https://nodejs.org/index.html"),
            ("docs.rs", "https://docs.rs/"),
            ("app.localhost:5173/a", "http://app.localhost:5173/a"),
            ("[::1]:8080", "http://[::1]:8080/"),
        ] {
            assert_eq!(resolve(typed), url(open), "{typed}");
        }
    }

    #[test]
    fn question_mark_asks_to_search() {
        let search = |q: &str| Some(Target::Search(q.into()));
        assert_eq!(resolve("? youtube.com"), search("youtube.com"));
        assert_eq!(resolve("?https://a.b/"), search("https://a.b/"));
        assert_eq!(resolve("?"), search("?"));
    }

    #[test]
    fn readable_addresses() {
        for (raw, shown) in [
            (
                "https://xn--d1abbgf6aiiy.xn--p1ai/",
                Some("https://президент.рф/"),
            ),
            (
                "https://www.xn--d1abbgf6aiiy.xn--p1ai/a?b=%D0%B9",
                Some("https://www.президент.рф/a?b=й"),
            ),
            (
                "https://ru.wikipedia.org/wiki/%D0%9E%D0%B7%D0%B5%D1%80%D0%BE_(%D0%B0%2Fb)#%D0%AF",
                Some("https://ru.wikipedia.org/wiki/Озеро_(а%2Fb)#Я"),
            ),
            // Русские буквы в чужой зоне — как есть: «аррlе.com».
            ("https://xn--80ak6aa92e.com/", None),
            ("https://example.com/a%20b%2F%22?q=%26", None),
            // Не буквы: знак справа налево, оборванный и чужой байт.
            ("https://example.com/%E2%80%AEcod%D0?%FF%FE", None),
            ("https://example.com/", None),
            ("bastion://newtab", None),
            ("data:text/html,%D0%B9", None),
        ] {
            assert_eq!(readable(raw).as_deref(), shown, "{raw}");
        }
    }

    fn engine(engine: Engine) -> Search<'static> {
        Search { engine, custom: "" }
    }

    #[test]
    fn builds_search_urls() {
        assert_eq!(
            search_url("как дела?", Search::default()),
            "https://duckduckgo.com/?q=%D0%BA%D0%B0%D0%BA+%D0%B4%D0%B5%D0%BB%D0%B0%3F"
        );
        assert!(ai_url("rust").starts_with("https://www.google.com/search?udm=50&q=rust"));
        let cases = [
            (Engine::Google, "https://www.google.com/search?q=rust+wry"),
            (Engine::Yandex, "https://yandex.ru/search/?text=rust+wry"),
            (Engine::Bing, "https://www.bing.com/search?q=rust+wry"),
            (Engine::Brave, "https://search.brave.com/search?q=rust+wry"),
            (
                Engine::Startpage,
                "https://www.startpage.com/sp/search?query=rust+wry",
            ),
            (Engine::Ecosia, "https://www.ecosia.org/search?q=rust+wry"),
        ];
        for (e, url) in cases {
            assert_eq!(search_url("rust wry", engine(e)), url, "{e:?}");
            assert_eq!(Target::Search("rust wry".into()).into_url(engine(e)), url);
        }
        // Адреса поиском не становятся, какая бы система ни была выбрана.
        assert_eq!(
            resolve("example.com").map(|t| t.into_url(engine(Engine::Yandex))),
            Some("https://example.com/".to_string())
        );
    }

    #[test]
    fn custom_template() {
        let path = Search {
            engine: Engine::Custom,
            custom: "https://search.example.org/find/%s?lang=ru",
        };
        assert_eq!(
            search_url("a b+c/д", path),
            "https://search.example.org/find/a%20b%2Bc%2F%D0%B4?lang=ru"
        );
        let query = Search {
            engine: Engine::Custom,
            custom: "http://localhost:8080/?s=%s&ia=web",
        };
        assert_eq!(
            search_url("rust & wry", query),
            "http://localhost:8080/?s=rust%20%26%20wry&ia=web"
        );
        // Без годного шаблона — DuckDuckGo.
        let broken = Search {
            engine: Engine::Custom,
            custom: "javascript:alert(%s)",
        };
        assert_eq!(search_url("x", broken), "https://duckduckgo.com/?q=x");
    }

    #[test]
    fn checks_templates() {
        for ok in [
            "https://example.com/?q=%s",
            "http://192.168.1.2:8888/search?q=%s&format=html",
            "https://example.com/search/%s",
        ] {
            assert!(valid_template(ok), "{ok}");
        }
        for bad in [
            "",
            "https://example.com/?q=",
            "example.com/?q=%s",
            "ftp://example.com/%s",
            "javascript:alert(%s)",
            "file:///C:/%s",
            "https://%s.example.com/",
            "https://%s/",
            "https://exa mple.com/?q=%s",
        ] {
            assert!(!valid_template(bad), "{bad}");
        }
        assert!(!valid_template(&format!(
            "https://example.com/?q=%s&x={}",
            "a".repeat(MAX_TEMPLATE)
        )));
    }

    #[test]
    fn engines_round_trip() {
        // Что адресная строка отправила, то двойной поиск и узнает.
        for e in Engine::BUILT_IN {
            let url = search_url("как дела + rust", engine(e));
            assert_eq!(
                search_query(&url, "").as_deref(),
                Some("как дела + rust"),
                "{url}"
            );
        }
        for custom in [
            "https://search.example.org/find/%s?lang=ru",
            "https://example.com/s?lang=ru&query=%s",
            "https://example.com/s?query=site%3Aexample.com+%s",
        ] {
            let url = search_url(
                "как дела + rust",
                Search {
                    engine: Engine::Custom,
                    custom,
                },
            );
            assert_eq!(
                search_query(&url, custom).as_deref(),
                Some("как дела + rust"),
                "{url}"
            );
            // Без шаблона чужой сайт поиском не считается.
            assert_eq!(search_query(&url, ""), None);
        }
    }

    #[test]
    fn finds_queries() {
        let q = |url: &str| search_query(url, "");
        let some = |s: &str| Some(s.to_string());
        assert_eq!(q("https://duckduckgo.com/?q=rust&ia=web"), some("rust"));
        assert_eq!(q("https://html.duckduckgo.com/html/?q=rust"), some("rust"));
        assert_eq!(q("https://www.google.com/search?q=wry&hl=ru"), some("wry"));
        assert_eq!(q("https://www.google.co.uk/search?q=tea"), some("tea"));
        assert_eq!(q("https://google.ru/search?q=%D0%B4%D0%B0"), some("да"));
        assert_eq!(
            q("https://yandex.ru/search/?text=%D0%BF%D0%BE%D0%B3%D0%BE%D0%B4%D0%B0&lr=213"),
            some("погода")
        );
        assert_eq!(q("https://ya.ru/search/?text=rust"), some("rust"));
        assert_eq!(q("https://yandex.com.tr/search/?text=rust"), some("rust"));
        assert_eq!(
            q("https://www.bing.com/search?q=rust+lang&form=QBLH"),
            some("rust lang")
        );
        assert_eq!(
            q("https://search.brave.com/search?q=rust&source=web"),
            some("rust")
        );
        assert_eq!(
            q("https://www.startpage.com/sp/search?query=rust"),
            some("rust")
        );
        assert_eq!(
            q("https://www.startpage.com/do/search?q=rust"),
            some("rust")
        );
        assert_eq!(
            q("https://www.ecosia.org/search?method=index&q=rust"),
            some("rust")
        );

        // AI Mode, пустые запросы, не страницы результатов и похожие домены — мимо.
        assert_eq!(q("https://www.google.com/search?udm=50&q=rust"), None);
        assert_eq!(q("https://duckduckgo.com/?q=++"), None);
        assert_eq!(q("https://duckduckgo.com/"), None);
        assert_eq!(q("https://www.google.com/maps?q=rust"), None);
        assert_eq!(q("https://yandex.ru/maps/?text=rust"), None);
        assert_eq!(q("https://notgoogle.com/search?q=rust"), None);
        assert_eq!(q("https://google.evil.example/search?q=rust"), None);
        assert_eq!(q("https://bing.com.evil.example/search?q=rust"), None);
        assert_eq!(q("https://example.com/search?q=rust"), None);
        assert_eq!(q("not a url"), None);
        assert_eq!(
            search_query(
                "https://example.com/other?query=rust",
                "https://example.com/s?query=%s"
            ),
            None
        );
    }

    #[test]
    fn reads_engine_leniently() {
        #[derive(Deserialize)]
        struct S {
            #[serde(deserialize_with = "lenient_engine")]
            e: Engine,
        }
        let e = |json: &str| serde_json::from_str::<S>(json).map(|s| s.e).ok();
        assert_eq!(e(r#"{"e":"yandex"}"#), Some(Engine::Yandex));
        assert_eq!(e(r#"{"e":"custom"}"#), Some(Engine::Custom));
        assert_eq!(e(r#"{"e":"altavista"}"#), Some(Engine::DuckDuckGo));
        assert_eq!(e(r#"{"e":42}"#), Some(Engine::DuckDuckGo));
    }

    #[test]
    fn navigable_schemes() {
        assert!(is_navigable("https://a.b"));
        assert!(is_navigable("blob:https://a.b/1"));
        assert!(is_navigable("file:///C:/a.html"));
        assert!(!is_navigable("javascript:alert(1)"));
        assert!(!is_navigable("ms-settings:"));
        // about: — только пустая страница.
        assert!(is_navigable("about:blank"));
        assert!(is_navigable("ABOUT:BLANK#blocked"));
        assert!(!is_navigable("about:blankx"));
        assert!(!is_navigable("about:settings"));
        assert!(!is_navigable("about:"));
        // data: и about:srcdoc со страниц — только там, где обработчик видит и фреймы.
        assert_eq!(is_navigable("data:text/html,<b>x</b>"), SEES_FRAMES);
        assert_eq!(is_navigable("about:srcdoc"), SEES_FRAMES);
        // Но это всё равно страницы, а не ссылки на приложения.
        assert!(is_page("data:text/html,x") && is_page("about:srcdoc"));
        assert!(!is_page("mailto:a@b.c"));
    }

    #[test]
    fn typed_data_opens_once() {
        let data = "data:text/html,<h1>hi</h1>";
        assert_eq!(resolve(data), Some(Target::Search(data.into())));
        assert!(
            matches!(resolve_typed(data), Some(Target::Url(u)) if u.starts_with("data:text/html,"))
        );
        assert_eq!(resolve_typed("rust"), resolve("rust"));

        // Номера вкладок — свои для этого теста: разрешение общее на процесс.
        let (tab, other) = (900_001, 900_002);
        assert!(!take_typed(tab, data));
        allow_typed(tab);
        // Чужая вкладка и не data: разрешение не тратят.
        assert!(!take_typed(other, data));
        assert!(!take_typed(tab, "https://a.b/"));
        assert!(take_typed(tab, data));
        assert!(!take_typed(tab, data));
    }
}
