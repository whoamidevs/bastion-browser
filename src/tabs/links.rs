//! Ссылка средней кнопкой или с Ctrl открывается во вкладке в фоне, как в Chrome.
//!
//! WebView2 сообщает о новом окне одинаково и для `target=_blank`, и для среднего
//! клика: как именно открыли ссылку, он не передаёт. Поэтому страница сама запоминает
//! последний такой клик по ссылке (только настоящий, `isTrusted`), а браузер спрашивает
//! её, когда приходит запрос на новое окно. Подделать ответ сайт может, но толку
//! в этом нет: хуже всего его вкладка откроется в фоне, а не впереди.
//!
//! Windows: о вкладке, которая с этой страницей не связана (`target=_blank`, средняя кнопка,
//! Ctrl, Shift, `window.open` с `noopener` — его видит `shield.js`), страница говорит и сама,
//! раньше, чем движок попросит окно ([`aside`]). Такую вкладку WebView2 грузит, не показав
//! нам первого запроса, и метки слежки из адреса ушли бы на сервер.

use std::{
    cell::RefCell,
    time::{Duration, Instant},
};

use super::TabId;

/// Скрипт в каждой странице вкладки: запоминает настоящие (`isTrusted`) клики и нажатия.
///
/// - Средний клик и Ctrl+клик по ссылке — для [`probe`]. С Shift ссылка открывается
///   впереди (Ctrl+Shift+клик в Chrome).
/// - Время последнего клика или клавиши — для ссылок на приложения
///   (`external::INPUT_PROBE`).
///
/// Слушатели встают раньше скриптов страницы, снять их она не может, а о вопросах
/// браузера не знает (см. `hidden`). `performance.now` берём заранее:
/// подменённые часы страницы ничего не изменят.
pub const TRACKER: &str = r"(() => {
  const now = performance.now.bind(performance);
  // Только Windows; в пустых фреймах одно обращение к `chrome.webview` стоит миллисекунды.
  const wv = /^https?:$/.test(location.protocol) && window.chrome && window.chrome.webview;
  const tell = wv && typeof wv.postMessage === 'function' ? wv.postMessage.bind(wv) : null;
  let input = -1e12;
  let link = null;
  const mark = (e) => { if (e.isTrusted) input = now(); };
  // И отпускание: ссылка срабатывает по нему, с него и считаем короткое окно «по клику».
  for (const type of ['pointerdown', 'mousedown', 'keydown', 'touchend', 'pointerup', 'click', 'keyup']) addEventListener(type, mark, true);
  const note = (e) => {
    if (!e.isTrusted) return;
    const a = e.button < 2 && e.composedPath().find((n) => n instanceof HTMLAnchorElement || n instanceof HTMLAreaElement);
    const href = a && a.href;
    const bg = e.button === 1 || e.ctrlKey || e.metaKey;
    const apart = href && (bg || e.shiftKey || /^(?!_(self|top|parent)$)./i.test(a.target) && !/(^|\s)opener(\s|$)/i.test(a.rel));
    if (apart && tell) tell({ axln: 1, u: String(href) });
    link = href && bg && !e.shiftKey ? { href, at: now() } : null;
  };
  addEventListener('auxclick', note, true);
  addEventListener('click', note, true);
  const background = (url) => {
    if (!link || now() - link.at > 3000) return false;
    try { return new URL(url).href === link.href; } catch { return false; }
  };
  addEventListener('__BASTION__', (e) => {
    const d = e.detail;
    if (d.n === 'background') d.r = background(d.a[0]);
    else if (d.n === 'inputAgo') d.r = now() - input;
  }, true);
})();";

/// Сообщения страницы длиннее — не наши.
const MAX_MESSAGE: usize = 16 << 10;
/// Окно движок просит сразу после щелчка.
const FRESH: Duration = Duration::from_secs(3);

thread_local! {
    /// Последняя просьба о вкладке без связи со страницей: вкладка страницы, адрес, когда.
    static ASIDE: RefCell<Option<(TabId, String, Instant)>> = const { RefCell::new(None) };
}

/// Сообщение страницы о такой просьбе. `true` — оно наше.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn on_message(tab: TabId, json: &str) -> bool {
    #[derive(serde::Deserialize)]
    struct Click {
        axln: u8,
        u: String,
    }
    if json.len() > MAX_MESSAGE || !json.contains("\"axln\"") {
        return false;
    }
    let Some(click) = serde_json::from_str::<Click>(json)
        .ok()
        .filter(|click| click.axln == 1)
    else {
        return false;
    };
    ASIDE.with(|a| *a.borrow_mut() = Some((tab, click.u, Instant::now())));
    true
}

/// Страница вкладки `tab` только что попросила открыть `url` отдельно от неё: связи между
/// ними нет и в Chrome, так что открыть её можем и мы.
#[cfg_attr(not(windows), allow(dead_code))]
pub fn aside(tab: TabId, url: &str) -> bool {
    ASIDE.with(|a| {
        a.borrow()
            .as_ref()
            .is_some_and(|(t, u, at)| *t == tab && u == url && at.elapsed() < FRESH)
    })
}

/// Вопрос странице: открыть ли `url` в фоне. Ответ разбирает [`answer`].
pub fn probe(url: &str) -> String {
    let url = serde_json::to_string(url).unwrap_or_else(|_| "\"\"".into());
    format!("{} === true", super::hidden::ask("background", &url))
}

/// Ответ страницы: `true` — в фоне. Невнятный ответ — как обычно, впереди.
pub fn answer(raw: &str) -> bool {
    raw.trim() == "true"
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tracker_answers_both_probes() {
        // Оба вопроса спрашивают то, что ставит общий скрипт.
        assert!(TRACKER.contains("=== 'background'"));
        assert!(TRACKER.contains("=== 'inputAgo'"));
        assert!(probe("https://e.example/").contains("n:'background'"));
        assert!(crate::tabs::external::input_probe().contains("n:'inputAgo'"));
    }

    #[test]
    fn hears_clicks_aside() {
        assert!(TRACKER.contains("axln: 1"));
        assert!(!on_message(7, r#"{"axsh":1,"k":[]}"#));
        assert!(!on_message(7, r#"{"axln":2,"u":"https://e.example/"}"#));
        assert!(!aside(7, "https://e.example/"));
        assert!(on_message(7, r#"{"axln":1,"u":"https://e.example/"}"#));
        assert!(aside(7, "https://e.example/"));
        assert!(!aside(8, "https://e.example/"));
        assert!(!aside(7, "https://e.example/other"));
    }

    #[test]
    fn probe_quotes_the_url() {
        let js = probe(r#"https://e.example/?q="x"</script>"#);
        assert!(js.contains(r#"a:["https://e.example/?q=\"x\"</script>"]"#));
        assert!(answer("true\n"));
        assert!(!answer("false"));
        assert!(!answer("null"));
        assert!(!answer(""));
    }
}
