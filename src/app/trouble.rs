//! Сайт не открылся или сломался: заметить и предложить, что сделать. Что считать
//! поломкой и чем она лечится, решает `tabs::trouble`, здесь — вкладки, настройки и
//! окошко под адресной строкой (ui/trouble.js).
//!
//! Порядок такой. Заметили поломку — предлагаем шаги. Человек выбрал — меняем настройку
//! только для этого сайта и открываем страницу заново. Помогло — спрашиваем, оставить ли
//! так. Не помогло — возвращаем настройку и предлагаем следующий шаг.

use std::{
    collections::{HashMap, HashSet},
    time::{Duration, Instant},
};

use serde::{Deserialize, Serialize};

use super::App;
use crate::{
    events::UserEvent,
    ipc::ToUi,
    net::Mode,
    tabs::{
        TabId, script, sleep,
        trouble::{
            CIRCUIT_SETTLE, CIRCUIT_WAIT, CIRCUITS, Event, Facts, LOOKS, Loads, Look, OWN_PAGE,
            SLOW, Step, Trouble, Via,
        },
    },
};

/// Взгляд на страницу, которая всё ещё грузится ([`SLOW`]).
const SLOW_ROUND: usize = usize::MAX;

#[derive(Debug, Default)]
pub(super) struct State {
    loads: HashMap<TabId, Loads>,
    cases: HashMap<TabId, Case>,
    /// Первый взгляд увидел поломку — ждём, что скажет второй.
    doubts: HashSet<TabId>,
    /// Загрузились, пока их не было видно: посмотрим, когда откроют.
    unseen: HashSet<TabId>,
    /// Окошко закрыли крестиком: до перезапуска про эти сайты сами не напоминаем.
    muted: HashSet<String>,
}

/// Поломка на сайте во вкладке.
#[derive(Debug)]
struct Case {
    host: String,
    trouble: Trouble,
    /// Код ответа сайта, если он что-то объясняет.
    status: u16,
    tried: Vec<Step>,
    /// Что пробуем сейчас.
    trial: Option<Trial>,
    /// Какую цепочку Tor пробуем подряд и какая загрузка была до неё.
    circuit: u8,
    before: u64,
    at: Instant,
}

impl Case {
    /// Подбираем цепочку Tor, с которой сайт ответит.
    fn seeks_circuit(&self) -> bool {
        self.trial
            .is_some_and(|trial| trial.step == Step::Circuit && trial.stage == Stage::Wait)
    }
}

#[derive(Debug, Clone, Copy)]
struct Trial {
    step: Step,
    stage: Stage,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum Stage {
    /// Предлагаем шаги.
    Offer,
    /// Открываем заново.
    Wait,
    /// Страница открылась: оставить ли так.
    Ask,
}

/// Для окошка.
#[derive(Debug, Serialize)]
pub struct View {
    id: TabId,
    host: String,
    trouble: Trouble,
    status: u16,
    stage: Stage,
    /// Что пробуем (`wait`, `ask`) или что только что не помогло (`offer`).
    step: Option<Step>,
    steps: Vec<Step>,
    via: Via,
    /// Какую цепочку Tor пробуем и сколько их будет.
    circuit: u8,
    circuits: u8,
}

/// Щелчок в окошке.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Act {
    /// «Сайт не работает?» в окошке щита.
    Ask,
    /// Сделать `step`.
    Do,
    /// Помогло, оставить так.
    Keep,
    /// Вернуть как было.
    Undo,
    /// Не помогло.
    Failed,
    /// Закрыть и не напоминать про этот сайт.
    Close,
    /// Больше не предлагать нигде.
    Never,
}

impl Step {
    /// Этот шаг меняет настройку сайта, и её можно вернуть.
    fn undoable(self) -> bool {
        matches!(
            self,
            Self::NoBlock | Self::NoSpoof | Self::NoShield | Self::Direct | Self::Proxied
        )
    }
}

/// Имя сайта из адреса: без `www.`; не http(s) и свои серверы (localhost, IP) — `None`.
fn host_of(url: &str) -> Option<String> {
    let domain =
        matches!(url::Url::parse(url).ok()?.host()?, url::Host::Domain(host) if host.contains('.'));
    sleep::site(url).filter(|_| domain)
}

impl App {
    /// Началась загрузка страницы во вкладке.
    pub(super) fn trouble_started(&mut self, id: TabId, url: &str) {
        let now = Instant::now();
        let loads = self.trouble.loads.entry(id).or_default();
        let again = loads.started(url, now);
        let load = loads.load;
        let looping = loads.looping();
        self.trouble.doubts.remove(&id);
        self.trouble.unseen.remove(&id);
        let host = host_of(url);
        let gone = self.trouble.cases.get(&id).is_some_and(|case| {
            // Наша страница ошибки, повтор после шага, ходьба по сайту, пока ждём ответа, и
            // страница, которая ходит по кругу: иначе подсказка о нём гасла бы на следующем.
            let ours = case.trial.is_some()
                || now.duration_since(case.at) < OWN_PAGE
                || (looping && case.trouble == Trouble::Loop);
            !ours || host.as_deref() != Some(case.host.as_str())
        });
        if gone {
            self.trouble_drop_trial(id);
            self.trouble_close(id);
        }
        if host.is_none() || !self.settings.shield_help {
            return;
        }
        if again {
            self.trouble_found(id, Trouble::Loop, 0);
        }
        self.look_later(id, load, SLOW_ROUND, SLOW);
    }

    /// Страница загрузилась.
    pub(super) fn trouble_finished(&mut self, id: TabId) {
        // Во время пробы смотрим и с выключенными подсказками: человек её сам начал.
        if !self.settings.shield_help && !self.trouble.cases.contains_key(&id) {
            return;
        }
        let Some(load) = self.trouble.loads.get(&id).map(|l| l.load) else {
            return;
        };
        if self
            .tabs
            .get(id)
            .is_some_and(|tab| host_of(&tab.url).is_some())
        {
            self.look_later(id, load, 0, LOOKS[0]);
        }
    }

    /// Вкладку открыли: посмотрим на то, что загрузилось без неё.
    pub(super) fn trouble_shown(&mut self, id: TabId) {
        if self.trouble.unseen.remove(&id) {
            self.trouble_finished(id);
        }
    }

    /// Человек сам обновляет страницу или идёт назад и вперёд.
    pub(super) fn trouble_by_hand(&mut self, id: TabId) {
        if let Some(loads) = self.trouble.loads.get_mut(&id) {
            loads.by_hand();
        }
    }

    pub(super) fn trouble_gone(&mut self, id: TabId) {
        self.trouble_drop_trial(id);
        self.trouble.loads.remove(&id);
        self.trouble.cases.remove(&id);
        self.trouble.doubts.remove(&id);
        self.trouble.unseen.remove(&id);
    }

    fn look_later(&self, tab: TabId, load: u64, round: usize, after: Duration) {
        let events = self.events.clone();
        std::thread::spawn(move || {
            std::thread::sleep(after);
            let _ = events.send_event(UserEvent::Trouble(Event::Due { tab, load, round }));
        });
    }

    pub(super) fn on_trouble(&mut self, event: Event) {
        let same = |app: &Self, tab, load| {
            app.trouble
                .loads
                .get(&tab)
                .is_some_and(|loads| loads.load == load && !loads.failed())
        };
        match event {
            Event::Due { tab, load, round } => {
                if same(self, tab, load) {
                    self.trouble_look(tab, load, round);
                }
            }
            Event::Seen {
                tab,
                load,
                round,
                status,
                raw,
            } => {
                if same(self, tab, load)
                    && let Some(mut look) = Look::parse(&raw)
                {
                    if look.status == 0 {
                        look.status = status;
                    }
                    self.trouble_seen(tab, load, round, &look);
                }
            }
            Event::Circuit { tab, attempt } => self.trouble_circuit_silent(tab, attempt),
            Event::Failed { tab, .. } if self.tabs.get(tab).is_none() => {}
            Event::Failed { tab, kind } => {
                // На Mac о загрузке, которая не удалась, раньше отказа ничего не приходит.
                let now = Instant::now();
                self.trouble.loads.entry(tab).or_default().fail(now);
                let old = self.trouble.cases.get(&tab).is_some_and(|case| {
                    case.seeks_circuit() && now.duration_since(case.at) < CIRCUIT_SETTLE
                });
                if old {
                    return;
                }
                if self.settings.shield_help || self.trouble.cases.contains_key(&tab) {
                    self.trouble_found(tab, Trouble::of_failure(kind), 0);
                }
            }
        }
    }

    /// Спрашивает страницу, как она выглядит.
    fn trouble_look(&mut self, id: TabId, load: u64, round: usize) {
        let Some(tab) = self.tabs.get(id) else {
            return;
        };
        if round == SLOW_ROUND && !tab.loading {
            return;
        }
        // Спрятанная страница может ничего не рисовать, пока её не откроют.
        if !self.tabs.is_shown(id) || tab.is_waking() {
            self.trouble.unseen.insert(id);
            return;
        }
        let Some(webview) = &tab.webview else {
            return;
        };
        let events = self.events.clone();
        let status = crate::tabs::trouble::status(webview);
        script::ask(webview, crate::tabs::trouble::PROBE, move |raw| {
            let _ = events.send_event(UserEvent::Trouble(Event::Seen {
                tab: id,
                load,
                round,
                status,
                raw,
            }));
        });
    }

    fn trouble_seen(&mut self, id: TabId, load: u64, round: usize, look: &Look) {
        let trouble = look.trouble();
        // Сайт ответил, пусть и капчей: цепочка подошла, дальше решает человек.
        if trouble != Some(Trouble::Blank)
            && self
                .trouble
                .cases
                .get(&id)
                .is_some_and(|case| case.seeks_circuit() && case.trouble.silent())
        {
            self.trouble_close(id);
            return;
        }
        #[cfg(debug_assertions)]
        eprintln!("подсказка: вкладка {id}, взгляд {round}: {trouble:?} {look:?}");
        if round == SLOW_ROUND {
            if trouble == Some(Trouble::Blank) {
                self.trouble_found(id, Trouble::Slow, 0);
            }
            return;
        }
        // Поломка — то, что видно два раза подряд.
        let doubt = self.trouble.doubts.remove(&id);
        match trouble {
            Some(trouble) if doubt => self.trouble_found(id, trouble, look.status),
            Some(_) => {
                self.trouble.doubts.insert(id);
                self.look_later(id, load, round + 1, LOOKS[1]);
            }
            None => {
                self.trouble_fine(id);
                // Окно «выключите блокировщик» выходит не сразу.
                if round == 0 {
                    self.look_later(id, load, 1, LOOKS[1]);
                }
            }
        }
    }

    /// Страница открылась как следует. После пробы — вопрос, оставить ли так.
    fn trouble_fine(&mut self, id: TabId) {
        let Some(case) = self.trouble.cases.get_mut(&id) else {
            return;
        };
        match &mut case.trial {
            Some(trial) if trial.step.undoable() => {
                if trial.stage == Stage::Wait {
                    trial.stage = Stage::Ask;
                    self.push_trouble(id);
                }
            }
            Some(_) => self.trouble_close(id),
            None => {}
        }
    }

    fn trouble_found(&mut self, id: TabId, trouble: Trouble, status: u16) {
        let Some(host) = self.tabs.get(id).and_then(|tab| host_of(&tab.url)) else {
            return;
        };
        if let Some(case) = self.trouble.cases.get_mut(&id) {
            match case.trial {
                // Уже ответили «оставить» или ещё думают: вторую поломку не навязываем.
                Some(Trial {
                    stage: Stage::Ask, ..
                }) => return,
                Some(_) if case.seeks_circuit() && trouble.silent() && case.circuit < CIRCUITS => {
                    self.trouble_next_circuit(id);
                }
                Some(trial) => {
                    case.trouble = trouble;
                    case.status = status;
                    self.trouble_failed(id, trial.step);
                }
                // Человек уже выбирает, что делать.
                None => {}
            }
            return;
        }
        if self.trouble.muted.contains(&host) {
            return;
        }
        let steps = trouble.steps(self.trouble_facts(id), &[]);
        // Одно «Повторить» есть и на странице ошибки.
        let error_page = self.trouble.loads.get(&id).is_some_and(Loads::failed);
        let plain = error_page && steps == [Step::Retry];
        if steps.is_empty() || plain {
            return;
        }
        self.trouble_open(id, host, trouble, status);
    }

    fn trouble_open(&mut self, id: TabId, host: String, trouble: Trouble, status: u16) {
        self.trouble.cases.insert(
            id,
            Case {
                host,
                trouble,
                status,
                tried: Vec::new(),
                trial: None,
                circuit: 0,
                before: 0,
                at: Instant::now(),
            },
        );
        self.push_trouble(id);
    }

    /// Что сейчас действует на странице вкладки.
    fn trouble_facts(&self, id: TabId) -> Facts {
        let Some(tab) = self.tabs.get(id) else {
            return Facts::default();
        };
        let blocker = self.settings.adblock && !crate::adblock::site_allowed(&tab.url);
        Facts {
            blocker,
            blocked: blocker && crate::adblock::blocked(id) > 0,
            shield: self.shielded(&tab.url),
            via: self.trouble_via(&tab.url),
        }
    }

    pub(super) fn trouble_via(&self, url: &str) -> Via {
        if crate::net::tor_on() {
            return Via::Tor;
        }
        let view = self.net.view();
        if self.net.active() {
            return match (view.state, self.net.is_env()) {
                // Прокси ещё не подключился: не открывается ничего, и сайт ни при чём.
                (state, _) if state != "up" => Via::Plain,
                // Свой прокси из переменной окружения настройки не обходят.
                (_, true) => Via::Plain,
                _ if sleep::site_kept(&self.settings.proxy_bypass, url) => Via::Bypassed,
                _ if self.net.is_custom() => Via::Custom,
                _ => Via::Warp,
            };
        }
        if view.ready && self.settings.proxy_choice().mode == Mode::Warp {
            Via::WarpReady
        } else {
            Via::Plain
        }
    }

    fn push_trouble(&self, id: TabId) {
        let Some(case) = self.trouble.cases.get(&id) else {
            return;
        };
        let stage = case.trial.map_or(Stage::Offer, |trial| trial.stage);
        let view = View {
            id,
            host: case.host.clone(),
            trouble: case.trouble,
            status: case.status,
            stage,
            step: case
                .trial
                .map(|trial| trial.step)
                .or(case.tried.last().copied()),
            steps: if stage == Stage::Offer {
                case.trouble.steps(self.trouble_facts(id), &case.tried)
            } else {
                Vec::new()
            },
            via: self
                .tabs
                .get(id)
                .map_or(Via::Plain, |tab| self.trouble_via(&tab.url)),
            circuit: case.circuit,
            circuits: CIRCUITS,
        };
        self.send(&ToUi::Trouble {
            id,
            view: Some(view),
        });
    }

    fn trouble_close(&mut self, id: TabId) {
        if self.trouble.cases.remove(&id).is_some() {
            self.send(&ToUi::Trouble { id, view: None });
        }
    }

    /// Щелчок в окошке подсказки активной вкладки.
    pub(super) fn trouble_act(&mut self, act: Act, step: Option<Step>) {
        let Some(id) = self.active() else {
            return;
        };
        match act {
            Act::Ask => {
                let Some(host) = self.tabs.get(id).and_then(|tab| host_of(&tab.url)) else {
                    return;
                };
                self.trouble_open(id, host, Trouble::Asked, 0);
            }
            Act::Do => {
                if let Some(step) = step {
                    self.trouble_do(id, step);
                }
            }
            Act::Keep => self.trouble_close(id),
            Act::Undo => {
                let trial = self.trouble.cases.get(&id).and_then(|case| case.trial);
                if let Some(trial) = trial {
                    self.trouble_undo(id, trial.step);
                    self.trouble_close(id);
                    self.reload_tab(id);
                }
            }
            Act::Failed => {
                let trial = self.trouble.cases.get(&id).and_then(|case| case.trial);
                if let Some(trial) = trial {
                    self.trouble_failed(id, trial.step);
                }
            }
            Act::Close => {
                if let Some(case) = self.trouble.cases.get(&id) {
                    self.trouble.muted.insert(case.host.clone());
                }
                self.trouble_drop_trial(id);
                self.trouble_close(id);
            }
            Act::Never => {
                self.settings.shield_help = false;
                self.settings_changed_here();
                self.trouble_close(id);
                self.send(&ToUi::Toast {
                    text: "Больше не предложу. Включить снова можно в «Настройки → Слежка»",
                });
            }
        }
    }

    fn trouble_do(&mut self, id: TabId, step: Step) {
        let facts = self.trouble_facts(id);
        let Some(case) = self.trouble.cases.get_mut(&id) else {
            return;
        };
        if case.trial.is_some_and(|t| t.stage == Stage::Wait)
            || !case.trouble.steps(facts, &case.tried).contains(&step)
        {
            return;
        }
        case.trial = Some(Trial {
            step,
            stage: Stage::Wait,
        });
        case.circuit = 0;
        let host = case.host.clone();
        if step == Step::Circuit {
            self.trouble_next_circuit(id);
            return;
        }
        self.push_trouble(id);
        match step {
            Step::NoBlock => self.adblock_list(&host, true),
            Step::NoSpoof => self.shield_list(&host, true),
            Step::NoShield => {
                self.adblock_list(&host, true);
                self.shield_list(&host, true);
            }
            Step::Direct => self.proxy_site(&host, true),
            Step::Proxied => self.proxy_site(&host, false),
            Step::Warp => {
                // Дальше о WARP рассказывает его кнопка, а страницу откроет человек.
                self.toggle_proxy(true);
                self.trouble_close(id);
                self.reload_tab(id);
                return;
            }
            Step::Circuit | Step::Retry => {}
        }
        self.reload_tab_with(id, matches!(step, Step::NoBlock | Step::NoShield));
    }

    /// Новая цепочка Tor и страница заново; не ответит и с ней — следующая, до [`CIRCUITS`].
    fn trouble_next_circuit(&mut self, id: TabId) {
        if !self.net.new_circuit() {
            // Tor сам ещё подключается.
            self.trouble_failed(id, Step::Circuit);
            return;
        }
        let before = self.trouble.loads.get(&id).map_or(0, |loads| loads.load);
        let Some(case) = self.trouble.cases.get_mut(&id) else {
            return;
        };
        case.circuit += 1;
        case.before = before;
        case.at = Instant::now();
        let attempt = case.circuit;
        self.push_trouble(id);
        self.trouble_by_hand(id);
        self.reload_tab_with(id, false);
        let events = self.events.clone();
        std::thread::spawn(move || {
            std::thread::sleep(CIRCUIT_WAIT);
            let _ = events.send_event(UserEvent::Trouble(Event::Circuit { tab: id, attempt }));
        });
    }

    /// Прошло [`CIRCUIT_WAIT`]: если сайт с этой цепочкой молчит, берём следующую.
    fn trouble_circuit_silent(&mut self, id: TabId, attempt: u8) {
        let load = self.trouble.loads.get(&id).map_or(0, |loads| loads.load);
        let loading = self.tabs.get(id).is_some_and(|tab| tab.loading);
        let Some(case) = self.trouble.cases.get(&id) else {
            return;
        };
        if !case.seeks_circuit() || case.circuit != attempt {
            return;
        }
        // На Windows загрузка начинается с ответом сайта, в WebKit — с запросом.
        let silent = if cfg!(windows) {
            load == case.before
        } else {
            loading
        };
        if silent {
            self.trouble_found(id, Trouble::Slow, 0);
        } else if !loading && case.trouble.silent() {
            // Страница открыта, а взглянуть на неё не вышло: подбирать больше нечего.
            self.trouble_close(id);
        }
    }

    /// Возвращает то, что поменял шаг.
    fn trouble_undo(&mut self, id: TabId, step: Step) {
        let Some(host) = self.trouble.cases.get(&id).map(|case| case.host.clone()) else {
            return;
        };
        match step {
            Step::NoBlock => self.adblock_list(&host, false),
            Step::NoSpoof => self.shield_list(&host, false),
            Step::NoShield => {
                self.adblock_list(&host, false);
                self.shield_list(&host, false);
            }
            Step::Direct => self.proxy_site(&host, false),
            Step::Proxied => self.proxy_site(&host, true),
            Step::Warp | Step::Circuit | Step::Retry => {}
        }
    }

    /// Вкладку закрыли или ушли с сайта, не дождавшись, поможет ли шаг: настройку — назад.
    /// Иначе сайт так и остался бы мимо WARP, хотя напрямую не открылся.
    fn trouble_drop_trial(&mut self, id: TabId) {
        let trial = self.trouble.cases.get(&id).and_then(|case| case.trial);
        if let Some(trial) = trial.filter(|trial| trial.stage == Stage::Wait) {
            self.trouble_undo(id, trial.step);
        }
    }

    /// Шаг не помог: настройку — назад, и предлагаем следующий.
    fn trouble_failed(&mut self, id: TabId, step: Step) {
        self.trouble_undo(id, step);
        if let Some(case) = self.trouble.cases.get_mut(&id) {
            case.trial = None;
            case.at = Instant::now();
            case.tried.push(step);
        }
        self.push_trouble(id);
    }

    /// Сайт — мимо прокси (`direct`) или снова через него.
    fn proxy_site(&mut self, host: &str, direct: bool) {
        let mut list = self.settings.proxy_bypass.clone();
        list.retain(|site| site != host);
        if direct {
            list.push(host.to_owned());
        }
        self.settings.proxy_bypass = crate::settings::clean_bypass(&list);
        self.settings_changed_here();
        self.proxy_choice_changed();
    }

    /// Настройку поменял Rust: файл и копии настроек в окнах — по ней.
    pub(super) fn settings_changed_here(&mut self) {
        self.persist_settings();
        self.send(&ToUi::Settings {
            settings: &self.settings,
        });
        self.settings_to_other_windows();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_real_sites() {
        assert_eq!(
            host_of("https://www.example.com/a?b").as_deref(),
            Some("example.com")
        );
        assert_eq!(
            host_of("http://news.example.com:8080/").as_deref(),
            Some("news.example.com")
        );
        for url in [
            "http://localhost:3000/",
            "http://192.168.1.1/",
            "http://[::1]/",
            "file:///C:/a.html",
            "bastion://settings",
            "data:text/html,x",
            "",
        ] {
            assert_eq!(host_of(url), None, "{url}");
        }
    }
}
