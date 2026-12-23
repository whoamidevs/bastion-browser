//! Linux: обходы WebKitGTK для видеокарт NVIDIA.
//!
//! На NVIDIA под Wayland (Hyprland, GNOME, KDE) WebKitGTK мигает чёрным, когда окно
//! двигают или меняют его размер, а иногда окно молча закрывается (ошибка протокола
//! Wayland 71): драйвер с явной синхронизацией кадров (explicit sync) не ладит с выводом
//! WebKit через DMA-BUF. Переменные окружения, которые это обходят, читают драйвер и
//! процессы WebKit при старте, поэтому ставим их первым делом, до GTK и до потоков.
//!
//! Ступени — от лёгкой к тяжёлой (так же их советует документация Tauri, у которого
//! тот же движок): без явной синхронизации (скорость не страдает) → без DMA-BUF
//! (мигание уходит почти везде, но видео и прокрутка тяжелее) → без аппаратного
//! композитинга страниц (крайний случай). Выбирают в настройках: «Система» →
//! «Отрисовка страниц». Переменную, заданную человеком самим, не трогаем.
//!
//! WebKitGTK 2.46 и новее без DMA-BUF не рисует страницы видеокартой вовсе: другого
//! способа передать кадр в окно у него нет (`AcceleratedBackingStore::checkRequirements`),
//! так что обе тяжёлые ступени там — одно и то же. Видео тогда идёт не через GL, а
//! запасным выводом (`webkitvideosink`): каждый кадр — в обычной памяти. Аппаратные
//! декодеры NVIDIA (nvcodec) и VA-API (на NVIDIA — через nvidia-vaapi-driver) в песочнице
//! WebKit без GL — частая причина вылетов на видео, а выигрыша от них здесь почти нет:
//! кадр всё равно копируется в память. И в «Авто» они на NVIDIA подводят: видео
//! дёргается (тестер на Hyprland, 24 и 26 ноября), а nvidia-vaapi-driver известен
//! рывками и в Firefox, где его по умолчанию не включают. Поэтому на NVIDIA видео
//! всегда декодирует процессор, кроме «Ничего не менять»: ранг этих декодеров в
//! GStreamer — NONE (`GST_PLUGIN_FEATURE_RANK`), и WebKit их не выбирает. Сайт видит,
//! какие кодеки остались, и берёт их.
//!
//! Видеокарты нет вовсе (виртуальная машина, удалённый рабочий стол): OpenGL тогда
//! считает процессор (llvmpipe), и всё, что лежало бы в видеопамяти, — плитки страниц,
//! копии картинок — копится в обычной. Поэтому «Авто» там сразу работает без DMA-BUF
//! ([`software`]): WebKit рисует страницу сам, одним слоем. Замер 23.12.2026, 10 вкладок
//! через минуту: 535 МБ вместо 1811, а прокрутка — 74 кадра в секунду вместо 34. Цена:
//! без композитора нет размытия под элементом (`backdrop-filter`) и настоящей
//! перспективы в 3D-превращениях CSS. Кому они нужны, выбирает «Ничего не менять».
//!
//! Тяжёлый режим, с которым Bastion [`CRASH_LIMIT`] раз подряд закрылся аварийно,
//! сам возвращается в «Авто» (см. [`guard`]).

use std::sync::atomic::{AtomicBool, Ordering};

use serde::{Deserialize, Serialize};

/// Режим отрисовки страниц на Linux. В настройках — строкой.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Gpu {
    /// Ещё и без DMA-BUF.
    NoDmabuf,
    /// Ещё и без аппаратного композитинга страниц.
    NoCompositing,
    /// Ничего не менять.
    Off,
    /// На NVIDIA под Wayland — без явной синхронизации, остальное как есть.
    /// Неизвестное значение из файла настроек — тоже «авто» (serde требует его последним).
    #[default]
    #[serde(other)]
    Auto,
}

impl Gpu {
    /// Без DMA-BUF или без ускорения: страницы рисует процессор.
    #[cfg_attr(not(target_os = "linux"), allow(dead_code))]
    pub fn heavy(self) -> bool {
        matches!(self, Self::NoDmabuf | Self::NoCompositing)
    }
}

/// Столько аварийных закрытий подряд в тяжёлом режиме — и следующий запуск идёт в «Авто».
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub const CRASH_LIMIT: u32 = 3;

#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
const EXPLICIT_SYNC: &str = "__NV_DISABLE_EXPLICIT_SYNC";
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
const DMABUF: &str = "WEBKIT_DISABLE_DMABUF_RENDERER";
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
const COMPOSITING: &str = "WEBKIT_DISABLE_COMPOSITING_MODE";
/// Ранги элементов GStreamer: `имя:ранг` через запятую (GStreamer 1.18+). Имени,
/// которого нет в системе, GStreamer просто не находит.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
const RANKS: &str = "GST_PLUGIN_FEATURE_RANK";
/// Аппаратные декодеры видео: NVDEC из nvcodec и VA-API из va (gst-plugins-bad 1.26).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
const NO_HW_DECODERS: &str = "nvh264dec:NONE,nvh265dec:NONE,nvvp8dec:NONE,nvvp9dec:NONE,\
nvav1dec:NONE,vah264dec:NONE,vah265dec:NONE,vavp8dec:NONE,vavp9dec:NONE,vaav1dec:NONE,\
vavp8alphadecodebin:NONE,vavp9alphadecodebin:NONE";

/// Чем рисовать на этом компьютере: от этого зависит [`plan`].
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
#[derive(Debug, Clone, Copy, Default)]
struct Machine {
    nvidia: bool,
    wayland: bool,
    /// OpenGL считает процессор (см. [`software`]).
    software: bool,
}

/// OpenGL считает процессор: так велела Mesa переменная `LIBGL_ALWAYS_SOFTWARE`
/// (`forced`) или рисовать нечем — нет ни одного узла отрисовки. `other` — видеокарта,
/// которой узел не нужен: драйвер NVIDIA без nvidia-drm, WSL (`/dev/dxg`).
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn software(forced: Option<&str>, render_node: bool, other: bool) -> bool {
    let forced = forced.is_some_and(|v| {
        ["1", "true", "yes", "y", "on"]
            .iter()
            .any(|on| v.eq_ignore_ascii_case(on))
    });
    forced || !(render_node || other)
}

/// Есть ли узел отрисовки видеокарты: `/dev/dri/renderD128` и дальше.
#[cfg(target_os = "linux")]
fn has_render_node() -> bool {
    std::fs::read_dir("/dev/dri").is_ok_and(|dir| {
        dir.flatten()
            .any(|entry| entry.file_name().to_string_lossy().starts_with("renderD"))
    })
}

/// Какие переменные поставить и в какие значения. Явную синхронизацию отключаем только
/// там, где она есть: NVIDIA под Wayland. Ступени тяжелее человек выбрал сам — для любой
/// карты, а без видеокарты «Авто» и само обходится без DMA-BUF. Декодирование видео процессором — на NVIDIA в любом режиме, кроме «Off».
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn plan(mode: Gpu, machine: Machine) -> Vec<(&'static str, &'static str)> {
    let Machine {
        nvidia,
        wayland,
        software,
    } = machine;
    let mut vars = Vec::new();
    if mode == Gpu::Off {
        return vars;
    }
    if nvidia && wayland {
        vars.push((EXPLICIT_SYNC, "1"));
    }
    if on_cpu(mode, software) {
        vars.push((DMABUF, "1"));
    }
    if mode == Gpu::NoCompositing {
        vars.push((COMPOSITING, "1"));
    }
    if nvidia {
        vars.push((RANKS, NO_HW_DECODERS));
    }
    vars
}

/// Режим для этого запуска: тяжёлый режим, с которым Bastion `crashes` раз подряд
/// закрылся аварийно, уступает «Авто». Без видеокарты (`software`) «Авто» — тот же
/// режим без DMA-BUF, поэтому уступает он «Ничего не менять».
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub fn guard(mode: Gpu, crashes: u32, software: bool) -> Gpu {
    if crashes < CRASH_LIMIT || !on_cpu(mode, software) {
        mode
    } else if software {
        Gpu::Off
    } else {
        Gpu::Auto
    }
}

/// Страницы рисует процессор: так выбрал человек или видеокарты нет.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn on_cpu(mode: Gpu, software: bool) -> bool {
    mode.heavy() || (software && mode != Gpu::Off)
}

/// Переменные, которые человек задал сам и которые влияют на отрисовку: для журнала.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
fn own_vars(vars: impl Iterator<Item = (String, String)>, ours: &[&str]) -> Vec<String> {
    const PREFIXES: [&str; 11] = [
        "WEBKIT_", "GST_", "__NV_", "__GL_", "__GLX_", "__EGL_", "GDK_", "GSK_", "LIBGL_", "MESA_",
        "GBM_",
    ];
    let mut own: Vec<String> = vars
        .filter(|(name, _)| PREFIXES.iter().any(|p| name.starts_with(p)))
        .filter(|(name, _)| !ours.contains(&name.as_str()))
        .map(|(name, value)| format!("{name}={value}"))
        .collect();
    own.sort();
    own
}

/// Этот запуск сбросил тяжёлый режим: интерфейс скажет об этом один раз.
static RESET: AtomicBool = AtomicBool::new(false);

/// Текст всплывающей подсказки, если этот запуск сбросил тяжёлый режим (один раз).
pub fn reset_notice() -> Option<&'static str> {
    RESET.swap(false, Ordering::Relaxed).then_some(
        "Bastion несколько раз подряд закрылся аварийно и сам сменил режим отрисовки \
         страниц. Выбрать другой можно в настройках: «Система» → «Отрисовка страниц»",
    )
}

/// Чем закончился выбор режима при запуске.
#[cfg(target_os = "linux")]
pub struct Start {
    /// С каким режимом идёт этот запуск.
    pub mode: Gpu,
    /// Страницы рисует процессор: по выбору человека или потому, что видеокарты нет.
    /// Вылеты такого запуска идут в счёт [`CRASH_LIMIT`].
    pub heavy: bool,
    /// Что выбрано в настройках: тяжёлый режим после вылетов подряд уступает «Авто».
    chosen: Gpu,
    /// Строка для журнала: его ещё нет, запишем, когда откроется.
    line: String,
}

/// Ставит переменные для режима из настроек (или «Авто», если с ним Bastion `crashes`
/// раз подряд упал). Вызывается из `main` до GTK и до первых потоков: окружение в этот
/// момент никто не читает.
#[cfg(target_os = "linux")]
pub fn apply(chosen: Gpu, crashes: u32) -> Start {
    use std::path::Path;
    let nvidia = Path::new("/proc/driver/nvidia/version").exists()
        || Path::new("/sys/module/nvidia").exists();
    let wayland = std::env::var_os("WAYLAND_DISPLAY").is_some_and(|v| !v.is_empty())
        || std::env::var("XDG_SESSION_TYPE").is_ok_and(|v| v == "wayland");
    let software = software(
        std::env::var("LIBGL_ALWAYS_SOFTWARE").ok().as_deref(),
        has_render_node(),
        nvidia || Path::new("/dev/dxg").exists(),
    );
    let mode = guard(chosen, crashes, software);
    let machine = Machine {
        nvidia,
        wayland,
        software,
    };
    let mut set = Vec::new();
    for (var, value) in plan(mode, machine) {
        if std::env::var_os(var).is_none() {
            // SAFETY: начало `main`, других потоков ещё нет — окружение никто не читает.
            unsafe { std::env::set_var(var, value) };
            set.push(var);
        }
    }
    // `vars_os`: `vars()` паникует на значении не в UTF-8.
    let env = std::env::vars_os().map(|(name, value)| {
        let name = name.to_string_lossy().into_owned();
        (name, value.to_string_lossy().into_owned())
    });
    let own = own_vars(env, &set);
    // По отчёту видно, с какими обходами работала копия.
    let mut line = format!(
        "отрисовка: {mode:?}, nvidia={nvidia}, wayland={wayland}, software={software}, заданы: {set:?}"
    );
    if !own.is_empty() {
        line.push_str(&format!(", свои: {own:?}"));
    }
    Start {
        mode,
        heavy: on_cpu(mode, software),
        chosen,
        line,
    }
}

#[cfg(target_os = "linux")]
impl Start {
    /// Журнал открыт: записать строку о режиме, а если режим сброшен — запомнить
    /// новый в настройках и сказать человеку, когда интерфейс будет готов.
    pub fn announce(&self, paths: &crate::storage::Paths) {
        eprintln!("{}", self.line);
        if self.mode == self.chosen {
            return;
        }
        eprintln!(
            "отрисовка: Bastion {CRASH_LIMIT} раза подряд закрылся аварийно в режиме {:?} — \
             режим сброшен в {:?}",
            self.chosen, self.mode
        );
        let mut settings = crate::settings::Settings::load(paths);
        settings.gpu = self.mode;
        if let Err(err) = settings.save(paths) {
            eprintln!("отрисовка: режим не записан в настройки: {err:#}");
        }
        RESET.store(true, Ordering::Relaxed);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn names(vars: Vec<(&'static str, &'static str)>) -> Vec<&'static str> {
        vars.into_iter().map(|(name, _)| name).collect()
    }

    fn machine(nvidia: bool, wayland: bool) -> Machine {
        Machine {
            nvidia,
            wayland,
            software: false,
        }
    }

    #[test]
    fn without_a_gpu_auto_skips_dmabuf() {
        let none = Machine {
            software: true,
            ..Machine::default()
        };
        assert_eq!(plan(Gpu::Auto, none), [(DMABUF, "1")]);
        assert_eq!(plan(Gpu::NoDmabuf, none), [(DMABUF, "1")]);
        assert_eq!(names(plan(Gpu::NoCompositing, none)), [DMABUF, COMPOSITING]);
        assert!(plan(Gpu::Off, none).is_empty());
    }

    #[test]
    fn software_is_no_render_node_or_forced() {
        assert!(software(None, false, false));
        assert!(!software(None, true, false));
        // NVIDIA без nvidia-drm и WSL: узла нет, а видеокарта есть.
        assert!(!software(None, false, true));
        for on in ["1", "true", "YES"] {
            assert!(software(Some(on), true, true), "{on}");
        }
        for off in ["0", "false", ""] {
            assert!(!software(Some(off), true, false), "{off:?}");
        }
    }

    #[test]
    fn steps_from_light_to_heavy() {
        assert_eq!(
            names(plan(Gpu::Auto, machine(true, true))),
            [EXPLICIT_SYNC, RANKS]
        );
        assert_eq!(names(plan(Gpu::Auto, machine(true, false))), [RANKS]);
        assert!(plan(Gpu::Auto, machine(false, true)).is_empty());
        assert_eq!(
            names(plan(Gpu::NoDmabuf, machine(true, true))),
            [EXPLICIT_SYNC, DMABUF, RANKS]
        );
        assert_eq!(names(plan(Gpu::NoDmabuf, machine(false, false))), [DMABUF]);
        assert_eq!(
            names(plan(Gpu::NoCompositing, machine(true, true))),
            [EXPLICIT_SYNC, DMABUF, COMPOSITING, RANKS]
        );
        assert_eq!(
            names(plan(Gpu::NoCompositing, machine(false, true))),
            [DMABUF, COMPOSITING]
        );
        assert!(plan(Gpu::Off, machine(true, true)).is_empty());
    }

    #[test]
    fn nvidia_decodes_video_on_the_cpu() {
        let ranks = plan(Gpu::NoDmabuf, machine(true, false))
            .into_iter()
            .find(|(name, _)| *name == RANKS)
            .map(|(_, value)| value)
            .unwrap_or_default();
        // GStreamer разбирает `имя:ранг` через запятую, без пробелов вокруг.
        let pairs: Vec<&str> = ranks.split(',').collect();
        assert!(pairs.contains(&"nvh264dec:NONE") && pairs.contains(&"vaav1dec:NONE"));
        assert!(pairs.iter().all(|p| {
            p.split_once(':').is_some_and(|(name, rank)| {
                !name.is_empty() && !name.contains(' ') && rank == "NONE"
            })
        }));
        // Остальные значения — просто «1».
        assert!(
            plan(Gpu::NoCompositing, machine(true, true))
                .iter()
                .all(|(name, value)| *name == RANKS || *value == "1")
        );
        // Без NVIDIA и в «Off» декодеры не трогаем.
        assert!(
            plan(Gpu::Auto, machine(false, true))
                .iter()
                .all(|(name, _)| *name != RANKS)
        );
        assert!(plan(Gpu::Off, machine(true, true)).is_empty());
    }

    #[test]
    fn crash_loop_falls_back_to_auto() {
        assert_eq!(guard(Gpu::NoDmabuf, 0, false), Gpu::NoDmabuf);
        assert_eq!(guard(Gpu::NoDmabuf, CRASH_LIMIT - 1, false), Gpu::NoDmabuf);
        assert_eq!(guard(Gpu::NoDmabuf, CRASH_LIMIT, false), Gpu::Auto);
        assert_eq!(guard(Gpu::NoCompositing, CRASH_LIMIT + 5, false), Gpu::Auto);
        // Лёгкие режимы вылетами не сбрасываются.
        assert_eq!(guard(Gpu::Off, CRASH_LIMIT, false), Gpu::Off);
        assert_eq!(guard(Gpu::Auto, CRASH_LIMIT, false), Gpu::Auto);
        // Без видеокарты «Авто» — тоже режим без DMA-BUF: отступать некуда, кроме «Off».
        assert_eq!(guard(Gpu::Auto, CRASH_LIMIT - 1, true), Gpu::Auto);
        assert_eq!(guard(Gpu::Auto, CRASH_LIMIT, true), Gpu::Off);
        assert_eq!(guard(Gpu::NoDmabuf, CRASH_LIMIT, true), Gpu::Off);
        assert_eq!(guard(Gpu::Off, CRASH_LIMIT, true), Gpu::Off);
    }

    #[test]
    fn own_vars_are_the_graphics_ones_we_did_not_set() {
        let env = [
            ("WEBKIT_DISABLE_DMABUF_RENDERER", "1"),
            ("GST_PLUGIN_FEATURE_RANK", "nvh264dec:MAX"),
            ("__NV_DISABLE_EXPLICIT_SYNC", "1"),
            ("HOME", "/home/someone"),
            ("PATH", "/usr/bin"),
            ("GDK_BACKEND", "x11"),
        ]
        .map(|(n, v)| (n.to_string(), v.to_string()));
        assert_eq!(
            own_vars(env.into_iter(), &[EXPLICIT_SYNC]),
            [
                "GDK_BACKEND=x11",
                "GST_PLUGIN_FEATURE_RANK=nvh264dec:MAX",
                "WEBKIT_DISABLE_DMABUF_RENDERER=1"
            ]
        );
    }

    #[test]
    fn reset_notice_is_shown_once() {
        RESET.store(true, Ordering::Relaxed);
        assert!(reset_notice().is_some_and(|t| t.contains("«Отрисовка страниц»")));
        assert!(reset_notice().is_none());
    }

    #[test]
    fn unknown_mode_is_auto() {
        let mode: Gpu = serde_json::from_str("\"no_dmabuf\"").unwrap_or_default();
        assert_eq!(mode, Gpu::NoDmabuf);
        let mode: Gpu = serde_json::from_str("\"turbo\"").unwrap_or(Gpu::Off);
        assert_eq!(mode, Gpu::Auto);
        assert_eq!(
            serde_json::to_string(&Gpu::NoCompositing).unwrap_or_default(),
            "\"no_compositing\""
        );
    }
}
