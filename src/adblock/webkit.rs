//! Правила для WebKit — общее для Linux и Mac: списки фильтров переводятся в формат
//! блокировщиков Safari, а рядом с байт-кодом лежит отметка, из каких списков он собран.

use std::{collections::VecDeque, path::Path};

use super::{
    Extra, ListInfo,
    stamp::{self, Stamp},
};

/// Имена наборов правил в хранилище WebKit и в менеджерах вкладок: реклама и слежка.
pub const ADS: &str = "bastion-adblock";
pub const TRACKERS: &str = "bastion-trackers";
/// Поменялся перевод правил — старый байт-код не годится.
const FORMAT: &str = "2";
pub const STORE: &str = "webkit";
/// Из каких списков скомпилированы правила в `STORE`.
pub const STAMP: &str = "webkit.json";

/// Правила этих списков уже скомпилированы: что за списки (для настроек).
pub fn compiled(dir: &Path, extra: Extra) -> Option<Vec<ListInfo>> {
    let stamp: Stamp = crate::storage::read_json(&dir.join(STAMP))?;
    if stamp.fingerprint != fingerprint(dir, extra) || !dir.join(STORE).is_dir() {
        return None;
    }
    Some(stamp.lists())
}

fn fingerprint(dir: &Path, extra: Extra) -> String {
    stamp::fingerprint(FORMAT, dir, extra)
}

/// Правила для WebKit (JSON) по наборам и отметка о том, из чего они.
pub struct Rules {
    pub stamp: Stamp,
    /// `None` — какой-то набор не собрался.
    pub sets: Option<VecDeque<(&'static str, Vec<u8>)>>,
}

impl Rules {
    /// В фоновом потоке.
    pub fn build(
        dir: &Path,
        extra: Extra,
        ads: Vec<String>,
        tracking: Vec<String>,
        lists: &[ListInfo],
    ) -> Self {
        let stamp = Stamp::new(fingerprint(dir, extra), lists);
        let mut sets = VecDeque::from([(ADS, ads)]);
        if extra.tracking() {
            sets.push_back((TRACKERS, tracking));
        }
        Self {
            stamp,
            sets: sets
                .into_iter()
                .map(|(id, texts)| Some((id, convert(texts)?)))
                .collect(),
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

    const ALL: Extra = Extra::ALL;

    #[test]
    fn rules_for_webkit() {
        super::super::domain::install();
        let dir = std::env::temp_dir().join("bastion-adblock-no-such-dir");
        let set = |tracking: bool| -> Vec<serde_json::Value> {
            let texts = lists::load(&dir, ALL)
                .into_iter()
                .filter(|l| l.tracking == tracking)
                .map(|l| l.text)
                .collect();
            serde_json::from_slice(&convert(texts).unwrap()).unwrap()
        };
        let (rules, trackers) = (set(false), set(true));
        // WebKit больше 150 000 правил в одном наборе не принимает.
        for n in [rules.len(), trackers.len()] {
            assert!((10_000..150_000).contains(&n), "{n}");
        }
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
        // Другой набор списков — другая отметка.
        for other in [
            Extra {
                cookies: false,
                ..ALL
            },
            Extra {
                recorders: 0,
                ..ALL
            },
            Extra {
                counters: false,
                ..ALL
            },
            Extra {
                telemetry: false,
                ..ALL
            },
            Extra {
                beacons: false,
                ..ALL
            },
            Extra {
                prompts: false,
                ..ALL
            },
        ] {
            assert_ne!(before, fingerprint(&dir, other), "{other:?}");
        }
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
