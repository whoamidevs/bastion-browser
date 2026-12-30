//! Связь браузера со своими скриптами в странице, которой сама страница не видит.
//!
//! Скрипты Bastion запоминают на странице разное: недописанный текст, последний клик,
//! что играет, громкость. Раньше ответы лежали в `window.__bastion…`, и любой сайт одной
//! строкой узнавал, что перед ним Bastion, — а таких людей немного, и это выдавало
//! человека вернее, чем видеокарта и шрифты вместе. Теперь вопрос — событие окна со
//! случайным именем, новым при каждом запуске: слушателей страница перечислить не может,
//! а имени не знает.
//!
//! В скрипте имя пишется как `__BASTION__`, настоящее подставляет [`script`]. Слушатель
//! узнаёт свой вопрос по `detail.n`, доводы берёт из `detail.a`, ответ кладёт в
//! `detail.r`. Вопрос собирает [`ask`].

use std::sync::OnceLock;

const MARK: &str = "__BASTION__";

/// Случайное имя события, одно на время работы Bastion.
pub fn name() -> &'static str {
    static NAME: OnceLock<String> = OnceLock::new();
    NAME.get_or_init(|| format!("e{}", crate::instance::random_token()))
}

/// Скрипт страницы с настоящим именем события.
pub fn script(source: &str) -> String {
    source.replace(MARK, name())
}

/// Вопрос странице `what` с доводами `args` (готовый JS через запятую). Никто не
/// ответил (скрипта на странице нет) — `undefined`.
pub fn ask(what: &str, args: &str) -> String {
    format!(
        "((d)=>{{dispatchEvent(new CustomEvent('{}',{{detail:d}}));return d.r}})({{n:'{what}',a:[{args}]}})",
        name()
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn name_is_secret_and_stable() {
        assert_eq!(name(), name());
        assert_eq!(name().len(), 33);
        assert!(!name().to_lowercase().contains("bastion"));
        let source = "addEventListener('__BASTION__', f, true)";
        assert_eq!(
            script(source),
            format!("addEventListener('{}', f, true)", name())
        );
    }

    #[test]
    fn question() {
        let js = ask("mini", "1, 'a'");
        assert!(js.contains(name()));
        assert!(js.ends_with("({n:'mini',a:[1, 'a']})"));
    }

    /// Ни один скрипт страницы не оставляет на ней имени Bastion.
    #[test]
    fn pages_never_see_the_name() {
        for (what, source) in [
            ("черновик", crate::tabs::sleep::DRAFT_TRACKER),
            ("клики", crate::tabs::links::TRACKER),
            ("громкость", crate::tabs::volume::SCRIPT),
            ("медиа", crate::tabs::media::SCRIPT),
            ("фон", crate::tabs::page_canvas::PAGE_SCRIPT),
        ] {
            let ready = script(source);
            assert!(!ready.contains("__BASTION__"), "{what}");
            for line in ready.lines() {
                let code = line.trim_start();
                assert!(
                    code.starts_with("//") || !code.to_lowercase().contains("bastion"),
                    "{what}: {code}"
                );
            }
        }
    }
}
