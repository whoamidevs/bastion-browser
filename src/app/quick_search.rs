//! Быстрый поиск по всему (Ctrl+Shift+A, `ui/quick.js`): вкладки, закладки, история и
//! настройки в одном окошке. Вкладки своего окна и настройки интерфейс ищет сам, здесь —
//! закладки, история и вкладки других окон.

use super::{App, display_title};
use crate::ipc::{QuickTab, Suggestion, ToUi};

const BOOKMARKS: usize = 6;
const HISTORY: usize = 12;
const OTHER_TABS: usize = 20;

impl App {
    /// `alt` — тот же запрос в другой раскладке («пшергиб» — «github»): по нему ищем,
    /// когда набранное не нашлось. Пустой запрос — недавно посещённые страницы.
    pub(super) fn quick_search(&self, q: &str, alt: &str) {
        let (bookmarks, history) = if q.trim().is_empty() {
            (Vec::new(), self.history.recent(HISTORY))
        } else {
            let find = |q: &str| -> (Vec<Suggestion>, Vec<Suggestion>) {
                (
                    self.bookmarks.search(q, BOOKMARKS),
                    self.history.search(q, HISTORY),
                )
            };
            let found = find(q);
            if found.0.is_empty() && found.1.is_empty() && !alt.is_empty() {
                find(alt)
            } else {
                found
            }
        };
        // Обычное окно не показывает вкладки инкогнито, и наоборот.
        let private = self.win().private;
        let tabs = self
            .tabs
            .iter()
            .filter(|t| t.private == private && self.tabs.win_of(t.id) != Some(self.cur))
            .map(|t| QuickTab {
                id: t.id,
                title: if t.title.is_empty() {
                    display_title(&t.url)
                } else {
                    t.title.clone()
                },
                url: t.url.clone(),
            })
            .filter(|t| {
                let hay = format!("{} {}", t.title, t.url).to_lowercase();
                let has = |q: &str| {
                    q.split_whitespace()
                        .all(|w| hay.contains(&w.to_lowercase()))
                };
                has(q) || (!alt.is_empty() && has(alt))
            })
            .take(OTHER_TABS)
            .collect();
        self.send(&ToUi::Quick {
            q,
            tabs,
            items: bookmarks.into_iter().chain(history).collect(),
        });
    }
}
