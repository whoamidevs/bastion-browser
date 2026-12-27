//! Свой фон: картинка («Внешний вид → Фон окна → Картинка») и видео для живых обоев.
//!
//! Файл выбирают в настройках или на новой вкладке. Картинку интерфейс сам уменьшает до
//! размера экрана и пересжимает в JPEG — место съёмки, камера и прочие метаданные снимка при
//! этом теряются. Видео ложится как есть: пересжимать его в браузере слишком долго. И то и
//! другое приходит кусками в base64 (`wallpaper_chunk`), а затем `wallpaper_commit`. Файлы
//! лежат в профиле (`wallpaper.jpg`, `wallpaper.video`) и отдаются только webview интерфейса
//! по его протоколу; в сеть они не уходят.

use std::{
    fs,
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
    sync::OnceLock,
};

/// Что за файл: картинка или видео.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Image,
    Video,
}

/// Больше не принимаем: интерфейс присылает картинку не крупнее 4K.
const MAX_IMAGE: u64 = 16 * 1024 * 1024;
/// Тот же предел знает интерфейс (`ui/live.js`, MAX_VIDEO).
const MAX_VIDEO: u64 = 200 * 1024 * 1024;
/// Сколько байт приходит одним сообщением (в base64 — на треть больше).
pub const MAX_CHUNK: usize = 96 * 1024;
/// Видео движок просит с нужного места, а «до конца» отдаём столько за раз: иначе каждый
/// запрос поднимал бы в память весь файл.
const MAX_RANGE: u64 = 1024 * 1024;

static ROOT: OnceLock<PathBuf> = OnceLock::new();

/// Папка профиля — при запуске.
pub fn start(root: &Path) {
    let _ = ROOT.set(root.to_path_buf());
}

impl Kind {
    pub fn new(video: bool) -> Self {
        if video { Kind::Video } else { Kind::Image }
    }

    /// Готовый файл в профиле и адрес, по которому его берёт интерфейс.
    fn file(self) -> &'static str {
        match self {
            Kind::Image => "wallpaper.jpg",
            Kind::Video => "wallpaper.video",
        }
    }

    /// Файл, который ещё приходит кусками.
    fn part(self) -> &'static str {
        match self {
            Kind::Image => "wallpaper.part",
            Kind::Video => "wallpaper.video.part",
        }
    }

    pub fn max_bytes(self) -> u64 {
        match self {
            Kind::Image => MAX_IMAGE,
            Kind::Video => MAX_VIDEO,
        }
    }

    /// Тип по первым байтам; `None` — не то, что ждём.
    fn mime(self, head: &[u8]) -> Option<&'static str> {
        match self {
            Kind::Image => head
                .starts_with(&[0xFF, 0xD8, 0xFF])
                .then_some("image/jpeg"),
            Kind::Video if head.get(4..8) == Some(b"ftyp") => Some("video/mp4"),
            Kind::Video => head
                .starts_with(&[0x1A, 0x45, 0xDF, 0xA3])
                .then_some("video/webm"),
        }
    }

    /// Почему файл не принят — текст для человека.
    fn broken(self) -> &'static str {
        match self {
            Kind::Image => "Картинка не сохранилась",
            Kind::Video => "Видео не сохранилось",
        }
    }

    fn too_big(self) -> &'static str {
        match self {
            Kind::Image => "Картинка слишком большая",
            Kind::Video => "Видео больше 200 МБ",
        }
    }
}

/// Кусок нового файла: `offset` — сколько байт уже пришло. Ответ — сколько
/// байт теперь на диске.
pub fn write_chunk(kind: Kind, offset: u64, data: &str) -> Result<u64, &'static str> {
    let root = ROOT.get().ok_or(kind.broken())?;
    let path = root.join(kind.part());
    let result = append(kind, &path, offset, data);
    if result.is_err() {
        let _ = fs::remove_file(&path);
    }
    result
}

fn append(kind: Kind, path: &Path, offset: u64, data: &str) -> Result<u64, &'static str> {
    let bytes = crate::reports::base64(data).ok_or(kind.broken())?;
    if offset == 0 {
        if kind.mime(&bytes).is_none() {
            return Err(kind.broken());
        }
    } else if fs::metadata(path).map(|m| m.len()).ok() != Some(offset) {
        return Err(kind.broken());
    }
    let size = offset + bytes.len() as u64;
    if size > kind.max_bytes() {
        return Err(kind.too_big());
    }
    let file = if offset == 0 {
        fs::File::create(path)
    } else {
        fs::OpenOptions::new().append(true).open(path)
    };
    file.and_then(|mut f| f.write_all(&bytes))
        .map_err(|_| kind.broken())?;
    Ok(size)
}

/// Все куски пришли: файл заменяет прежний. `size` — сколько байт должно быть у видео:
/// у него, в отличие от JPEG, конца по байтам не узнать.
pub fn commit(kind: Kind, size: u64) -> Result<(), &'static str> {
    let root = ROOT.get().ok_or(kind.broken())?;
    let part = root.join(kind.part());
    let whole = match kind {
        Kind::Image => fs::read(&part)
            .ok()
            .is_some_and(|b| kind.mime(&b).is_some() && b.ends_with(&[0xFF, 0xD9])),
        Kind::Video => fs::metadata(&part).is_ok_and(|m| m.len() == size),
    };
    if !whole {
        let _ = fs::remove_file(&part);
        return Err(kind.broken());
    }
    fs::rename(&part, root.join(kind.file())).map_err(|_| {
        let _ = fs::remove_file(&part);
        kind.broken()
    })
}

/// Фон убрали: файл из профиля удаляется.
pub fn clear(kind: Kind) {
    if let Some(root) = ROOT.get() {
        let _ = fs::remove_file(root.join(kind.part()));
        let _ = fs::remove_file(root.join(kind.file()));
    }
}

/// Файл для интерфейса, целиком или кусок.
pub struct Served {
    pub mime: &'static str,
    pub bytes: Vec<u8>,
    /// Значение `Content-Range`, если это кусок.
    pub range: Option<String>,
}

/// `wallpaper.jpg` и `wallpaper.video` (с `?v=…` в адресе — чтобы новый файл не брался из
/// кэша). `range` — заголовок `Range`: так движок перематывает видео к началу круга.
pub fn serve(path: &str, range: Option<&str>) -> Option<Served> {
    let name = path.strip_prefix('/')?;
    let kind = [Kind::Image, Kind::Video]
        .into_iter()
        .find(|k| k.file() == name)?;
    let mut file = fs::File::open(ROOT.get()?.join(kind.file())).ok()?;
    let total = file.metadata().ok()?.len();
    let mut head = Vec::new();
    (&file).take(16).read_to_end(&mut head).ok()?;
    let mime = kind.mime(&head)?;
    let (from, to) = range
        .and_then(|r| parse_range(r, total))
        .unwrap_or((0, total));
    file.seek(SeekFrom::Start(from)).ok()?;
    let mut bytes = Vec::new();
    file.take(to - from).read_to_end(&mut bytes).ok()?;
    Some(Served {
        mime,
        range: range
            .and_then(|r| parse_range(r, total))
            .map(|(a, b)| format!("bytes {a}-{}/{total}", b - 1)),
        bytes,
    })
}

/// `bytes=100-`, `bytes=100-199`, `bytes=-50` → от и до (не включая), не больше [`MAX_RANGE`].
fn parse_range(range: &str, total: u64) -> Option<(u64, u64)> {
    let (from, to) = range.trim().strip_prefix("bytes=")?.split_once('-')?;
    let (from, to) = if from.is_empty() {
        (total.saturating_sub(to.parse().ok()?), total)
    } else {
        let to = if to.is_empty() {
            total
        } else {
            to.parse::<u64>().ok()?.saturating_add(1).min(total)
        };
        (from.parse().ok()?, to)
    };
    (from < to).then(|| (from, to.min(from + MAX_RANGE)))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn b64(bytes: &[u8]) -> String {
        const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::new();
        for c in bytes.chunks(3) {
            let n = (u32::from(c[0]) << 16)
                | (u32::from(*c.get(1).unwrap_or(&0)) << 8)
                | u32::from(*c.get(2).unwrap_or(&0));
            for k in 0..=c.len() {
                out.push(T[(n >> (18 - 6 * k) & 63) as usize] as char);
            }
        }
        out
    }

    #[test]
    fn chunks_commit_serve_clear() {
        let dir = std::env::temp_dir().join(format!("bastion-wallpaper-{}", std::process::id()));
        fs::create_dir_all(&dir).ok();
        start(&dir);
        let root = ROOT.get().cloned().unwrap_or_default();
        // Не JPEG — не принимается.
        assert!(write_chunk(Kind::Image, 0, &b64(b"\x89PNG\r\n")).is_err());
        let head = [0xFF, 0xD8, 0xFF, 0xE0, 1, 2];
        let tail = [3, 4, 0xFF, 0xD9];
        assert_eq!(write_chunk(Kind::Image, 0, &b64(&head)), Ok(6));
        // Кусок не с того места — картинка сбрасывается.
        assert!(write_chunk(Kind::Image, 3, &b64(&tail)).is_err());
        assert_eq!(write_chunk(Kind::Image, 0, &b64(&head)), Ok(6));
        assert_eq!(write_chunk(Kind::Image, 6, &b64(&tail)), Ok(10));
        assert_eq!(commit(Kind::Image, 0), Ok(()));
        let served = serve("/wallpaper.jpg", None).map(|s| (s.mime, s.bytes.len()));
        assert_eq!(served, Some(("image/jpeg", 10)));
        assert!(serve("/wallpaper.part", None).is_none());
        assert!(serve("/../wallpaper.jpg", None).is_none());
        // Оборванная картинка (без конца JPEG) не заменяет готовую.
        assert_eq!(write_chunk(Kind::Image, 0, &b64(&head)), Ok(6));
        assert!(commit(Kind::Image, 0).is_err());
        assert!(serve("/wallpaper.jpg", None).is_some());
        clear(Kind::Image);
        assert!(serve("/wallpaper.jpg", None).is_none());

        // Видео: свой файл, рядом с картинкой; отдаётся и кусками.
        let video = b"\0\0\0\x18ftypmp42and then some frames";
        assert!(write_chunk(Kind::Video, 0, &b64(&head)).is_err());
        assert!(write_chunk(Kind::Image, 0, &b64(video)).is_err());
        let size = video.len() as u64;
        assert_eq!(write_chunk(Kind::Video, 0, &b64(video)), Ok(size));
        // Пришло не всё — готовым не становится.
        assert!(commit(Kind::Video, size + 1).is_err());
        assert_eq!(write_chunk(Kind::Video, 0, &b64(video)), Ok(size));
        assert_eq!(commit(Kind::Video, size), Ok(()));
        let whole = serve("/wallpaper.video", None);
        assert!(
            whole.is_some_and(|s| s.mime == "video/mp4" && s.bytes == video && s.range.is_none())
        );
        let piece = serve("/wallpaper.video", Some("bytes=4-7"));
        assert!(piece.is_some_and(
            |s| s.bytes == b"ftyp" && s.range == Some(format!("bytes 4-7/{size}"))
        ));
        assert!(serve("/wallpaper.jpg", None).is_none());
        clear(Kind::Video);
        assert!(serve("/wallpaper.video", None).is_none());
        let _ = fs::remove_dir_all(root);
    }

    #[test]
    fn ranges() {
        assert_eq!(parse_range("bytes=0-", 10), Some((0, 10)));
        assert_eq!(parse_range("bytes=3-5", 10), Some((3, 6)));
        assert_eq!(parse_range("bytes=3-500", 10), Some((3, 10)));
        assert_eq!(parse_range("bytes=-4", 10), Some((6, 10)));
        assert_eq!(
            parse_range("bytes=5-", 9 * MAX_RANGE),
            Some((5, 5 + MAX_RANGE))
        );
        assert_eq!(parse_range("bytes=10-", 10), None);
        assert_eq!(parse_range("bytes=7-3", 10), None);
        assert_eq!(parse_range("items=0-1", 10), None);
    }
}
