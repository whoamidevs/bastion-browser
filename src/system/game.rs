//! Идёт ли сейчас игра.
//!
//! Игрой считаем программу на переднем плане, если её exe вписал человек, если она лежит
//! в папке магазина игр или если её запомнила игрой сама Windows (панель Xbox Game Bar).
//! Незнакомая программа — тоже игра, когда занимает весь экран и держится так дольше
//! одного тика: плееры, браузеры и показ слайдов в этом не участвуют.
//!
//! О чужом процессе узнаём только путь к exe (`PROCESS_QUERY_LIMITED_INFORMATION`):
//! память игры не читаем и ничего в неё не вставляем, античиту придраться не к чему.
//!
//! Передний план и процессы смотрим только на Windows; на других системах
//! [`front`] всегда пуст, и режим не включается.

/// Сколько программ можно вписать в каждый из списков.
pub const MAX_APPS: usize = 100;

/// Программа на переднем плане.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Front {
    pub pid: u32,
    /// Имя exe строчными буквами; пусто — система не сказала.
    pub exe: String,
    /// Точно игра: списки человека, папка магазина, Windows. Иначе — просто весь экран.
    pub sure: bool,
}

/// Что изменилось после проверки.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Change {
    None,
    Started,
    Ended,
}

/// Слежение за игрой от проверки к проверке.
#[derive(Debug, Default)]
pub struct Watch {
    /// Незнакомая программа на весь экран: ждём, что она там и в следующий раз.
    maybe: Option<u32>,
    game: Option<Front>,
    /// Незнакомая ушла с экрана: один раз не считается (Alt+Tab).
    away: bool,
}

impl Watch {
    pub fn on(&self) -> bool {
        self.game.is_some()
    }

    /// Идёт точно игра, а не просто незнакомая программа на весь экран.
    pub fn sure(&self) -> bool {
        self.game.as_ref().is_some_and(|g| g.sure)
    }

    pub fn exe(&self) -> Option<&str> {
        self.game.as_ref().map(|g| g.exe.as_str())
    }

    /// `front` — игра на переднем плане (или похожая на неё), `alive` — жив ли процесс.
    /// Известная игра идёт, пока не закрыта, даже свёрнутая. Незнакомая — пока она на
    /// экране: чем она занята в фоне, мы не знаем.
    pub fn step(&mut self, front: Option<Front>, alive: impl Fn(u32) -> bool) -> Change {
        if let Some(game) = &mut self.game {
            if let Some(front) = front.as_ref().filter(|f| f.pid == game.pid) {
                game.sure = front.sure;
                self.away = false;
                return Change::None;
            }
            if alive(game.pid) && (game.sure || !std::mem::replace(&mut self.away, true)) {
                return Change::None;
            }
            self.stop();
            return Change::Ended;
        }
        let Some(front) = front else {
            self.maybe = None;
            return Change::None;
        };
        if !front.sure && self.maybe != Some(front.pid) {
            self.maybe = Some(front.pid);
            return Change::None;
        }
        self.stop();
        self.game = Some(front);
        Change::Started
    }

    /// Режим выключили или программу назвали не игрой.
    pub fn stop(&mut self) {
        *self = Self::default();
    }
}

/// Имя программы для списка: `C:\Games\CS2.exe` → `cs2.exe`, `cs2` → `cs2.exe`.
/// Как `gameExe` в ui/settings.js.
pub fn app(input: &str) -> Option<String> {
    let name = input.trim().trim_matches('"');
    let name = name.rsplit(['\\', '/']).next()?.trim().to_lowercase();
    let stem = name.strip_suffix(".exe").unwrap_or(&name).trim_end();
    let bad = |c: char| c.is_control() || "<>:\"|?*".contains(c);
    if stem.is_empty() || stem.chars().count() > 100 || stem.chars().any(bad) {
        return None;
    }
    Some(format!("{stem}.exe"))
}

/// Список из настроек или от интерфейса: имена к виду [`app`], без мусора и повторов.
pub fn clean_apps(list: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for name in list.iter().filter_map(|s| app(s)) {
        if out.len() == MAX_APPS {
            break;
        }
        if !out.contains(&name) {
            out.push(name);
        }
    }
    out
}

/// Не игры, хотя бывают на весь экран, лежат рядом с играми или попали в список Windows.
#[cfg_attr(not(windows), allow(dead_code))]
const NOT_GAMES: &[&str] = &[
    // Windows и сам Bastion.
    "bastion",
    "explorer",
    "lockapp",
    "logonui",
    "searchhost",
    "searchapp",
    "shellexperiencehost",
    "startmenuexperiencehost",
    "screenclippinghost",
    "snippingtool",
    "textinputhost",
    "applicationframehost",
    "taskmgr",
    "gamebar",
    "photos",
    // Браузеры.
    "chrome",
    "msedge",
    "msedgewebview2",
    "firefox",
    "zen",
    "opera",
    "browser",
    "brave",
    "vivaldi",
    "chromium",
    "axiom",
    // Видео и музыка.
    "vlc",
    "mpv",
    "mpc-hc",
    "mpc-hc64",
    "mpc-be",
    "mpc-be64",
    "potplayer",
    "potplayermini",
    "potplayermini64",
    "wmplayer",
    "microsoft.media.player",
    "video.ui",
    "kodi",
    "spotify",
    // Работа, звонки и чужие экраны.
    "powerpnt",
    "winword",
    "excel",
    "acrobat",
    "code",
    "cursor",
    "devenv",
    "idea64",
    "pycharm64",
    "webstorm64",
    "windowsterminal",
    "obs64",
    "zoom",
    "teams",
    "ms-teams",
    "discord",
    "telegram",
    "mstsc",
    "vmware",
    "vmplayer",
    "virtualboxvm",
    "anydesk",
    "parsecd",
    // Магазины игр и то, что ставят через них.
    "steam",
    "steamwebhelper",
    "epicgameslauncher",
    "riotclientservices",
    "riotclientux",
    "riot client",
    "galaxyclient",
    "battle.net",
    "wallpaper32",
    "wallpaper64",
    "ui32",
    "soundpad",
];

/// Папки магазинов, в которых лежат сами игры.
#[cfg_attr(not(windows), allow(dead_code))]
const GAME_DIRS: &[&str] = &[
    r"\steamapps\common\",
    r"\epic games\",
    r"\riot games\",
    r"\xboxgames\",
    r"\gog games\",
    r"\gog galaxy\games\",
    r"\ubisoft game launcher\games\",
    r"\ea games\",
];

/// Что за программа перед человеком: `Some(true)` — точно игра, `Some(false)` — игра, если
/// останется на весь экран, `None` — не игра. `known` — Windows помнит её игрой.
#[cfg_attr(not(windows), allow(dead_code))]
fn judge(
    path: &str,
    full: bool,
    apps: &[String],
    ignore: &[String],
    known: impl FnOnce() -> bool,
) -> Option<bool> {
    let path = path.to_lowercase();
    let exe = path.rsplit('\\').next().unwrap_or_default();
    if ignore.iter().any(|a| a == exe) {
        return None;
    }
    if apps.iter().any(|a| a == exe) {
        return Some(true);
    }
    // Заставка — тоже программа на весь экран.
    if NOT_GAMES.contains(&exe.strip_suffix(".exe").unwrap_or(exe)) || exe.ends_with(".scr") {
        return None;
    }
    if GAME_DIRS.iter().any(|dir| path.contains(dir)) || known() {
        return Some(true);
    }
    full.then_some(false)
}

#[cfg(windows)]
pub use win::{alive, front};

/// На других системах режима нет.
#[cfg(not(windows))]
pub fn front(_apps: &[String], _ignore: &[String]) -> Option<Front> {
    None
}

#[cfg(not(windows))]
pub fn alive(_pid: u32) -> bool {
    false
}

#[cfg(windows)]
mod win {
    use windows::{
        Win32::{
            Foundation::{CloseHandle, HANDLE, HWND, RECT, STILL_ACTIVE},
            Graphics::Gdi::{
                GetMonitorInfoW, MONITOR_DEFAULTTONEAREST, MONITORINFO, MonitorFromWindow,
            },
            System::Threading::{
                GetExitCodeProcess, OpenProcess, PROCESS_NAME_WIN32,
                PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW,
            },
            UI::WindowsAndMessaging::{
                GWL_STYLE, GetForegroundWindow, GetShellWindow, GetWindowLongPtrW, GetWindowRect,
                GetWindowThreadProcessId, IsIconic, WS_CAPTION,
            },
        },
        core::PWSTR,
    };

    use super::{Front, judge};

    /// Программа на переднем плане, если это игра или похоже на неё.
    pub fn front(apps: &[String], ignore: &[String]) -> Option<Front> {
        // SAFETY: только спрашиваем, какое окно впереди и чей это процесс.
        let (hwnd, pid) = unsafe {
            let hwnd = GetForegroundWindow();
            if hwnd.is_invalid() || hwnd == GetShellWindow() || IsIconic(hwnd).as_bool() {
                return None;
            }
            let mut pid = 0;
            GetWindowThreadProcessId(hwnd, Some(&raw mut pid));
            (hwnd, pid)
        };
        if pid == 0 || pid == std::process::id() {
            return None;
        }
        // Путь не сказали — остаётся судить по окну.
        let path = path(pid).unwrap_or_default();
        let sure = judge(&path, fills_monitor(hwnd), apps, ignore, || {
            known_to_windows(&path)
        })?;
        let exe = path.rsplit('\\').next().unwrap_or_default().to_lowercase();
        Some(Front { pid, exe, sure })
    }

    /// Процесс ещё работает.
    pub fn alive(pid: u32) -> bool {
        with_process(pid, |process| {
            let mut code = 0;
            // SAFETY: описатель открыт `with_process`, код пишется в локальную переменную.
            unsafe { GetExitCodeProcess(process, &raw mut code) }.ok()?;
            Some(code == STILL_ACTIVE.0 as u32)
        })
        .unwrap_or(false)
    }

    fn with_process<T>(pid: u32, ask: impl FnOnce(HANDLE) -> Option<T>) -> Option<T> {
        // SAFETY: право только на имя и код выхода; описатель закрываем здесь же.
        let process = unsafe { OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) }.ok()?;
        let answer = ask(process);
        // SAFETY: описатель наш и больше не нужен.
        let _ = unsafe { CloseHandle(process) };
        answer
    }

    fn path(pid: u32) -> Option<String> {
        with_process(pid, |process| {
            let mut buf = vec![0u16; 32_768];
            let mut len = buf.len() as u32;
            // SAFETY: длина буфера — в `len`, туда же система пишет длину пути.
            unsafe {
                QueryFullProcessImageNameW(
                    process,
                    PROCESS_NAME_WIN32,
                    PWSTR(buf.as_mut_ptr()),
                    &raw mut len,
                )
            }
            .ok()?;
            Some(String::from_utf16_lossy(buf.get(..len as usize)?))
        })
    }

    /// Окно без заголовка на весь монитор. У развёрнутого обычного окна заголовок в стиле
    /// есть, даже когда панель задач прячется и оно тоже закрывает весь экран.
    fn fills_monitor(hwnd: HWND) -> bool {
        let mut rect = RECT::default();
        let mut monitor = MONITORINFO {
            cbSize: size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        // SAFETY: структуры локальные, размер MONITORINFO записан в `cbSize`.
        unsafe {
            if GetWindowLongPtrW(hwnd, GWL_STYLE) as u32 & WS_CAPTION.0 == WS_CAPTION.0
                || GetWindowRect(hwnd, &raw mut rect).is_err()
                || !GetMonitorInfoW(
                    MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST),
                    &raw mut monitor,
                )
                .as_bool()
            {
                return false;
            }
        }
        let screen = monitor.rcMonitor;
        rect.left <= screen.left
            && rect.top <= screen.top
            && rect.right >= screen.right
            && rect.bottom >= screen.bottom
    }

    /// Windows сама запомнила exe игрой: список, по которому включается её игровой режим.
    fn known_to_windows(path: &str) -> bool {
        let Ok(games) = windows_registry::CURRENT_USER.open(r"System\GameConfigStore\Children")
        else {
            return false;
        };
        let Ok(names) = games.keys() else {
            return false;
        };
        names
            .filter_map(|name| games.open(name).ok()?.get_string("MatchedExeFullPath").ok())
            .any(|known| known.eq_ignore_ascii_case(path))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn game(pid: u32, sure: bool) -> Option<Front> {
        Some(Front {
            pid,
            exe: "g.exe".into(),
            sure,
        })
    }

    #[test]
    fn known_game_runs_until_it_is_closed() {
        let mut w = Watch::default();
        assert_eq!(w.step(game(7, true), |_| true), Change::Started);
        assert_eq!(w.exe(), Some("g.exe"));
        // Свернули и сидят в браузере: игра всё ещё идёт.
        for _ in 0..5 {
            assert_eq!(w.step(None, |_| true), Change::None);
        }
        assert!(w.on());
        assert_eq!(w.step(None, |_| false), Change::Ended);
        assert!(!w.on());
        assert_eq!(w.step(None, |_| false), Change::None);
    }

    #[test]
    fn unknown_fullscreen_app_must_stay() {
        let mut w = Watch::default();
        assert_eq!(w.step(game(7, false), |_| true), Change::None);
        // Мелькнула и пропала: счёт заново.
        assert_eq!(w.step(None, |_| true), Change::None);
        assert_eq!(w.step(game(7, false), |_| true), Change::None);
        // Другая программа — тоже заново.
        assert_eq!(w.step(game(8, false), |_| true), Change::None);
        assert_eq!(w.step(game(8, false), |_| true), Change::Started);
        // Весь экран — ещё не игра: вкладки из-за неё не усыпляем, пока её не впишут.
        assert!(!w.sure());
        assert_eq!(w.step(game(8, true), |_| true), Change::None);
        assert!(w.sure());
        assert_eq!(w.step(game(8, false), |_| true), Change::None);
        // Один Alt+Tab не конец, два тика не на экране — конец.
        assert_eq!(w.step(None, |_| true), Change::None);
        assert_eq!(w.step(game(8, false), |_| true), Change::None);
        assert_eq!(w.step(None, |_| true), Change::None);
        assert_eq!(w.step(None, |_| true), Change::Ended);
    }

    #[test]
    fn judges_by_lists_folder_and_screen() {
        let list = |s: &str| vec![s.to_string()];
        let no = || false;
        let steam = r"D:\SteamLibrary\steamapps\common\Counter-Strike\cs2.exe";
        assert_eq!(judge(steam, false, &[], &[], no), Some(true));
        assert_eq!(judge(steam, true, &[], &list("cs2.exe"), no), None);
        let own = r"C:\Stuff\Thing.exe";
        assert_eq!(judge(own, false, &[], &[], no), None);
        assert_eq!(judge(own, true, &[], &[], no), Some(false));
        assert_eq!(judge(own, false, &[], &[], || true), Some(true));
        assert_eq!(judge(own, false, &list("thing.exe"), &[], no), Some(true));
        // Плеер на весь экран — не игра, пока его не вписали.
        let vlc = r"C:\Program Files\VideoLAN\VLC\vlc.exe";
        assert_eq!(judge(vlc, true, &[], &[], || true), None);
        assert_eq!(judge(vlc, true, &list("vlc.exe"), &[], no), Some(true));
        let launcher =
            r"C:\Program Files\Epic Games\Launcher\Portal\Binaries\Win64\EpicGamesLauncher.exe";
        assert_eq!(judge(launcher, false, &[], &[], no), None);
        assert_eq!(judge(r"C:\Windows\Bubbles.scr", true, &[], &[], no), None);
        // Система не назвала путь — решает окно.
        assert_eq!(judge("", true, &[], &[], no), Some(false));
        assert_eq!(judge("", false, &[], &[], no), None);
    }

    #[test]
    fn app_names_are_normalised() {
        for (input, want) in [
            ("cs2", "cs2.exe"),
            (" CS2.EXE ", "cs2.exe"),
            (r#""C:\Games\My Game\Game.exe""#, "game.exe"),
            ("Ведьмак 3.exe", "ведьмак 3.exe"),
        ] {
            assert_eq!(app(input).as_deref(), Some(want), "{input}");
        }
        for input in ["", "  ", ".exe", "a|b", r"C:\Games\", "a?b.exe"] {
            assert_eq!(app(input), None, "{input}");
        }
        let list: Vec<String> = ["cs2", "CS2.exe", "", "dota2"].map(String::from).into();
        assert_eq!(clean_apps(&list), ["cs2.exe", "dota2.exe"]);
    }
}
