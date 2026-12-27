//! Собранный движок фильтров в профиле (`<профиль>/adblock/engine.bin`).
//!
//! Собирать движок из текста списков — распаковать и разобрать около 140 тысяч строк,
//! и пока он не готов, реклама на первых страницах не блокируется. Готовый читается
//! примерно в десять раз быстрее и не тянет за собой тексты списков.
//!
//! Файл: длина отметки (u32), отметка ([`Stamp`], JSON), движок в виде крейта `adblock`.
//! Списки, набор списков или версия Bastion другие — отметка не сходится; файл обрезан
//! или испорчен — не сходится контрольная сумма движка. Тогда движок собирается заново.

use std::{fs, io::Read, path::Path};

use super::{
    Extra, ListInfo,
    stamp::{self, Stamp},
};

const FILE: &str = "engine.bin";
/// Поменялся файл или разбор списков при той же версии Bastion.
const FORMAT: &str = "engine-1";
/// Больше файл не бывает (движок — около 6 МБ).
const MAX_SIZE: u64 = 64 << 20;

/// До чтения списков: сменится список, пока движок собирается, — отметка не сойдётся.
pub fn fingerprint(dir: &Path, extra: Extra) -> String {
    stamp::fingerprint(FORMAT, dir, extra)
}

/// Готовый движок этих списков.
pub fn read(dir: &Path, fingerprint: &str) -> Option<(adblock::Engine, Vec<ListInfo>)> {
    let mut bytes = Vec::new();
    let file = fs::File::open(dir.join(FILE)).ok()?;
    file.take(MAX_SIZE + 1).read_to_end(&mut bytes).ok()?;
    if bytes.len() as u64 > MAX_SIZE {
        return None;
    }
    let (len, rest) = bytes.split_first_chunk::<4>()?;
    let (head, data) = rest.split_at_checked(u32::from_le_bytes(*len) as usize)?;
    let stamp: Stamp = serde_json::from_slice(head).ok()?;
    if stamp.fingerprint != fingerprint {
        return None;
    }
    let mut engine = adblock::Engine::new_with_filter_set(adblock::lists::FilterSet::new(false));
    if let Err(err) = engine.deserialize(data) {
        eprintln!("блокировка рекламы: готовый движок не прочитался, собираем заново: {err}");
        return None;
    }
    Some((engine, stamp.lists()))
}

/// Записать движок для следующих запусков.
pub fn write(dir: &Path, fingerprint: String, engine: &adblock::Engine, lists: &[ListInfo]) {
    let saved = || -> anyhow::Result<()> {
        let head = serde_json::to_vec(&Stamp::new(fingerprint, lists))?;
        let data = engine.serialize();
        let mut bytes = Vec::with_capacity(4 + head.len() + data.len());
        bytes.extend_from_slice(&u32::try_from(head.len())?.to_le_bytes());
        bytes.extend_from_slice(&head);
        bytes.extend_from_slice(&data);
        drop(data);
        crate::storage::private_dir(dir)?;
        crate::storage::write_bytes(&dir.join(FILE), &bytes)
    };
    if let Err(err) = saved() {
        eprintln!("блокировка рекламы: готовый движок не сохранён: {err:#}");
    }
}

#[cfg(test)]
#[allow(clippy::unwrap_used)]
mod tests {
    use super::*;
    use crate::adblock::{Kind, should_block};

    const EXTRA: Extra = Extra {
        cookies: true,
        recorders: 0,
    };
    const AD: &str = "https://ads.example.net/banner.js";

    fn blocks(engine: &adblock::Engine) -> bool {
        should_block(engine, AD, "https://news.example.com/", Kind::Script)
    }

    #[test]
    fn ready_engine_is_read_back() {
        let dir =
            std::env::temp_dir().join(format!("bastion-adblock-cache-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let mark = fingerprint(&dir, EXTRA);
        assert!(read(&dir, &mark).is_none());
        let made = crate::adblock::engine(vec![
            "[Adblock Plus 2.0]\n||ads.example.net^\nnews.example.com##.promo\n".into(),
        ]);
        let list = ListInfo {
            id: "easylist",
            title: "EasyList",
            version: 7,
            modified: "сегодня".into(),
            downloaded: true,
        };
        write(&dir, mark.clone(), &made, std::slice::from_ref(&list));
        let (engine, lists) = read(&dir, &mark).unwrap();
        assert_eq!(lists, [list]);
        assert!(blocks(&engine));
        assert!(!should_block(
            &engine,
            "https://news.example.com/app.js",
            "https://news.example.com/",
            Kind::Script
        ));
        assert!(
            engine
                .url_cosmetic_resources("https://news.example.com/")
                .hide_selectors
                .contains(".promo")
        );
        // Другой набор списков или свежий список — готовый движок не годится.
        let other = Extra {
            cookies: false,
            ..EXTRA
        };
        assert!(read(&dir, &fingerprint(&dir, other)).is_none());
        fs::write(dir.join("easylist.txt"), "[Adblock Plus 2.0]").unwrap();
        assert!(read(&dir, &fingerprint(&dir, EXTRA)).is_none());
        // Файл обрезан или испорчен.
        let path = dir.join(FILE);
        let good = fs::read(&path).unwrap();
        for bad in [&good[..2], &good[..40], &good[..good.len() - 9]] {
            fs::write(&path, bad).unwrap();
            assert!(read(&dir, &mark).is_none());
        }
        let mut flipped = good.clone();
        let last = flipped.len() - 20;
        flipped[last] ^= 1;
        fs::write(&path, &flipped).unwrap();
        assert!(read(&dir, &mark).is_none());
        let _ = fs::remove_dir_all(&dir);
    }
}
