//! Игровой режим: пока идёт игра (`system::game`), Bastion отдаёт ей память. Фоновые
//! вкладки, спрятанные мини-приложения и панель ИИ засыпают сразу, а не через
//! `sleep_minutes`, а окно, которое игра закрыла целиком, ведёт себя как свёрнутое.
//!
//! Не трогаем то же, что и таймер (звук, загрузки, недописанный текст, «не усыплять»),
//! и ещё сайты, которым разрешён микрофон: в голосовом чате бывает тихо, а сон оборвал
//! бы разговор. Они засыпают по обычному таймеру.

use std::{collections::HashSet, time::Duration};

use super::App;
use crate::{
    ipc::ToUi,
    storage::permissions::{Decision, Perm},
    system::game::{self, Change, Watch},
    tabs::{TabId, permissions::origin_of, sleep},
};

#[derive(Default)]
pub(super) struct State {
    watch: Watch,
    /// Вкладки, уснувшие за эту игру.
    slept: HashSet<TabId>,
    /// Игра закрыта: сказать, когда человек вернётся в Bastion.
    note: Option<usize>,
    /// Последняя игра этого запуска — для настроек.
    last: Option<String>,
}

impl App {
    /// Проверка по таймеру и когда окно Bastion вышло вперёд.
    pub(super) fn game_step(&mut self) {
        let was = self.game.watch.on();
        let change = if self.settings.game_mode {
            let front = game::front(&self.settings.game_apps, &self.settings.game_ignore);
            self.game.watch.step(front, game::alive)
        } else if was {
            self.game.watch.stop();
            Change::Ended
        } else {
            Change::None
        };
        match change {
            Change::Started => {
                self.game.slept.clear();
                self.game.note = None;
                self.game.last = self.game.watch.exe().map(str::to_string);
                self.push_game();
                self.game_sleep(Duration::ZERO);
            }
            Change::Ended => {
                let slept = std::mem::take(&mut self.game.slept).len();
                self.game.note = (slept > 0 && self.settings.game_mode).then_some(slept);
                self.push_game();
            }
            // Вкладка, в которую заглянули во время игры, засыпает через минуту.
            Change::None if was => self.game_sleep(sleep::LOW_MEMORY_IDLE),
            Change::None => {}
        }
        if was || self.game.watch.on() {
            self.game_windows();
        }
        if let Some(win) = self.foreground()
            && let Some(slept) = self.game.note.take()
        {
            self.enter(win);
            let text = format!("Пока вы играли, Bastion усыпил {}", tabs_word(slept));
            self.send(&ToUi::Toast { text: &text });
        }
    }

    pub(super) fn game_on(&self) -> bool {
        self.game.watch.on()
    }

    /// Вкладка уснула: считаем, сколько их за игру.
    pub(super) fn game_slept(&mut self, id: TabId) {
        if self.game.watch.on() {
            self.game.slept.insert(id);
        }
    }

    /// Списки игр или сам режим поменяли в настройках.
    pub(super) fn game_settings_changed(&mut self) {
        let named = self.game.watch.exe().unwrap_or_default();
        if self.settings.game_ignore.iter().any(|a| a == named) {
            self.game.watch.stop();
            self.game.slept.clear();
            self.push_game();
            self.game_windows();
        } else if !self.settings.game_mode {
            self.game_step();
        }
    }

    pub(super) fn push_game(&self) {
        self.send(&ToUi::Game {
            on: self.game.watch.on(),
            exe: self.game.last.as_deref().unwrap_or_default(),
        });
    }

    fn game_sleep(&mut self, idle: Duration) {
        // «Усыплять вкладки: никогда» — это никогда: остаётся только экономный режим.
        if self.settings.sleep_minutes == 0 {
            return;
        }
        let ids: Vec<TabId> = self
            .sleep_candidates()
            .into_iter()
            .filter(|(seen, _)| seen.elapsed() >= idle)
            .map(|(_, id)| id)
            .collect();
        for id in ids {
            let url = self.tabs.get(id).map(|t| t.url.clone());
            if !self.may_talk(id, url.as_deref()) {
                self.request_sleep(id);
            }
        }
        if !self.downloads.busy_untracked() {
            self.ai.sleep_if_idle(Some(idle));
        }
        let apps: Vec<(TabId, Option<String>)> = self
            .web_apps
            .live
            .iter()
            .map(|app| (app.id, app.webview.url().ok()))
            .collect();
        let talking: Vec<TabId> = apps
            .into_iter()
            .filter(|(id, url)| self.may_talk(*id, url.as_deref()))
            .map(|(id, _)| id)
            .collect();
        self.sleep_web_apps(Some(idle), &talking);
    }

    /// Странице разрешён микрофон: в ней может идти разговор.
    fn may_talk(&mut self, id: TabId, url: Option<&str>) -> bool {
        let site = url.and_then(origin_of);
        self.permission_state(id, site.as_deref(), Perm::Microphone) == Some(Decision::Allow)
    }

    /// Окна, закрытые игрой, — в экономный режим, видимые — обратно.
    fn game_windows(&mut self) {
        let back = self.cur;
        let wins: Vec<_> = self.wins.iter().map(|w| w.id).collect();
        for win in wins {
            self.enter(win);
            self.sync_minimized();
        }
        self.enter(back);
    }
}

/// «1 вкладку», «3 вкладки», «12 вкладок».
fn tabs_word(n: usize) -> String {
    let word = match (n % 10, n % 100) {
        (_, 11..=14) => "вкладок",
        (1, _) => "вкладку",
        (2..=4, _) => "вкладки",
        _ => "вкладок",
    };
    format!("{n} {word}")
}

#[cfg(test)]
mod tests {
    use super::tabs_word;

    #[test]
    fn counts_tabs_in_russian() {
        for (n, want) in [
            (1, "1 вкладку"),
            (3, "3 вкладки"),
            (5, "5 вкладок"),
            (12, "12 вкладок"),
            (21, "21 вкладку"),
        ] {
            assert_eq!(tabs_word(n), want);
        }
    }
}
