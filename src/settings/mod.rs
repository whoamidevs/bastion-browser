//! Настройки браузера. Внешний вид хранится как непрозрачный JSON:
//! его схему знает только интерфейс, Rust лишь ограничивает размер.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

use crate::{
    ipc::SettingsIn,
    storage,
    system::game,
    tabs::{
        identity::{self, Agent, Referer},
        omnibox::{self, Engine, Search},
        shield::{self, Canvas, Device},
        sleep, sponsor, youtube,
    },
    web_apps::{self, WebApp},
};

pub const FILE: &str = "settings.json";
const MAX_SLEEP_MINUTES: u32 = 24 * 60;
/// Ползунок «Фоновых вкладок в памяти»: 1–30 и «без ограничения» (0).
const MAX_LIVE_TABS: u32 = 30;
/// Сколько доменов можно увести напрямую мимо прокси.
const MAX_BYPASS: usize = 200;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct ThemeColors {
    pub window: String,
    pub page: String,
    /// Что сайты видят в `prefers-color-scheme`: dark, light или auto (как в системе).
    pub scheme: String,
}

impl Default for ThemeColors {
    fn default() -> Self {
        Self {
            window: "#141418".into(),
            page: "#19191e".into(),
            scheme: "dark".into(),
        }
    }
}

impl ThemeColors {
    pub fn theme(&self) -> wry::Theme {
        match self.scheme.as_str() {
            "light" => wry::Theme::Light,
            "auto" => wry::Theme::Auto,
            _ => wry::Theme::Dark,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Settings {
    /// Тема, раскладка, шрифты, свой CSS — всё, что настраивает интерфейс.
    pub appearance: Map<String, Value>,
    /// Поисковая система адресной строки.
    #[serde(deserialize_with = "omnibox::lenient_engine")]
    pub search_engine: Engine,
    /// Свой адрес поиска с `%s` на месте запроса (для `custom`). Хранится,
    /// даже когда выбрана другая система, чтобы к нему можно было вернуться.
    pub search_custom: String,
    /// Запрос из адресной строки уходит и в поисковую систему, и в AI Mode.
    pub double_search: bool,
    /// Подсказки поисковой системы в адресной строке: набранное уходит в неё
    /// ещё до Enter (см. `suggest`, PRIVACY.md).
    pub search_suggest: bool,
    /// Помощник отправляет вопросы модели через посредника (см. `agent`, PRIVACY.md).
    pub helper_ai: bool,
    /// Прокси включён — кнопка на панели (см. `net`).
    pub proxy_on: bool,
    /// Через что прокси: встроенный WARP или свой («Настройки → Прокси»).
    #[serde(deserialize_with = "identity::lenient")]
    pub proxy_mode: crate::net::Mode,
    /// Адрес своего прокси: `socks5://host:port` или `http://host:port`.
    pub proxy_custom: String,
    /// Домены, которые идут напрямую, мимо WARP/своего прокси. `yandex.ru`
    /// покрывает и поддомены (`www.yandex.ru`); DNS у них — системный.
    pub proxy_bypass: Vec<String>,
    /// IPv6 внутри туннеля WARP. Выключен: WARP у многих теряет IPv6, и сайты висят.
    pub warp_ipv6: bool,
    /// Режим Tor: вкладки и сам Bastion ходят только через сеть Tor.
    pub tor: bool,
    /// Цепочка Tor прервалась — ждать человека, а не строить новую сразу.
    pub tor_stop: bool,
    /// Как подключаться к сети Tor и свои мосты, по одному в строке.
    #[serde(deserialize_with = "identity::lenient")]
    pub tor_mode: crate::net::tor::Mode,
    pub tor_bridges: String,
    /// Прежний «прокси только для ИИ»: читается, чтобы перенести адрес в `proxy`,
    /// и больше не записывается.
    #[serde(skip_serializing)]
    ai_proxy: String,
    /// Был прокси для ИИ: сказать, что его заменила кнопка WARP, и записать настройки.
    #[serde(skip)]
    pub moved_ai_proxy: bool,
    /// Закрытая панель ИИ при следующем открытии начинает новый разговор,
    /// а не показывает прежний (см. `App::ai_step`).
    pub ai_new_chat: bool,
    /// Самые посещаемые сайты из истории на плитках новой вкладки, после закреплённых.
    /// Выключены — на новой вкладке только закреплённые сайты и «+» (см. `App::newtab_tiles`).
    pub newtab_frequent: bool,
    /// Шапка Google в панели ИИ (значки, «Войти», вкладки «Режим ИИ / Все / Картинки…»).
    /// По умолчанию спрятана: ответу — всё место панели (см. `ai_panel::header`).
    pub ai_google_header: bool,
    /// Новая пустая вкладка закрывает прежние пустые вкладки окна (см. `App::new_tab`):
    /// сколько ни жми Ctrl+T, пустая вкладка одна.
    pub newtab_single: bool,
    /// Открывать вкладки прошлого запуска. Выключено — Bastion, запущенный человеком,
    /// начинает с новой вкладки (закреплённые остаются). Перезапуск самим Bastion
    /// (обновление, WARP, сбой движка) и запуск после вылета вкладки возвращают всегда.
    pub restore_tabs: bool,
    /// Окно при запуске — развёрнутым на весь экран, как бы его ни закрыли.
    /// Самый первый запуск (сессии ещё нет) открывает развёрнутое окно и без этого.
    pub start_maximized: bool,
    /// Своя папка для загрузок; пусто — системная «Загрузки» (см. `downloads::folder`).
    /// Папки нет (флешку вынули) — файлы снова идут в системную.
    pub download_dir: String,
    /// Через сколько минут неактивности усыплять вкладку (0 — никогда).
    pub sleep_minutes: u32,
    /// Сколько фоновых вкладок держать загруженными (0 — без ограничения).
    /// Лишние, самые давние, засыпают сразу.
    pub live_tabs: u32,
    /// Когда системе не хватает памяти, усыплять через минуту, не дожидаясь `sleep_minutes`.
    /// Выключено, пока человек не попросит: иначе выбранный им срок не соблюдается.
    pub low_memory_sleep: bool,
    /// Сайты, вкладки которых не засыпают, как с «не усыплять»: `youtube.com` —
    /// это и `www.youtube.com`, и `m.youtube.com` (см. `tabs::sleep::site`).
    #[serde(deserialize_with = "sleep::lenient_sites")]
    pub no_sleep_sites: Vec<String>,
    /// Игровой режим: пока идёт игра, фоновые вкладки засыпают сразу (см. `system::game`).
    pub game_mode: bool,
    /// Программы, которые всегда считаются игрой, и те, что никогда: `cs2.exe`.
    #[serde(deserialize_with = "sleep::lenient_sites")]
    pub game_apps: Vec<String>,
    #[serde(deserialize_with = "sleep::lenient_sites")]
    pub game_ignore: Vec<String>,
    /// Мини-приложения: сайты в панели рядом со страницей (см. `web_apps`).
    pub web_apps_on: bool,
    #[serde(deserialize_with = "web_apps::lenient")]
    pub web_apps: Vec<WebApp>,
    /// Усыплять спрятанные приложения через `sleep_minutes`, как вкладки.
    pub web_apps_sleep: bool,
    /// Цвета темы, чтобы новые webview не мигали белым.
    pub colors: ThemeColors,
    /// Пройдено ли приветствие первого запуска.
    pub onboarded: bool,
    /// Принудительно затемнять сайты без своей тёмной темы (WebView2, после перезапуска).
    pub force_dark: bool,
    /// Узнавать у GitHub о новых версиях (раз в несколько часов).
    pub check_updates: bool,
    /// Новую версию, найденную при запуске, предлагать окошком. Выключено — только
    /// кнопка на панели и уведомление.
    pub offer_updates: bool,
    /// Следить и за бета-версиями (каждый коммит в main, до выпуска версии).
    /// `None` — ещё не решали: бета-версия при первом запуске включает их сама,
    /// и копия остаётся в этом канале, даже если потом поставят обычный выпуск.
    pub beta: Option<bool>,
    /// Linux: обходы WebKitGTK для NVIDIA (мигание, окно закрывается само).
    /// Применяются при запуске, см. `system::gpu`.
    pub gpu: crate::system::gpu::Gpu,
    /// Linux: интерфейс (панель, вкладки, островок) рисует процессор, а не видеокарта.
    /// Без своего GL-контекста и буферов композитора процесс интерфейса занимает
    /// заметно меньше памяти; анимации считает процессор. Применяется при запуске.
    pub ui_cpu: bool,
    /// Перевод страниц: язык, автоперевод, предлагать ли перевод.
    pub translate: crate::translate::Prefs,
    /// Убирать метки слежки (`utm_*`, `fbclid`, `gclid`…) из открываемых адресов.
    pub strip_tracking: bool,
    /// Отправлять разработчику отчёт, если Bastion вылетит (см. `reports`).
    pub crash_reports: bool,
    /// Раз в час отмечаться на сервере статистики (см. `stats`, PRIVACY.md).
    pub usage_stats: bool,
    /// Блокировать рекламу во вкладках (см. `adblock`).
    pub adblock: bool,
    /// Раз в несколько дней скачивать свежие списки фильтров рекламы (PRIVACY.md).
    pub adblock_updates: bool,
    /// Скрывать окошки «Примите cookie» (работает вместе с блокировкой рекламы).
    pub adblock_cookies: bool,
    /// Перематывать рекламные вставки в роликах YouTube (см. `tabs::sponsor`, PRIVACY.md).
    pub sponsor: bool,
    /// Что именно пропускать (виды из `sponsor::KINDS`).
    #[serde(deserialize_with = "identity::lenient")]
    pub sponsor_kinds: Vec<String>,
    /// Сайты, где реклама не блокируется: `example.com` — и его поддомены.
    #[serde(deserialize_with = "sleep::lenient_sites")]
    pub adblock_sites: Vec<String>,
    /// Статус в Discord (см. `discord`, PRIVACY.md). Включён, пока его не выключат;
    /// до приветствия, где об этом сказано, не показывается (см. `App::sync_discord`).
    pub discord: bool,
    /// Человек сам включал или выключал статус. Раньше он был выключен по умолчанию, и
    /// `discord: false` без этой отметки — прежнее умолчание, а не выбор (`fix_discord`).
    pub discord_chosen: bool,
    #[serde(deserialize_with = "identity::lenient")]
    pub discord_show: crate::discord::Show,
    /// Своя строка статуса (для `text`). Хранится и при другом выборе.
    pub discord_text: String,
    /// Показывать, сколько времени открыт Bastion.
    pub discord_time: bool,
    /// Защита от слежки: замечать, что сайты выспрашивают, и подменять (см. `tabs::shield`).
    pub shield: bool,
    /// Не загружать программы записи действий: Вебвизор, Hotjar, Clarity…
    pub shield_recorders: bool,
    /// Какие из них всё же загружать (имена из `shield::RECORDERS`).
    #[serde(deserialize_with = "identity::lenient")]
    pub shield_allowed: Vec<String>,
    /// Не загружать счётчики и сбор статистики (EasyPrivacy, RU AdList: Counters).
    pub shield_counters: bool,
    /// Не отправлять отчёты сайтов самим себе (assets/adblock/telemetry.txt).
    pub shield_telemetry: bool,
    /// Не отправлять никакие отчёты, ответа на которые страница не ждёт.
    pub shield_beacons: bool,
    /// Просить сайты не продавать данные: сигнал Global Privacy Control.
    pub shield_gpc: bool,
    /// Не принимать cookie чужих сайтов (Windows — после перезапуска).
    pub shield_cookies: bool,
    /// Скрывать мелкие приметы: тип сети, раскладку, место на диске, точную версию браузера.
    pub shield_traits: bool,
    /// Скрывать шрифты, которых нет у большинства.
    pub shield_fonts: bool,
    /// Вести счёт, какие компании следили на сайтах (только на этом компьютере).
    pub shield_stats: bool,
    /// Не давать незнакомым программам записывать страницу.
    pub shield_replay: bool,
    /// Какие признаки слежки не показывать (виды из `shield::KINDS`).
    #[serde(deserialize_with = "identity::lenient")]
    pub shield_ignore: Vec<String>,
    /// Оранжевая точка на щите, когда сайт собирает отпечаток или записывает действия.
    pub shield_dot: bool,
    /// Часовой пояс для сайтов: пусто — настоящий, `random` — свой на каждом сайте.
    pub shield_timezone: String,
    #[serde(deserialize_with = "identity::lenient")]
    pub shield_canvas: Canvas,
    /// Звук; `None` (настройки прежних сборок) — как картинки.
    #[serde(deserialize_with = "identity::lenient")]
    pub shield_audio: Option<Canvas>,
    #[serde(deserialize_with = "identity::lenient")]
    pub shield_device: Device,
    /// Свой компьютер для `Device::Custom` (см. `shield::Machine`).
    #[serde(deserialize_with = "identity::lenient")]
    pub shield_gpu: u8,
    #[serde(deserialize_with = "identity::lenient")]
    pub shield_cores: u8,
    #[serde(deserialize_with = "identity::lenient")]
    pub shield_memory: u8,
    pub shield_screen: String,
    /// Не показывать сайтам список голосов.
    pub shield_voices: bool,
    /// Язык для сайтов (`en-US`): пусто — настоящий.
    pub shield_language: String,
    /// Убрать у страниц WebRTC.
    pub shield_webrtc: bool,
    /// Пока вкладки идут через прокси, звонки на сайтах не выдают настоящий адрес.
    pub shield_ip: bool,
    /// Не говорить сайту, что человек ушёл на другую вкладку.
    pub shield_stay: bool,
    /// Не давать чужим скриптам слушать мышь и клавиатуру всей страницы.
    pub shield_deaf: bool,
    /// Windows: сайты видят обычный Edge, а не программу на его движке.
    pub shield_edge: bool,
    /// Что сайты узнают об окне Bastion.
    #[serde(deserialize_with = "identity::lenient")]
    pub shield_window: shield::Window,
    /// Сколько живут метки, которые скрипты сайта кладут в cookie.
    #[serde(deserialize_with = "identity::lenient")]
    pub shield_trail: shield::Trail,
    /// Чужим сайтам — адрес сайта, с которого пришли, без самой страницы.
    pub shield_origin: bool,
    /// Не показывать окошки «Войти через Google», которые выскакивают сами.
    pub shield_prompts: bool,
    /// Стирать cookie и данные сайта, когда закрыта последняя его вкладка.
    pub shield_forget: bool,
    /// Какие сайты не забывать.
    #[serde(deserialize_with = "sleep::lenient_sites")]
    pub shield_remember: Vec<String>,
    /// Предлагать, что сделать, если сайт не открылся или сломался.
    pub shield_help: bool,
    /// Сайты, на которых защита от слежки молчит.
    #[serde(deserialize_with = "sleep::lenient_sites")]
    pub shield_sites: Vec<String>,
    /// Каким браузером вкладки представляются сайтам.
    #[serde(deserialize_with = "identity::lenient")]
    pub user_agent: Agent,
    /// Своя строка User-Agent (для `custom`). Хранится и при другом выборе.
    pub user_agent_custom: String,
    /// Что вкладки шлют в заголовке Referer.
    #[serde(deserialize_with = "identity::lenient")]
    pub referer: Referer,
    /// Свой адрес для Referer (для `custom`).
    pub referer_custom: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            appearance: Map::new(),
            search_engine: Engine::DuckDuckGo,
            search_custom: String::new(),
            double_search: true,
            search_suggest: true,
            helper_ai: true,
            proxy_on: false,
            proxy_mode: crate::net::Mode::Warp,
            proxy_custom: String::new(),
            proxy_bypass: Vec::new(),
            warp_ipv6: false,
            tor: false,
            tor_stop: false,
            tor_mode: crate::net::tor::Mode::Auto,
            tor_bridges: String::new(),
            ai_proxy: String::new(),
            moved_ai_proxy: false,
            ai_new_chat: true,
            ai_google_header: false,
            newtab_frequent: true,
            newtab_single: true,
            restore_tabs: true,
            start_maximized: false,
            download_dir: String::new(),
            sleep_minutes: 5,
            live_tabs: 3,
            low_memory_sleep: false,
            no_sleep_sites: Vec::new(),
            game_mode: true,
            game_apps: Vec::new(),
            game_ignore: Vec::new(),
            web_apps_on: true,
            web_apps: web_apps::defaults(),
            web_apps_sleep: true,
            colors: ThemeColors::default(),
            onboarded: false,
            force_dark: false,
            check_updates: true,
            offer_updates: true,
            beta: None,
            gpu: crate::system::gpu::Gpu::Auto,
            ui_cpu: false,
            translate: crate::translate::Prefs::default(),
            strip_tracking: true,
            crash_reports: true,
            usage_stats: true,
            adblock: true,
            adblock_updates: true,
            adblock_cookies: true,
            sponsor: true,
            sponsor_kinds: sponsor::usual(),
            adblock_sites: Vec::new(),
            discord: true,
            discord_chosen: false,
            discord_show: crate::discord::Show::App,
            discord_text: String::new(),
            discord_time: true,
            shield: true,
            shield_recorders: true,
            shield_allowed: Vec::new(),
            shield_counters: true,
            shield_telemetry: true,
            shield_beacons: false,
            shield_gpc: true,
            shield_cookies: true,
            shield_traits: true,
            shield_fonts: false,
            shield_stats: true,
            shield_replay: false,
            shield_ignore: Vec::new(),
            shield_dot: true,
            shield_timezone: String::new(),
            shield_canvas: Canvas::Default,
            shield_audio: None,
            shield_device: Device::Default,
            shield_gpu: 0,
            shield_cores: 8,
            shield_memory: 8,
            shield_screen: "1920x1080".into(),
            shield_voices: false,
            shield_language: String::new(),
            shield_webrtc: false,
            shield_ip: true,
            shield_stay: false,
            shield_deaf: false,
            shield_edge: true,
            shield_window: shield::Window::Hide,
            shield_trail: shield::Trail::Trackers,
            shield_origin: true,
            shield_prompts: true,
            shield_forget: false,
            shield_remember: Vec::new(),
            shield_help: true,
            shield_sites: Vec::new(),
            user_agent: Agent::Default,
            user_agent_custom: String::new(),
            referer: Referer::Default,
            referer_custom: String::new(),
        }
    }
}

/// Файл настроек: по нему видно, писал ли его Bastion без сроков жизни меток.
struct Stored(Settings, bool);

impl<'de> Deserialize<'de> for Stored {
    fn deserialize<D: serde::Deserializer<'de>>(from: D) -> Result<Self, D::Error> {
        let file = serde_json::Value::deserialize(from)?;
        let old = file.get("shield_trail").is_none();
        let settings = serde_json::from_value(file).map_err(serde::de::Error::custom)?;
        Ok(Self(settings, old))
    }
}

impl Stored {
    fn settings(self) -> Settings {
        let Self(mut settings, old) = self;
        if old {
            settings.keep_shield_level();
        }
        settings
    }
}

impl Settings {
    pub fn load(paths: &storage::Paths) -> Self {
        storage::read_json::<Stored>(&paths.root.join(FILE))
            .map(|stored| stored.settings().sanitized())
            .unwrap_or_default()
    }

    /// Файл написан Bastion, где уровней защиты было меньше настроек, чем теперь: у кого
    /// стоял «Максимум» или «Только замечать», тому и новое — как на этом уровне.
    fn keep_shield_level(&mut self) {
        let plain = self.shield_canvas == shield::Canvas::Default
            && self.shield_device == shield::Device::Default
            && self.shield_timezone.is_empty();
        let all = [
            self.shield_traits,
            self.shield_fonts,
            self.shield_beacons,
            self.shield_webrtc,
            self.shield_stay,
            self.shield_replay,
            self.shield_voices,
        ];
        if self.shield_timezone == "UTC" && all.iter().all(|on| *on) {
            self.shield_trail = shield::Trail::Week;
        } else if plain && !all.contains(&true) && !self.shield_deaf {
            self.shield_window = shield::Window::Real;
            self.shield_trail = shield::Trail::Keep;
            self.shield_origin = false;
            self.shield_edge = false;
        }
    }

    // Вне Linux — только в тестах: там сразу пишется лишь выбор видеокарты.
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    pub fn save(&self, paths: &storage::Paths) -> anyhow::Result<()> {
        storage::write_json(&paths.root.join(FILE), self)
    }

    /// То же в фоне: настройки меняются движением ползунка, и окно не должно ждать диск.
    pub fn save_later(&self, paths: &storage::Paths) -> anyhow::Result<()> {
        storage::write_json_later(&paths.root.join(FILE), self)
    }

    /// Выбор прокси для `net`.
    pub fn proxy_choice(&self) -> crate::net::Choice {
        crate::net::Choice {
            mode: self.proxy_mode,
            custom: self.proxy_custom.clone(),
            ipv6: self.warp_ipv6,
            bypass: self.proxy_bypass.clone(),
            tor_on: self.tor,
            tor: self.tor_mode,
            tor_stop: self.tor_stop,
            tor_bridges: self.tor_bridges.clone(),
        }
    }

    /// Применяет присланные интерфейсом значения. Адрес прокси проверяется отдельно.
    pub fn apply(&mut self, incoming: SettingsIn) {
        // Прокси: интерфейс без этих полей их не шлёт — тогда не трогаем.
        // Адрес своего прокси приложение уже проверило.
        if let Some(mode) = incoming.proxy_mode {
            if mode != self.proxy_mode && mode == crate::net::Mode::Warp {
                self.proxy_on = false;
            }
            self.proxy_mode = mode;
        }
        if let Some(custom) = incoming.proxy_custom {
            let custom = custom.trim().to_string();
            // Вписали новый адрес своего прокси — его затем и вписали: включаем.
            if self.proxy_mode == crate::net::Mode::Custom
                && !custom.is_empty()
                && custom != self.proxy_custom
            {
                self.proxy_on = true;
            }
            self.proxy_custom = custom;
        }
        if let Some(list) = incoming.proxy_bypass {
            self.proxy_bypass = clean_bypass(&list);
        }
        if let Some(mode) = incoming.tor_mode {
            self.tor_mode = mode;
        }
        if let Some(on) = incoming.tor_stop {
            self.tor_stop = on;
        }
        // Мосты приложение уже проверило.
        if let Some(bridges) = incoming.tor_bridges {
            self.tor_bridges = bridges.trim().to_string();
        }
        if let Some(on) = incoming.warp_ipv6 {
            self.warp_ipv6 = on;
        }
        self.appearance = incoming.appearance;
        self.search_engine = incoming.search_engine;
        self.search_custom = incoming.search_custom.trim().to_string();
        self.fix_search();
        self.double_search = incoming.double_search;
        self.sleep_minutes = incoming.sleep_minutes.min(MAX_SLEEP_MINUTES);
        self.live_tabs = incoming.live_tabs.min(MAX_LIVE_TABS);
        if let Some(on) = incoming.low_memory_sleep {
            self.low_memory_sleep = on;
        }
        // Интерфейс без списка сайтов поле не шлёт — тогда не трогаем.
        if let Some(sites) = incoming.no_sleep_sites {
            self.no_sleep_sites = sleep::clean_sites(&sites);
        }
        if let Some(on) = incoming.game_mode {
            self.game_mode = on;
        }
        if let Some(apps) = incoming.game_apps {
            self.game_apps = game::clean_apps(&apps);
        }
        if let Some(apps) = incoming.game_ignore {
            self.game_ignore = game::clean_apps(&apps);
        }
        if let Some(on) = incoming.web_apps_on {
            self.web_apps_on = on;
        }
        if let Some(list) = incoming.web_apps {
            self.web_apps = web_apps::clean(&list);
        }
        if let Some(on) = incoming.web_apps_sleep {
            self.web_apps_sleep = on;
        }
        self.onboarded |= incoming.onboarded;
        self.force_dark = incoming.force_dark;
        self.check_updates = incoming.check_updates;
        if let Some(on) = incoming.offer_updates {
            self.offer_updates = on;
        }
        // Интерфейс без этого переключателя поле не шлёт — тогда не трогаем.
        if let Some(on) = incoming.strip_tracking {
            self.strip_tracking = on;
        }
        if let Some(on) = incoming.crash_reports {
            self.crash_reports = on;
        }
        if let Some(on) = incoming.usage_stats {
            self.usage_stats = on;
        }
        if let Some(on) = incoming.adblock {
            self.adblock = on;
        }
        if let Some(on) = incoming.adblock_updates {
            self.adblock_updates = on;
        }
        if let Some(on) = incoming.adblock_cookies {
            self.adblock_cookies = on;
        }
        if let Some(on) = incoming.sponsor {
            self.sponsor = on;
        }
        if let Some(kinds) = incoming.sponsor_kinds {
            self.sponsor_kinds = kinds;
            sponsor::clean(&mut self.sponsor_kinds);
        }
        if let Some(on) = incoming.search_suggest {
            self.search_suggest = on;
        }
        if let Some(on) = incoming.helper_ai {
            self.helper_ai = on;
        }
        if let Some(on) = incoming.ai_new_chat {
            self.ai_new_chat = on;
        }
        if let Some(on) = incoming.ai_google_header {
            self.ai_google_header = on;
        }
        if let Some(on) = incoming.newtab_frequent {
            self.newtab_frequent = on;
        }
        if let Some(on) = incoming.newtab_single {
            self.newtab_single = on;
        }
        if let Some(on) = incoming.restore_tabs {
            self.restore_tabs = on;
        }
        if let Some(on) = incoming.start_maximized {
            self.start_maximized = on;
        }
        // Переключатель есть не у всех: у кого его нет, приходит null.
        if let Some(on) = incoming.beta {
            self.beta = Some(on);
        }
        if let Some(gpu) = incoming.gpu {
            self.gpu = gpu;
        }
        if let Some(on) = incoming.ui_cpu {
            self.ui_cpu = on;
        }
        if let Some(on) = incoming.discord {
            self.discord_chosen |= on != self.discord;
            self.discord = on;
        }
        if let Some(show) = incoming.discord_show {
            self.discord_show = show;
        }
        if let Some(text) = incoming.discord_text {
            self.discord_text = crate::discord::line(&text).unwrap_or_default();
        }
        if let Some(on) = incoming.discord_time {
            self.discord_time = on;
        }
        if let Some(on) = incoming.shield {
            self.shield = on;
        }
        if let Some(on) = incoming.shield_recorders {
            self.shield_recorders = on;
        }
        if let Some(names) = incoming.shield_allowed {
            self.shield_allowed = names;
        }
        if let Some(on) = incoming.shield_counters {
            self.shield_counters = on;
        }
        if let Some(on) = incoming.shield_telemetry {
            self.shield_telemetry = on;
        }
        if let Some(on) = incoming.shield_beacons {
            self.shield_beacons = on;
        }
        if let Some(on) = incoming.shield_gpc {
            self.shield_gpc = on;
        }
        if let Some(on) = incoming.shield_cookies {
            self.shield_cookies = on;
        }
        if let Some(on) = incoming.shield_traits {
            self.shield_traits = on;
        }
        if let Some(on) = incoming.shield_fonts {
            self.shield_fonts = on;
        }
        if let Some(on) = incoming.shield_stats {
            self.shield_stats = on;
        }
        if let Some(on) = incoming.shield_replay {
            self.shield_replay = on;
        }
        if let Some(kinds) = incoming.shield_ignore {
            self.shield_ignore = kinds;
        }
        if let Some(on) = incoming.shield_dot {
            self.shield_dot = on;
        }
        if let Some(audio) = incoming.shield_audio {
            self.shield_audio = Some(audio);
        }
        if let Some(gpu) = incoming.shield_gpu {
            self.shield_gpu = gpu;
        }
        if let Some(cores) = incoming.shield_cores {
            self.shield_cores = cores;
        }
        if let Some(memory) = incoming.shield_memory {
            self.shield_memory = memory;
        }
        if let Some(screen) = incoming.shield_screen {
            self.shield_screen = screen;
        }
        if let Some(on) = incoming.shield_voices {
            self.shield_voices = on;
        }
        if let Some(zone) = incoming.shield_timezone {
            self.shield_timezone = zone;
        }
        if let Some(canvas) = incoming.shield_canvas {
            self.shield_canvas = canvas;
        }
        if let Some(device) = incoming.shield_device {
            self.shield_device = device;
        }
        if let Some(language) = incoming.shield_language {
            self.shield_language = language;
        }
        if let Some(on) = incoming.shield_webrtc {
            self.shield_webrtc = on;
        }
        if let Some(on) = incoming.shield_ip {
            self.shield_ip = on;
        }
        if let Some(on) = incoming.shield_stay {
            self.shield_stay = on;
        }
        if let Some(on) = incoming.shield_deaf {
            self.shield_deaf = on;
        }
        if let Some(on) = incoming.shield_edge {
            self.shield_edge = on;
        }
        if let Some(window) = incoming.shield_window {
            self.shield_window = window;
        }
        if let Some(trail) = incoming.shield_trail {
            self.shield_trail = trail;
        }
        if let Some(on) = incoming.shield_origin {
            self.shield_origin = on;
        }
        if let Some(on) = incoming.shield_prompts {
            self.shield_prompts = on;
        }
        if let Some(on) = incoming.shield_forget {
            self.shield_forget = on;
        }
        if let Some(on) = incoming.shield_help {
            self.shield_help = on;
        }
        self.fix_shield();
        if let Some(agent) = incoming.user_agent {
            self.user_agent = agent;
        }
        if let Some(custom) = incoming.user_agent_custom {
            self.user_agent_custom = custom.trim().to_string();
        }
        if let Some(referer) = incoming.referer {
            self.referer = referer;
        }
        if let Some(custom) = incoming.referer_custom {
            self.referer_custom = custom;
        }
        self.fix_identity();
    }

    /// Блокировка рекламы.
    pub fn adblock(&self) -> crate::adblock::Prefs {
        crate::adblock::Prefs {
            enabled: self.adblock,
            // Свежие списки — после приветствия: до него хватает встроенных, а
            // неподписанная программа, которая в первые секунды первого запуска
            // сама качает файлы, для поведенческих антивирусов похожа на троян.
            updates: self.adblock_updates && self.onboarded,
            cookies: self.adblock_cookies,
            recorders: if self.shield && self.shield_recorders {
                shield::recorder_set(&self.shield_allowed)
            } else {
                0
            },
            counters: self.shield && self.shield_counters,
            telemetry: self.shield && self.shield_telemetry,
            beacons: self.shield && self.shield_beacons,
            prompts: self.shield && self.shield_prompts,
            stats: self.shield && self.shield_stats,
            sites: self.adblock_sites.clone(),
        }
    }

    /// Не принимать cookie чужих сайтов. На Mac их всегда отклоняет сам WebKit.
    #[cfg_attr(target_os = "macos", allow(dead_code))]
    pub fn refuses_foreign_cookies(&self) -> bool {
        self.shield && self.shield_cookies
    }

    /// Подмена User-Agent и Referer для вкладок и защита от слежки. `proxied` — вкладки
    /// сейчас идут через прокси или WARP.
    pub fn identity(&self, proxied: bool) -> identity::Prefs {
        identity::Prefs {
            agent: self.user_agent,
            agent_custom: self.user_agent_custom.clone(),
            referer: self.referer,
            referer_custom: self.referer_custom.clone(),
            shield: shield::Prefs {
                enabled: self.shield,
                timezone: self.shield_timezone.clone(),
                canvas: self.shield_canvas,
                audio: self.shield_audio.unwrap_or(self.shield_canvas),
                device: self.shield_device,
                machine: self.shield_machine(),
                language: self.shield_language.clone(),
                no_webrtc: self.shield_webrtc,
                hide_ip: self.shield_ip && proxied,
                stay: self.shield_stay,
                deaf: self.shield_deaf,
                no_replay: self.shield_replay,
                no_voices: self.shield_voices,
                gpc: self.shield_gpc,
                traits: self.shield_traits,
                fonts: self.shield_fonts,
                edge: self.shield_edge,
                window: self.shield_window,
                trail: self.shield_trail,
                origin: self.shield_origin,
                prompts: self.shield_prompts,
                sites: self.shield_sites.clone(),
            },
            sponsor: if self.sponsor {
                self.sponsor_kinds.clone()
            } else {
                Vec::new()
            },
            youtube_ads: youtube::blocks(self.adblock, &self.adblock_sites),
        }
    }

    fn shield_machine(&self) -> shield::Machine {
        shield::Machine {
            gpu: self.shield_gpu,
            cores: self.shield_cores,
            memory: self.shield_memory,
            screen: self.shield_screen.clone(),
        }
        .clean()
    }

    /// Негодные пояс и язык — как есть, негодный свой компьютер — обычный.
    fn fix_shield(&mut self) {
        let machine = self.shield_machine();
        self.shield_gpu = machine.gpu;
        self.shield_cores = machine.cores;
        self.shield_memory = machine.memory;
        self.shield_screen = machine.screen;
        shield::clean_names(&mut self.shield_ignore, &mut self.shield_allowed);
        if !shield::valid_zone(&self.shield_timezone) {
            self.shield_timezone.clear();
        }
        if !shield::valid_language(&self.shield_language) {
            self.shield_language.clear();
        }
    }

    /// Своя строка — печатный ASCII до 512 знаков, свой Referer — адрес http(s);
    /// без годного своего значения — как есть.
    fn fix_identity(&mut self) {
        if !identity::valid_agent(&self.user_agent_custom) {
            self.user_agent_custom.clear();
        }
        if self.user_agent == Agent::Custom && self.user_agent_custom.is_empty() {
            self.user_agent = Agent::Default;
        }
        self.referer_custom = identity::clean_referer(&self.referer_custom).unwrap_or_default();
        if self.referer == Referer::Custom && self.referer_custom.is_empty() {
            self.referer = Referer::Default;
        }
    }

    /// Следить ли за бета-версиями. Первый запуск бета-версии
    /// включает их сам; выключенные вручную так и остаются выключенными.
    pub fn beta_channel(&mut self, beta_build: bool) -> bool {
        if self.beta.is_none() && beta_build {
            self.beta = Some(true);
        }
        self.beta == Some(true)
    }

    /// Куда уходит поиск из адресной строки.
    pub fn search(&self) -> Search<'_> {
        Search {
            engine: self.search_engine,
            custom: &self.search_custom,
        }
    }

    /// Поисковый запрос, если `url` — страница результатов любой системы или своего адреса.
    pub fn query(&self, url: &str) -> Option<String> {
        omnibox::search_query(url, &self.search_custom)
    }

    /// Свой адрес — только http(s) и с `%s`; без годного адреса — DuckDuckGo.
    fn fix_search(&mut self) {
        if !omnibox::valid_template(&self.search_custom) {
            self.search_custom.clear();
        }
        if self.search_engine == Engine::Custom && self.search_custom.is_empty() {
            self.search_engine = Engine::DuckDuckGo;
        }
    }

    /// Настройки прежних версий: статус, который не трогали, включается. Меняли, что в нём
    /// показывать, — значит, его включали, а потом выключили сами: таким и остаётся.
    fn fix_discord(&mut self) {
        if self.discord || self.discord_chosen {
            return;
        }
        let touched = self.discord_show != crate::discord::Show::App
            || !self.discord_text.is_empty()
            || !self.discord_time;
        self.discord = !touched;
        self.discord_chosen = touched;
    }

    fn sanitized(mut self) -> Self {
        self.fix_search();
        self.fix_discord();
        self.sleep_minutes = self.sleep_minutes.min(MAX_SLEEP_MINUTES);
        self.live_tabs = self.live_tabs.min(MAX_LIVE_TABS);
        self.no_sleep_sites = sleep::clean_sites(&self.no_sleep_sites);
        self.game_apps = game::clean_apps(&self.game_apps);
        self.game_ignore = game::clean_apps(&self.game_ignore);
        self.web_apps = web_apps::clean(&self.web_apps);
        self.proxy_bypass = clean_bypass(&self.proxy_bypass);
        self.adblock_sites = sleep::clean_sites(&self.adblock_sites);
        self.shield_sites = sleep::clean_sites(&self.shield_sites);
        sponsor::clean(&mut self.sponsor_kinds);
        self.shield_remember = sleep::clean_sites(&self.shield_remember);
        self.fix_shield();
        self.translate = self.translate.sanitized();
        // Папка загрузок — только полный путь; остальное — системная «Загрузки».
        if !std::path::Path::new(self.download_dir.trim()).is_absolute() {
            self.download_dir.clear();
        }
        self.fix_identity();
        // Прокси только для ИИ больше нет — его заменил WARP по кнопке. Сказать
        // об этом один раз; поле больше не записывается.
        self.moved_ai_proxy = !std::mem::take(&mut self.ai_proxy).trim().is_empty();
        if crate::net::address::parse(&self.proxy_custom).is_err() {
            self.proxy_custom.clear();
        }
        if crate::ipc::parse_hex(&self.colors.window).is_none()
            || crate::ipc::parse_hex(&self.colors.page).is_none()
        {
            self.colors = ThemeColors::default();
        }
        self
    }
}

/// Домены для прямого маршрута: нижний регистр, без схемы/пути/порта,
/// без `*.`; `yandex.ru` покрывает поддомены. Битые и IP-адреса отбрасываем.
pub fn clean_bypass(list: &[String]) -> Vec<String> {
    let mut out = Vec::new();
    for raw in list {
        let mut text = raw.trim();
        if text.is_empty() {
            continue;
        }
        if let Some(rest) = text.strip_prefix("*.") {
            text = rest;
        }
        let with_scheme = if text.contains("://") {
            text.to_owned()
        } else {
            format!("https://{text}")
        };
        let Ok(url) = url::Url::parse(&with_scheme) else {
            continue;
        };
        let Some(host) = url.host_str() else {
            continue;
        };
        let host = host.trim_end_matches('.').to_ascii_lowercase();
        if host.is_empty()
            || host.len() > 253
            || host.parse::<std::net::IpAddr>().is_ok()
            || (!host.contains('.') && host != "localhost")
        {
            continue;
        }
        if !out.contains(&host) {
            out.push(host);
            if out.len() >= MAX_BYPASS {
                break;
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[allow(clippy::unwrap_used)]
    fn discord_is_on_until_switched_off() {
        let on = |json: &str| {
            let settings: Settings = serde_json::from_str(json).unwrap();
            let settings = settings.sanitized();
            // Записали и прочитали снова: решение то же.
            let again = serde_json::to_string(&settings).unwrap();
            let again: Settings = serde_json::from_str(&again).unwrap();
            assert_eq!(again.sanitized().discord, settings.discord, "{json}");
            settings.discord
        };
        assert!(on("{}"));
        // Прежние версии писали своё умолчание.
        assert!(on(
            r#"{"discord":false,"discord_show":"app","discord_text":"","discord_time":true}"#
        ));
        // Выключил сам человек.
        assert!(!on(r#"{"discord":false,"discord_chosen":true}"#));
        assert!(!on(r#"{"discord":false,"discord_show":"site"}"#));
        assert!(!on(r#"{"discord":false,"discord_time":false}"#));
    }

    fn incoming(engine: &str, custom: &str) -> serde_json::Result<SettingsIn> {
        serde_json::from_value(serde_json::json!({
            "appearance": {},
            "double_search": true,
            "proxy": "",
            "sleep_minutes": 5,
            "live_tabs": 3,
            "search_engine": engine,
            "search_custom": custom,
        }))
    }

    #[test]
    fn applies_search_engine() -> serde_json::Result<()> {
        let mut s = Settings::default();
        s.apply(incoming("yandex", "")?);
        assert_eq!(s.search_engine, Engine::Yandex);

        s.apply(incoming("custom", " https://example.com/?q=%s ")?);
        assert_eq!(s.search_engine, Engine::Custom);
        assert_eq!(s.search().custom, "https://example.com/?q=%s");
        assert_eq!(
            s.query("https://example.com/?q=rust").as_deref(),
            Some("rust")
        );

        // Свой адрес без %s или не http(s) — откат на DuckDuckGo.
        for bad in ["https://example.com/", "javascript:alert(%s)", ""] {
            s.apply(incoming("custom", bad)?);
            assert_eq!(s.search_engine, Engine::DuckDuckGo, "{bad}");
            assert!(s.search_custom.is_empty());
        }
        Ok(())
    }

    #[test]
    fn applies_ui_cpu() -> serde_json::Result<()> {
        let mut s = Settings::default();
        assert!(!s.ui_cpu);
        let mut on = incoming("duckduckgo", "")?;
        on.ui_cpu = Some(true);
        s.apply(on);
        assert!(s.ui_cpu);
        // Интерфейс без этого поля его не трогает.
        s.apply(incoming("duckduckgo", "")?);
        assert!(s.ui_cpu);
        Ok(())
    }

    #[test]
    fn applies_identity() -> serde_json::Result<()> {
        let with = |extra: serde_json::Value| -> serde_json::Result<SettingsIn> {
            let mut v = serde_json::json!({
                "appearance": {}, "double_search": true, "proxy": "",
                "sleep_minutes": 5, "live_tabs": 3,
            });
            if let (Some(v), Some(extra)) = (v.as_object_mut(), extra.as_object()) {
                v.extend(extra.clone());
            }
            serde_json::from_value(v)
        };
        let mut s = Settings::default();
        s.apply(with(serde_json::json!({
            "user_agent": "custom", "user_agent_custom": "  Mozilla/5.0 Test  ",
            "referer": "custom", "referer_custom": "google.com",
        }))?);
        assert_eq!(s.user_agent, Agent::Custom);
        assert_eq!(s.user_agent_custom, "Mozilla/5.0 Test");
        assert_eq!(s.referer, Referer::Custom);
        assert_eq!(s.referer_custom, "https://google.com/");

        // Старый интерфейс без этих полей — ничего не меняется.
        s.apply(with(serde_json::json!({}))?);
        assert_eq!((s.user_agent, s.referer), (Agent::Custom, Referer::Custom));

        // Негодные свои значения — «как есть», неизвестный выбор не трогает прежний.
        s.apply(with(serde_json::json!({
            "user_agent": "custom", "user_agent_custom": "Bad\r\nX: 1",
            "referer": "custom", "referer_custom": "javascript:alert(1)",
        }))?);
        assert_eq!(
            (s.user_agent, s.referer),
            (Agent::Default, Referer::Default)
        );
        assert!(s.user_agent_custom.is_empty() && s.referer_custom.is_empty());
        s.apply(with(
            serde_json::json!({"user_agent": "iphone", "referer": "site"}),
        )?);
        s.apply(with(
            serde_json::json!({"user_agent": "netscape", "referer": 1}),
        )?);
        assert_eq!((s.user_agent, s.referer), (Agent::Iphone, Referer::Site));

        // Файл настроек с мусором читается целиком.
        let file = r#"{"user_agent":"netscape","referer":"custom","referer_custom":"","sleep_minutes":30}"#;
        let s = serde_json::from_str::<Settings>(file)?.sanitized();
        assert_eq!(
            (s.user_agent, s.referer),
            (Agent::Default, Referer::Default)
        );
        assert_eq!(s.sleep_minutes, 30);
        Ok(())
    }

    #[test]
    fn sanitises_sleep_settings() -> serde_json::Result<()> {
        let with = |extra: serde_json::Value| -> serde_json::Result<SettingsIn> {
            let mut v = serde_json::json!({
                "appearance": {}, "double_search": true, "proxy": "",
                "sleep_minutes": 5, "live_tabs": 3,
            });
            if let (Some(v), Some(extra)) = (v.as_object_mut(), extra.as_object()) {
                v.extend(extra.clone());
            }
            serde_json::from_value(v)
        };
        let mut s = Settings::default();
        assert!(s.no_sleep_sites.is_empty());
        s.apply(with(serde_json::json!({
            "live_tabs": 25, "sleep_minutes": 100_000,
            "no_sleep_sites": [" https://www.YouTube.com/watch ", "junk", "youtube.com", "m.vk.com"],
        }))?);
        assert_eq!(s.live_tabs, 25);
        assert_eq!(s.sleep_minutes, MAX_SLEEP_MINUTES);
        assert_eq!(s.no_sleep_sites, ["youtube.com", "m.vk.com"]);
        // Больше 30 — 30; 0 — без ограничения.
        s.apply(with(serde_json::json!({"live_tabs": 500}))?);
        assert_eq!(s.live_tabs, MAX_LIVE_TABS);
        s.apply(with(serde_json::json!({"live_tabs": 0}))?);
        assert_eq!(s.live_tabs, 0);
        // Без поля список не трогают, пустой — очищает.
        assert_eq!(s.no_sleep_sites, ["youtube.com", "m.vk.com"]);
        s.apply(with(serde_json::json!({"no_sleep_sites": []}))?);
        assert!(s.no_sleep_sites.is_empty());

        // Файл: мусор в списке выброшен, лимит живых вкладок урезан, остальное цело.
        let file = r#"{"live_tabs":99,"sleep_minutes":30,"no_sleep_sites":["WWW.GitHub.com",7,"ftp://x.org","github.com"]}"#;
        let s = serde_json::from_str::<Settings>(file)?.sanitized();
        assert_eq!(s.live_tabs, MAX_LIVE_TABS);
        assert_eq!(s.sleep_minutes, 30);
        assert_eq!(s.no_sleep_sites, ["github.com"]);
        let s =
            serde_json::from_str::<Settings>(r#"{"no_sleep_sites":{"a":1},"sleep_minutes":30}"#)?
                .sanitized();
        assert!(s.no_sleep_sites.is_empty());
        assert_eq!(s.sleep_minutes, 30);
        // Старый файл без списка.
        let old = serde_json::from_str::<Settings>(r#"{"live_tabs":0}"#)?.sanitized();
        assert!(old.no_sleep_sites.is_empty());
        assert_eq!(old.live_tabs, 0);
        Ok(())
    }

    #[test]
    fn new_ai_chat_by_default() -> serde_json::Result<()> {
        assert!(Settings::default().ai_new_chat);
        // Файл настроек прежних версий: без поля — включено.
        let old = serde_json::from_str::<Settings>(r#"{"double_search":false}"#)?.sanitized();
        assert!(old.ai_new_chat);
        let off = serde_json::from_str::<Settings>(r#"{"ai_new_chat":false}"#)?.sanitized();
        assert!(!off.ai_new_chat);
        assert_eq!(serde_json::to_value(&off)?["ai_new_chat"], false);

        let with = |on: Option<bool>| -> serde_json::Result<SettingsIn> {
            let mut v = incoming("duckduckgo", "")?;
            v.ai_new_chat = on;
            Ok(v)
        };
        let mut s = Settings::default();
        s.apply(with(Some(false))?);
        assert!(!s.ai_new_chat);
        // Интерфейс без переключателя поле не шлёт — не трогаем.
        s.apply(with(None)?);
        assert!(!s.ai_new_chat);
        s.apply(with(Some(true))?);
        assert!(s.ai_new_chat);
        Ok(())
    }

    #[test]
    fn google_header_hidden_by_default() -> serde_json::Result<()> {
        assert!(!Settings::default().ai_google_header);
        // Файл настроек прежних версий: без поля — спрятана.
        let old = serde_json::from_str::<Settings>(r#"{"ai_new_chat":false}"#)?.sanitized();
        assert!(!old.ai_google_header);
        let on = serde_json::from_str::<Settings>(r#"{"ai_google_header":true}"#)?.sanitized();
        assert!(on.ai_google_header);
        assert_eq!(serde_json::to_value(&on)?["ai_google_header"], true);

        let with = |on: Option<bool>| -> serde_json::Result<SettingsIn> {
            let mut v = incoming("duckduckgo", "")?;
            v.ai_google_header = on;
            Ok(v)
        };
        let mut s = Settings::default();
        s.apply(with(Some(true))?);
        assert!(s.ai_google_header);
        // Интерфейс без переключателя поле не шлёт — не трогаем.
        s.apply(with(None)?);
        assert!(s.ai_google_header);
        s.apply(with(Some(false))?);
        assert!(!s.ai_google_header);
        Ok(())
    }

    #[test]
    fn newtab_frequent_on_by_default() -> serde_json::Result<()> {
        assert!(Settings::default().newtab_frequent);
        // Файл настроек прежних версий: без поля — частые сайты на месте.
        let old = serde_json::from_str::<Settings>(r#"{"ai_new_chat":false}"#)?.sanitized();
        assert!(old.newtab_frequent);
        let off = serde_json::from_str::<Settings>(r#"{"newtab_frequent":false}"#)?.sanitized();
        assert!(!off.newtab_frequent);
        assert_eq!(serde_json::to_value(&off)?["newtab_frequent"], false);

        let with = |on: Option<bool>| -> serde_json::Result<SettingsIn> {
            let mut v = incoming("duckduckgo", "")?;
            v.newtab_frequent = on;
            Ok(v)
        };
        let mut s = Settings::default();
        s.apply(with(Some(false))?);
        assert!(!s.newtab_frequent);
        // Интерфейс без переключателя поле не шлёт — не трогаем.
        s.apply(with(None)?);
        assert!(!s.newtab_frequent);
        s.apply(with(Some(true))?);
        assert!(s.newtab_frequent);
        Ok(())
    }

    #[test]
    fn unknown_engine_keeps_other_settings() -> serde_json::Result<()> {
        let file =
            r#"{"search_engine":"altavista","search_custom":"ftp://x/%s","sleep_minutes":30}"#;
        let s = serde_json::from_str::<Settings>(file)?.sanitized();
        assert_eq!(s.search_engine, Engine::DuckDuckGo);
        assert!(s.search_custom.is_empty());
        assert_eq!(s.sleep_minutes, 30);
        // Старый файл без поисковой системы.
        let old = serde_json::from_str::<Settings>(r#"{"double_search":false}"#)?;
        assert_eq!(old.search_engine, Engine::DuckDuckGo);
        Ok(())
    }

    #[test]
    fn ai_proxy_gives_way_to_warp() -> serde_json::Result<()> {
        let file = r#"{"ai_proxy":"socks5://127.0.0.1:1080","proxy":"http://a:1","proxy_on":true}"#;
        let s = serde_json::from_str::<Settings>(file)?.sanitized();
        // Сказать один раз, что прокси для ИИ заменила кнопка WARP.
        assert!(s.moved_ai_proxy);
        // «Включён» относится к WARP и остаётся как было.
        assert!(s.proxy_on);
        // Ни прежнее поле, ни адрес из беты больше не записываются.
        let saved = serde_json::to_value(&s)?;
        assert!(saved.get("ai_proxy").is_none());
        assert!(saved.get("proxy").is_none());
        assert!(saved.get("moved_ai_proxy").is_none());
        let plain = serde_json::from_str::<Settings>(r#"{"ai_proxy":""}"#)?.sanitized();
        assert!(!plain.moved_ai_proxy && !plain.proxy_on);
        Ok(())
    }

    #[test]
    fn bypass_cleans_and_normalizes() {
        let list = vec![
            " Yandex.RU ".into(),
            "https://vk.com/path".into(),
            "*.gosuslugi.ru".into(),
            "127.0.0.1".into(),
            "bad host".into(),
        ];
        assert_eq!(
            clean_bypass(&list),
            vec!["yandex.ru", "vk.com", "gosuslugi.ru"]
        );
    }

    #[test]
    fn proxy_choice() -> serde_json::Result<()> {
        use crate::net::Mode;
        // Непонятный режим — WARP, а не потеря всех настроек; негодный адрес — забыт.
        let file = r#"{"proxy_mode":"tor","proxy_custom":"ftp://x:1","sleep_minutes":30}"#;
        let s = serde_json::from_str::<Settings>(file)?.sanitized();
        assert_eq!(s.proxy_mode, Mode::Warp);
        assert!(s.proxy_custom.is_empty());
        assert_eq!(s.sleep_minutes, 30);
        assert!(!s.warp_ipv6);

        let with = |extra: serde_json::Value| -> serde_json::Result<SettingsIn> {
            let mut v = serde_json::json!({
                "appearance": {}, "double_search": true, "sleep_minutes": 5, "live_tabs": 3,
            });
            if let (Some(v), Some(extra)) = (v.as_object_mut(), extra.as_object()) {
                v.extend(extra.clone());
            }
            serde_json::from_value(v)
        };
        let mut s = Settings::default();
        s.apply(with(serde_json::json!({
            "proxy_mode": "custom", "proxy_custom": " socks5://127.0.0.1:18080 "
        }))?);
        assert_eq!(s.proxy_mode, Mode::Custom);
        assert_eq!(s.proxy_custom, "socks5://127.0.0.1:18080");
        // Вписали адрес — его затем и вписали: включён.
        assert!(s.proxy_on);
        // Старый интерфейс без полей прокси их не трогает.
        s.proxy_on = false;
        s.apply(with(serde_json::json!({}))?);
        assert_eq!(s.proxy_mode, Mode::Custom);
        assert!(!s.proxy_on);
        s.proxy_on = true;
        s.apply(with(
            serde_json::json!({ "proxy_mode": "warp", "warp_ipv6": true }),
        )?);
        assert_eq!(s.proxy_mode, Mode::Warp);
        assert!(s.warp_ipv6);
        assert!(!s.proxy_on);
        assert_eq!(
            s.proxy_choice().custom,
            "socks5://127.0.0.1:18080",
            "адрес своего прокси хранится и при WARP"
        );
        Ok(())
    }

    #[test]
    fn old_shield_levels() -> serde_json::Result<()> {
        let read = |json: &str| Ok(serde_json::from_str::<Stored>(json)?.settings());
        let max = read(
            r#"{"shield_timezone":"UTC","shield_traits":true,"shield_fonts":true,"shield_beacons":true,
            "shield_webrtc":true,"shield_stay":true,"shield_replay":true,"shield_voices":true}"#,
        )?;
        assert_eq!(max.shield_trail, shield::Trail::Week);
        assert_eq!(max.shield_window, shield::Window::Hide);
        let watch = r#"{"shield_traits":false,"shield_fonts":false,"shield_beacons":false,
            "shield_webrtc":false,"shield_stay":false,"shield_replay":false,"shield_voices":false"#;
        let old = read(&format!("{watch}}}"))?;
        assert_eq!(old.shield_window, shield::Window::Real);
        assert_eq!(old.shield_trail, shield::Trail::Keep);
        assert!(!old.shield_origin && !old.shield_edge);
        // Новый файл — выбор человека, его не меняем.
        let new = read(&format!(r#"{watch},"shield_trail":"week"}}"#))?;
        assert_eq!(new.shield_trail, shield::Trail::Week);
        assert_eq!(new.shield_window, shield::Window::Hide);
        // Обычные настройки остаются обычными.
        assert_eq!(read("{}")?.shield_trail, shield::Trail::Trackers);
        Ok(())
    }
}
