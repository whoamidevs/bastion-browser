//! Реклама самого YouTube: перед роликом и посреди него.
//!
//! Списки фильтров её не останавливают: она приходит с тех же адресов, что и ролик, а что
//! показать, сказано в описании ролика. Скрипт `youtube_ads.js` убирает рекламу из описания
//! раньше, чем его прочтёт плеер, а если она всё же пошла — перематывает в конец.
//! Действует вместе с блокировкой рекламы и не действует, если `youtube.com` — в списке
//! сайтов без блокировки. Рекламу, которую читает сам автор, пропускает `sponsor`.
//!
//! Скрипт ставит `identity` вместе со своим.

pub const PAGE_SCRIPT: &str = include_str!("youtube_ads.js");

/// Убирать ли рекламу: блокировка включена (`on`), и YouTube нет среди сайтов без неё.
pub fn blocks(on: bool, allowed: &[String]) -> bool {
    on && !super::sleep::site_kept(allowed, "https://www.youtube.com/")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn follows_the_ad_blocker() {
        assert!(blocks(true, &[]));
        assert!(blocks(true, &["example.com".to_owned()]));
        assert!(!blocks(false, &[]));
        assert!(!blocks(true, &["youtube.com".to_owned()]));
    }
}
