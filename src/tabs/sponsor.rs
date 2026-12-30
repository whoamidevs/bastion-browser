//! Пропуск рекламных вставок внутри роликов YouTube по открытой базе SponsorBlock.
//!
//! Блокировщик рекламы такую рекламу не видит: её читает сам автор, это часть ролика.
//! Где она, отмечают зрители, метки лежат в открытой базе (<https://sponsor.ajay.app>,
//! данные — CC BY-NC-SA 4.0). Скрипт `sponsor.js` спрашивает метки ролика, перематывает
//! через вставку и показывает в плеере «Пропущено» с кнопкой «Вернуть».
//!
//! Базе уходят первые 4 знака SHA-256 от номера ролика, а не сам номер, без cookie и
//! адреса страницы: она отвечает метками всех подходящих роликов, нужный выбирает скрипт.
//! Запрос идёт из самой страницы, то есть тем же путём, что и сайт: через Tor, WARP или
//! прокси, если они включены.
//!
//! Скрипт ставит `identity` вместе со своим: выбор меняется — меняется и на живых
//! вкладках, действует со следующей загрузки страницы.

const SCRIPT: &str = include_str!("sponsor.js");
const API: &str = "https://sponsor.ajay.app/api/skipSegments";

/// Что умеем пропускать: название в базе и подпись в плеере. Те же — в `ui/adblock.js`.
const KINDS: &[(&str, &str)] = &[
    ("sponsor", "реклама"),
    ("selfpromo", "самореклама"),
    ("interaction", "просьба подписаться"),
    ("intro", "заставка"),
    ("outro", "концовка"),
    ("preview", "анонс"),
    ("music_offtopic", "не музыка"),
    ("filler", "отступление"),
];

/// Что пропускать, пока не выбрано другое: только реклама.
pub fn usual() -> Vec<String> {
    vec!["sponsor".to_owned()]
}

/// Известные виды: чужие строки из настроек — вон.
pub fn clean(kinds: &mut Vec<String>) {
    kinds.retain(|k| KINDS.iter().any(|(id, _)| id == k));
    kinds.sort();
    kinds.dedup();
}

/// Скрипт страницы. `None` — пропускать нечего.
pub fn page_script(kinds: &[String]) -> Option<String> {
    let kinds: serde_json::Map<String, serde_json::Value> = KINDS
        .iter()
        .filter(|(id, _)| kinds.iter().any(|k| k == id))
        .map(|(id, name)| ((*id).to_owned(), (*name).into()))
        .collect();
    if kinds.is_empty() {
        return None;
    }
    let config = serde_json::json!({ "api": API, "kinds": kinds });
    Some(SCRIPT.replace("__CONFIG__", &config.to_string()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn script_only_with_known_kinds() {
        assert_eq!(page_script(&[]), None);
        assert_eq!(page_script(&["junk".to_owned()]), None);
        let js = page_script(&usual()).unwrap_or_default();
        assert!(js.contains(r#""sponsor":"реклама""#), "{js}");
        assert!(!js.contains("selfpromo") && !js.contains("__CONFIG__"));
    }

    #[test]
    fn drops_unknown_kinds() {
        let mut kinds: Vec<String> = ["sponsor", "x", "intro", "sponsor"]
            .map(str::to_owned)
            .to_vec();
        clean(&mut kinds);
        assert_eq!(kinds, ["intro", "sponsor"]);
    }

    /// Подписи в настройках — для тех же видов.
    #[test]
    fn settings_offer_every_kind() {
        let ui = include_str!("../../ui/adblock.js");
        for (id, _) in KINDS {
            assert!(ui.contains(&format!("['{id}', ")), "{id}");
        }
    }
}
