//! Из каких списков собрано то, что лежит в профиле готовым: правила WebKit (`linux.rs`)
//! и движок для Windows (`cache.rs`). По отметке видно, годится ли готовое, — без
//! чтения самих списков.

use std::{fs, path::Path, time::UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

use super::{Extra, ListInfo, lists};

#[derive(Debug, Serialize, Deserialize)]
pub struct Stamp {
    pub fingerprint: String,
    lists: Vec<StampList>,
}

#[derive(Debug, Serialize, Deserialize)]
struct StampList {
    id: String,
    version: u64,
    modified: String,
    downloaded: bool,
}

impl Stamp {
    pub fn new(fingerprint: String, lists: &[ListInfo]) -> Self {
        Self {
            fingerprint,
            lists: lists
                .iter()
                .map(|l| StampList {
                    id: l.id.into(),
                    version: l.version,
                    modified: l.modified.clone(),
                    downloaded: l.downloaded,
                })
                .collect(),
        }
    }

    /// Списки для настроек.
    pub fn lists(self) -> Vec<ListInfo> {
        self.lists
            .into_iter()
            .filter_map(|l| {
                let source = lists::SOURCES.iter().find(|s| s.id == l.id)?;
                Some(ListInfo {
                    id: source.id,
                    title: source.title,
                    version: l.version,
                    modified: l.modified,
                    downloaded: l.downloaded,
                })
            })
            .collect()
    }
}

/// Отпечаток списков, из которых собирались бы правила: встроенных (отпечаток вшит
/// build.rs) и скачанных (размер и время записи). `format` — номер вида готового файла.
pub fn fingerprint(format: &str, dir: &Path, extra: Extra) -> String {
    let mut sha = Sha256::new();
    sha.update(format);
    sha.update(env!("CARGO_PKG_VERSION"));
    sha.update(env!("BASTION_ADBLOCK_LISTS"));
    for source in lists::sources(extra.cookies) {
        let (len, written) = fs::metadata(lists::path_of(dir, source))
            .map(|m| {
                let written = m
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map_or(0, |d| d.as_nanos());
                (m.len(), written)
            })
            .unwrap_or((0, 0));
        sha.update(source.id);
        sha.update(len.to_le_bytes());
        sha.update(written.to_le_bytes());
    }
    if extra.recorders != 0 {
        sha.update(crate::tabs::shield::recorder_rules(extra.recorders));
    }
    format!("{:x}", sha.finalize())
}
