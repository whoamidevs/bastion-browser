//! Обновление на Mac: образ диска из выпуска → новая Bastion.app на месте старой.
//!
//! Всё готовится в скрытой папке рядом с программой (`/Applications/.Bastion-update`):
//! она на том же диске, поэтому подмена — два переименования, а не копирование, и при
//! ошибке всё возвращается как было. Скачанное `curl` не несёт метки «из интернета»,
//! поэтому разрешать новую версию в «Конфиденциальность и безопасность» не нужно.
//!
//! Прежняя версия лежит там же под именем `old`, пока новая не проработает
//! [`super::KEEP_OLD`]. Имя без `.app`: иначе macOS могла бы открывать ссылки в ней.

use std::{
    fs,
    os::unix::fs::DirBuilderExt,
    path::{Path, PathBuf},
    process::{Command, Stdio},
    thread,
    time::{Duration, Instant, SystemTime},
};

use anyhow::{Context, Result, anyhow, bail};
use tao::event_loop::EventLoopProxy;

use super::{Downloaded, SUMS, UPDATED_FLAG, Version, base_url, curl, curl_error};
use crate::events::UserEvent;

const STAGE: &str = ".Bastion-update";
const BUNDLE_ID: &str = "io.github.whoamidevs.bastion";
/// Номер процесса прежней версии: новая ждёт, пока он закроется.
const OLD_PID: &str = "--old-pid=";

/// Bastion.app, из которой запущена эта копия. `None` — сборка из исходников.
pub fn bundle() -> Option<PathBuf> {
    bundle_of(&std::env::current_exe().ok()?)
}

fn bundle_of(exe: &Path) -> Option<PathBuf> {
    let contents = exe.parent()?.parent()?;
    let app = contents.parent()?;
    (contents.ends_with("Contents") && app.extension().is_some_and(|e| e == "app"))
        .then(|| app.to_path_buf())
}

fn stage_of(app: &Path) -> Option<PathBuf> {
    Some(app.parent()?.join(STAGE))
}

/// Системная программа по полному пути: чужая из PATH не подставится.
fn run(program: &str, args: &[&std::ffi::OsStr]) -> Result<String> {
    let out = Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .output()
        .with_context(|| format!("не удалось запустить {program}"))?;
    if !out.status.success() {
        let text = String::from_utf8_lossy(&out.stderr);
        bail!("{program}: {}", text.trim());
    }
    Ok(String::from_utf8_lossy(&out.stdout).trim().to_string())
}

macro_rules! run {
    ($program:expr, $($arg:expr),+ $(,)?) => { run($program, &[$(AsRef::<std::ffi::OsStr>::as_ref($arg)),+]) };
}

/// Убирает папку обновления; образ, оставшийся подключённым после сбоя, отключает.
fn clear(stage: &Path) {
    let image = stage.join("image");
    if image.exists() && fs::remove_dir(&image).is_err() {
        let _ = run!("/usr/bin/hdiutil", "detach", &image, "-force");
    }
    let _ = fs::remove_dir_all(stage);
}

pub fn download(version: Version, events: &EventLoopProxy<UserEvent>) -> Result<Downloaded> {
    let app = bundle().ok_or_else(|| anyhow!("Bastion запущен не из Bastion.app"))?;
    let stage = stage_of(&app).ok_or_else(|| anyhow!("не найдена папка Bastion"))?;
    clear(&stage);
    // Сразу видно, можно ли писать рядом с программой. Нельзя — она открыта прямо с образа
    // (или macOS запустила её из временной копии) либо у человека нет прав на папку.
    fs::DirBuilder::new()
        .mode(0o700)
        .create(&stage)
        .map_err(|_| {
            anyhow!(
                "нет доступа к папке с Bastion. Перетащите Bastion в «Программы» и запустите оттуда"
            )
        })?;
    let result = prepare(version, &stage, events);
    if result.is_err() {
        clear(&stage);
    }
    result
}

fn prepare(
    version: Version,
    stage: &Path,
    events: &EventLoopProxy<UserEvent>,
) -> Result<Downloaded> {
    let asset = format!("Bastion-{version}-macOS.dmg");
    let base = format!("{}/releases/download/{}", base_url(), version.tag());
    let out = curl()
        .args(["--fail", "--location", "--max-time", "60"])
        .args(["--max-filesize", "1048576"])
        .arg(format!("{base}/{SUMS}"))
        .output()
        .context("не удалось запустить curl")?;
    if !out.status.success() {
        return Err(curl_error(&out).context("контрольные суммы"));
    }
    let sha256 = super::checksum_for(&String::from_utf8_lossy(&out.stdout), &asset)
        .ok_or_else(|| anyhow!("в {SUMS} нет строки для {asset}"))?;

    let dmg = stage.join("Bastion.dmg");
    super::download_curl(&format!("{base}/{asset}"), &dmg, events)?;
    let mut file = fs::File::open(&dmg).context("скачанный файл пропал")?;
    if super::digest(&mut file)?.0 != sha256 {
        bail!("контрольная сумма не совпала, файл повреждён при скачивании");
    }
    drop(file);

    let image = stage.join("image");
    fs::create_dir(&image)?;
    run!(
        "/usr/bin/hdiutil",
        "attach",
        &dmg,
        "-mountpoint",
        &image,
        "-readonly",
        "-nobrowse",
        "-noautoopen",
        "-noverify",
        "-quiet",
    )
    .context("не открылся образ диска")?;
    let new = stage.join("Bastion.app");
    let copied = run!("/usr/bin/ditto", &image.join("Bastion.app"), &new);
    if run!("/usr/bin/hdiutil", "detach", &image, "-quiet").is_err() {
        let _ = run!("/usr/bin/hdiutil", "detach", &image, "-force", "-quiet");
    }
    copied.context("не удалось скопировать новую версию")?;
    let _ = fs::remove_file(&dmg);

    // Программа цела, и это именно Bastion обещанной версии.
    run!("/usr/bin/codesign", "--verify", "--deep", "--strict", &new)
        .context("новая версия повреждена")?;
    let plist = new.join("Contents/Info.plist");
    let value = |key: &str| run!("/usr/bin/plutil", "-extract", key, "raw", "-o", "-", &plist);
    if value("CFBundleIdentifier")? != BUNDLE_ID
        || Version::parse(&value("CFBundleShortVersionString")?) != Some(version)
    {
        bail!("в образе не Bastion {version}");
    }
    Ok(Downloaded {
        part: new,
        sha256,
        setup: false,
    })
}

/// Ставит новую Bastion.app на место текущей и запускает её. При ошибке всё как было.
pub fn install_and_launch(new: &Path) -> Result<()> {
    let app = bundle().ok_or_else(|| anyhow!("Bastion запущен не из Bastion.app"))?;
    let old = new.with_file_name("old");
    swap(&app, new, &old)?;
    // Finder и Dock перечитывают значок и версию, когда меняется время папки.
    let _ = fs::File::open(&app).and_then(|f| f.set_modified(SystemTime::now()));
    if let Err(err) = launch(&app) {
        let _ = fs::rename(&app, new);
        let _ = fs::rename(&old, &app);
        return Err(err).context("не удалось запустить новую версию");
    }
    Ok(())
}

fn swap(app: &Path, new: &Path, old: &Path) -> Result<()> {
    fs::rename(app, old).context("не удалось освободить место для новой версии")?;
    if let Err(err) = fs::rename(new, app) {
        let _ = fs::rename(old, app);
        return Err(err).context("не удалось поставить новую версию");
    }
    Ok(())
}

/// Через `open`, как двойным щелчком: он сообщит, если macOS запускать отказалась
/// (например, новой версии нужна система новее), и новая версия не зависит от этой.
fn launch(app: &Path) -> Result<()> {
    let mut cmd = Command::new("/usr/bin/open");
    cmd.arg("-n").arg("-a").arg(app).stdin(Stdio::null());
    // Своё окружение `open` не передаёт, а профиль может быть задан в нём.
    for (key, value) in std::env::vars_os() {
        if key.to_string_lossy().starts_with("BASTION_") {
            let mut pair = key;
            pair.push("=");
            pair.push(value);
            cmd.arg("--env").arg(pair);
        }
    }
    let out = cmd
        .args(["--args", UPDATED_FLAG])
        .arg(format!("{OLD_PID}{}", std::process::id()))
        .output()?;
    if !out.status.success() {
        bail!("{}", String::from_utf8_lossy(&out.stderr).trim());
    }
    Ok(())
}

/// Ждём, пока закроется прежняя версия: иначе она приняла бы адреса этой, и та бы вышла.
pub fn finish() {
    let Some(pid) = std::env::args_os().find_map(|a| old_pid(a.to_str()?)) else {
        return;
    };
    let deadline = Instant::now() + Duration::from_secs(20);
    // SAFETY: сигнал 0 ничего не посылает, только проверяет, есть ли процесс.
    while unsafe { libc::kill(pid, 0) } == 0 && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(100));
    }
}

fn old_pid(arg: &str) -> Option<libc::pid_t> {
    arg.strip_prefix(OLD_PID)?.parse().ok().filter(|&p| p > 1)
}

pub fn cleanup() {
    let Some(stage) = bundle().and_then(|app| stage_of(&app)) else {
        return;
    };
    if !stage.exists() {
        return;
    }
    thread::spawn(move || {
        if stage.join("old").exists() {
            thread::sleep(super::KEEP_OLD);
        }
        clear(&stage);
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bundle_is_found_only_inside_an_app() {
        assert_eq!(
            bundle_of(Path::new(
                "/Applications/Bastion.app/Contents/MacOS/bastion"
            )),
            Some(PathBuf::from("/Applications/Bastion.app"))
        );
        assert_eq!(bundle_of(Path::new("/src/target/debug/bastion")), None);
        assert_eq!(bundle_of(Path::new("/bastion")), None);
    }

    #[test]
    fn old_pid_is_a_real_process() {
        assert_eq!(old_pid("--old-pid=812"), Some(812));
        // 0 и отрицательные для kill — группы процессов.
        for bad in ["--old-pid=0", "--old-pid=-1", "--old-pid=x", "--updated"] {
            assert_eq!(old_pid(bad), None);
        }
    }

    #[test]
    fn failed_swap_keeps_the_app() -> Result<()> {
        let dir = std::env::temp_dir().join(format!("bastion-swap-{}", std::process::id()));
        let (app, new, old) = (dir.join("B.app"), dir.join("new"), dir.join("old"));
        fs::create_dir_all(&app)?;
        fs::write(app.join("v"), "1")?;
        assert!(swap(&app, &new, &old).is_err());
        assert_eq!(fs::read_to_string(app.join("v"))?, "1");
        fs::create_dir(&new)?;
        fs::write(new.join("v"), "2")?;
        swap(&app, &new, &old)?;
        assert_eq!(fs::read_to_string(app.join("v"))?, "2");
        assert_eq!(fs::read_to_string(old.join("v"))?, "1");
        fs::remove_dir_all(&dir)?;
        Ok(())
    }
}
