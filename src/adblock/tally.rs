//! Кто следил: сколько раз и на какой доле страниц Bastion остановил каждую компанию.
//!
//! Счёт лежит только в профиле (`adblock/watchers.json`) и никуда не уходит. По нему не
//! узнать, где человек был: в нём одни имена из таблицы `owners.rs` и числа. Незнакомые
//! домены и отчёты сайтов самим себе идут общей строкой: свой счётчик бывает у одного
//! сайта, и его домен выдал бы сайт. Окна инкогнито в счёт не попадают. Выключается и
//! стирается в «Настройки → Слежка».

use std::collections::HashMap;

use serde::{Deserialize, Serialize};

/// Сайт шлёт отчёты сам себе.
pub const OWN: &str = "Сами сайты";
/// Тех, кого нет в таблице компаний.
pub const OTHERS: &str = "Остальные";

#[derive(Debug, Default, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Tally {
    /// С какого времени считаем (секунды Unix), 0 — ещё ничего не было.
    pub since: u64,
    /// Страниц открыто.
    pub pages: u64,
    /// Запросов остановлено.
    pub blocked: u64,
    companies: HashMap<String, Count>,
}

#[derive(Debug, Default, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
struct Count {
    /// Остановлено запросов.
    n: u64,
    /// На скольких страницах.
    pages: u64,
}

/// Строка списка для настроек.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Watcher {
    pub name: String,
    pub n: u64,
    pub pages: u64,
}

impl Tally {
    /// Открыта страница сайта.
    pub fn page(&mut self, now: u64) {
        if self.since == 0 {
            self.since = now;
        }
        self.pages += 1;
    }

    /// Остановлен запрос компании; `first` — первый на этой странице.
    pub fn stopped(&mut self, company: &'static str, first: bool) {
        self.blocked += 1;
        let count = self.companies.entry(company.to_owned()).or_default();
        count.n += 1;
        count.pages += u64::from(first);
    }

    /// Все компании: кто встречался чаще — по страницам, потом по запросам — выше.
    /// Общая строка незнакомых — последней.
    pub fn watchers(&self) -> Vec<Watcher> {
        let mut all: Vec<Watcher> = self
            .companies
            .iter()
            .map(|(name, c)| Watcher {
                name: name.clone(),
                n: c.n,
                pages: c.pages,
            })
            .collect();
        all.sort_unstable_by(|a, b| {
            (a.name == OTHERS, b.pages, b.n, &a.name).cmp(&(
                b.name == OTHERS,
                a.pages,
                a.n,
                &b.name,
            ))
        });
        all
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_pages_and_requests() {
        let mut t = Tally::default();
        t.page(100);
        t.stopped("Google", true);
        t.stopped("Google", false);
        t.stopped("Meta", true);
        t.stopped(OTHERS, true);
        t.stopped(OTHERS, false);
        t.page(200);
        t.stopped("Google", true);
        assert_eq!((t.since, t.pages, t.blocked), (100, 2, 6));
        let all = t.watchers();
        assert_eq!(
            all.iter()
                .map(|w| (w.name.as_str(), w.n, w.pages))
                .collect::<Vec<_>>(),
            [("Google", 3, 2), ("Meta", 1, 1), (OTHERS, 2, 1)]
        );
        // Файл читается обратно.
        let json = serde_json::to_string(&t).unwrap_or_default();
        assert_eq!(serde_json::from_str::<Tally>(&json).ok(), Some(t));
    }
}
