//! Правила для WebKit — общее для Linux и Mac: списки фильтров переводятся в формат
//! блокировщиков Safari, а рядом с байт-кодом лежит отметка, из каких списков он собран.

use std::path::Path;

use super::{
    Extra, ListInfo,
    stamp::{self, Stamp},
};

/// Имя правил в хранилище WebKit и в менеджерах вкладок.
pub const ID: &str = "bastion-adblock";
/// Поменялся перевод правил — старый байт-код не годится.
const FORMAT: &str = "1";
pub const STORE: &str = "webkit";
/// Из каких списков скомпилированы правила в `STORE`.
pub const STAMP: &str = "webkit.json";

fn fingerprint(dir: &Path, extra: Extra) -> String {
    stamp::fingerprint(FORMAT, dir, extra)
}

/// Правила этих списков уже скомпилированы: что за списки (для настроек).
pub fn compiled(dir: &Path, extra: Extra) -> Option<Vec<ListInfo>> {
    let stamp: Stamp = crate::storage::read_json(&dir.join(STAMP))?;
    if stamp.fingerprint != fingerprint(dir, extra) || !dir.join(STORE).is_dir() {
        return None;
    }
    Some(stamp.lists())
}

/// Правила для WebKit (JSON) и отметка о том, из чего они.
pub struct Rules {
    pub stamp: Stamp,
    pub json: Option<Vec<u8>>,
}

impl Rules {
    /// В фоновом потоке.
    pub fn build(dir: &Path, extra: Extra, texts: Vec<String>, lists: &[ListInfo]) -> Self {
        let stamp = Stamp::new(fingerprint(dir, extra), lists);
        Self {
            stamp,
            json: convert(texts),
        }
    }
}

/// Списки → JSON блокировщика Safari.
fn convert(texts: Vec<String>) -> Option<Vec<u8>> {
    let mut set = adblock::lists::FilterSet::new(true);
    for text in texts {
        set.add_filter_list(text, adblock::lists::ParseOptions::default());
    }
    let (rules, _) = set.into_content_blocking().ok()?;
    match serde_json::to_vec(&rules) {
        Ok(json) => Some(json),
        Err(err) => {
            eprintln!("блокировка рекламы: правила для WebKit не собраны: {err}");
            None
        }
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use std::fs;

    use super::*;
    use crate::adblock::lists;

    const ALL: Extra = Extra {
        cookies: true,
        recorders: u32::MAX,
    };
    const NO_COOKIES: Extra = Extra {
        cookies: false,
        recorders: u32::MAX,
    };
    const NO_RECORDERS: Extra = Extra {
        cookies: true,
        recorders: 0,
    };

    #[test]
    fn rules_for_webkit() {
        super::super::domain::install();
        let dir = std::env::temp_dir().join("bastion-adblock-no-such-dir");
        let texts: Vec<String> = lists::load(&dir, true)
            .into_iter()
            .map(|l| l.text)
            .collect();
        let json = convert(texts).unwrap();
        let rules: Vec<serde_json::Value> = serde_json::from_slice(&json).unwrap();
        // WebKit больше 150 000 правил в одном списке не принимает.
        assert!(
            rules.len() > 10_000 && rules.len() < 150_000,
            "{}",
            rules.len()
        );
        let has = |kind: &str| rules.iter().any(|r| r["action"]["type"] == kind);
        // Правила `:style()` (вернуть прокрутку) WebKit не умеет — страницу целиком
        // они прятать не должны.
        assert!(!rules.iter().any(|r| {
            r["action"]["type"] == "css-display-none"
                && r["action"]["selector"]
                    .as_str()
                    .is_some_and(|s| s.split(',').any(|s| matches!(s.trim(), "body" | "html")))
        }));
        assert!(has("block") && has("css-display-none") && has("ignore-previous-rules"));
    }

    #[test]
    fn stamp_follows_downloaded_lists() {
        let dir =
            std::env::temp_dir().join(format!("bastion-adblock-stamp-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join(STORE)).unwrap();
        let before = fingerprint(&dir, ALL);
        assert_eq!(before, fingerprint(&dir, ALL));
        // Окошки cookie не скрываем — набор списков другой.
        assert_ne!(before, fingerprint(&dir, NO_COOKIES));
        assert_ne!(before, fingerprint(&dir, NO_RECORDERS));
        let list = ListInfo {
            id: "easylist",
            title: "EasyList",
            version: 1,
            modified: String::new(),
            downloaded: false,
        };
        let stamp = Stamp::new(before.clone(), &[list]);
        crate::storage::write_json(&dir.join(STAMP), &stamp).unwrap();
        assert_eq!(compiled(&dir, ALL).unwrap()[0].title, "EasyList");
        // Скачали свежий список — прежние правила не годятся.
        fs::write(dir.join("easylist.txt"), "[Adblock Plus 2.0]").unwrap();
        assert_ne!(fingerprint(&dir, ALL), before);
        assert!(compiled(&dir, ALL).is_none());
        let _ = fs::remove_dir_all(&dir);
    }
}
