//! Расширения самого Bastion: каталог и пакеты лежат в репозитории на GitHub (`extensions/`),
//! собирает их extensions/pack.py.
//!
//! Сеть — только по действиям человека: каталог скачивается, когда он открывает раздел
//! «Расширения», пакет — когда нажимает «Установить» или «Обновить». Пакет сверяется с
//! контрольной суммой из каталога. Вопроса о доступе перед установкой нет: что расширению
//! разрешено, написано на его карточке, а доверие к нему то же, что к самому Bastion.

use std::{fs, path::Path};

use anyhow::{Context, Result, bail, ensure};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};

use super::store::{self, MAX_MANIFEST, Package};
use crate::update::Version;

/// Папка каталога в `extension-store` и приставка ключа, из которого движок считает ID.
pub(super) const STORE: &str = "bastion";
const REPO: &str = "https://raw.githubusercontent.com/whoamidevs/bastion-browser";
/// Ветка с каталогом. Пробная сборка берёт его из своего коммита (windows-installer.yml).
const REF: Option<&str> = option_env!("BASTION_EXTENSIONS_REF");
/// Каталог на день сборки: карточки видны и без связи с GitHub.
const BUILT_IN: &str = include_str!("../../../extensions/catalog.json");
const CACHE: &str = "bastion-catalog.json";
const MAX_CATALOG: u64 = 1024 * 1024;
const MAX_PACKAGE: u64 = 16 * 1024 * 1024;

#[derive(Debug, Deserialize)]
struct Catalog {
    format: u32,
    items: Vec<Item>,
}

/// Карточка расширения; `id` и `fits` считаем сами.
#[derive(Debug, Clone, Deserialize, Serialize)]
pub(crate) struct Item {
    slug: String,
    name: String,
    version: String,
    about: String,
    how: String,
    access: String,
    size: u64,
    #[serde(skip_serializing)]
    sha256: String,
    min_bastion: String,
    icon: String,
    #[serde(skip_deserializing)]
    id: String,
    /// Хватает ли версии Bastion.
    #[serde(skip_deserializing)]
    fits: bool,
}

fn base() -> String {
    // Отладка: каталог с локального сервера.
    #[cfg(debug_assertions)]
    if let Ok(url) = std::env::var("BASTION_EXTENSIONS_URL")
        && url.starts_with("http://127.0.0.1:")
    {
        return url.trim_end_matches('/').to_owned();
    }
    let branch = REF.filter(|r| !r.is_empty()).unwrap_or("main");
    format!("{REPO}/{branch}/extensions")
}

fn fetch(url: &str, limit: u64) -> Result<Vec<u8>> {
    let mut command = crate::update::curl();
    crate::net::route_curl(&mut command);
    let scheme = if url.starts_with("http://127.0.0.1:") {
        "=http"
    } else {
        "=https"
    };
    let result = command
        .args(["--fail", "--max-time", "60", "--proto", scheme])
        .arg("--max-filesize")
        .arg(limit.to_string())
        .arg(url)
        .output()
        .context("Не удалось запустить загрузку")?;
    if !result.status.success() {
        bail!(if result.status.code() == Some(22) {
            "На GitHub нет этого файла. Обновите список расширений."
        } else {
            "Нет связи с GitHub. Проверьте подключение или включите WARP."
        });
    }
    ensure!(
        result.stdout.len() as u64 <= limit,
        "Файл расширения слишком большой"
    );
    Ok(result.stdout)
}

/// Разобрать каталог. Карточка с ошибкой не мешает остальным.
fn parse(bytes: &[u8]) -> Result<Vec<Item>> {
    let catalog: Catalog =
        serde_json::from_slice(bytes).context("Список расширений на GitHub повреждён")?;
    ensure!(
        catalog.format == 1,
        "Список расширений рассчитан на новый Bastion: обновите браузер"
    );
    let now = Version::current();
    Ok(catalog
        .items
        .into_iter()
        .filter(valid)
        .map(|mut item| {
            item.id = store::key_and_id(STORE, &item.slug).1;
            item.fits = Version::parse(&item.min_bastion).is_some_and(|min| min <= now);
            item
        })
        .collect())
}

fn valid(item: &Item) -> bool {
    // Имя и версия попадают в адрес и в путь на диске.
    let slug = (1..=40).contains(&item.slug.len())
        && item
            .slug
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-');
    let version = item.version.len() <= 20
        && item.version.split('.').count() == 3
        && item
            .version
            .split('.')
            .all(|part| !part.is_empty() && part.bytes().all(|b| b.is_ascii_digit()));
    slug && version
        && item.sha256.len() == 64
        && item.sha256.bytes().all(|b| b.is_ascii_hexdigit())
        && item.icon.starts_with("data:image/svg+xml;base64,")
}

/// Каталог с GitHub; нет связи — последний скачанный или вшитый и причина.
pub(super) fn catalog(root: &Path) -> (Vec<Item>, Option<String>) {
    let cache = root.join("extension-store").join(CACHE);
    let fresh = fetch(&format!("{}/catalog.json", base()), MAX_CATALOG)
        .and_then(|bytes| Ok((parse(&bytes)?, bytes)));
    match fresh {
        Ok((items, bytes)) => {
            // Не записался — в следующий раз без связи покажем вшитый.
            if let Some(folder) = cache.parent() {
                let _ = crate::storage::private_dir(folder);
            }
            let _ = fs::write(&cache, bytes);
            (items, None)
        }
        Err(error) => (offline(&cache), Some(format!("{error:#}"))),
    }
}

fn offline(cache: &Path) -> Vec<Item> {
    store::read_bounded(cache, MAX_CATALOG)
        .and_then(|bytes| parse(&bytes))
        .or_else(|_| parse(BUILT_IN.as_bytes()))
        .unwrap_or_default()
}

pub(super) fn prepare(root: &Path, item: &Item) -> Result<Package> {
    ensure!(
        item.fits,
        "Расширению нужен Bastion {} или новее",
        item.min_bastion
    );
    let (key, id) = store::key_and_id(STORE, &item.slug);
    let url = format!("{}/packages/{}-{}.zip", base(), item.slug, item.version);
    let bytes = fetch(&url, MAX_PACKAGE)?;
    let parent = root.join("extension-store").join(STORE).join(&id);
    crate::storage::private_dir(&parent).context("Не удалось открыть хранилище расширений")?;
    let stage = tempfile::Builder::new()
        .prefix("download-")
        .tempdir_in(&parent)?;
    unpack(&bytes, item, key, &stage.path().join("extension"))?;
    let folder = parent.join(item.sha256.to_ascii_lowercase());
    let info = store::Info::named(&item.name);
    Ok(Package::new(
        stage,
        folder,
        id,
        info,
        "WebView2 не загрузил расширение",
    ))
}

fn unpack(bytes: &[u8], item: &Item, key: String, target: &Path) -> Result<()> {
    ensure!(
        format!("{:x}", Sha256::digest(bytes)).eq_ignore_ascii_case(&item.sha256),
        "Файл расширения не совпал с контрольной суммой из каталога"
    );
    store::unpack(bytes, target, &[]).context("Не удалось распаковать расширение")?;
    let manifest = target.join("manifest.json");
    let mut data = store::parse_manifest(&store::read_bounded(&manifest, MAX_MANIFEST)?)
        .context("Некорректный manifest.json")?;
    ensure!(
        data["manifest_version"].as_u64() == Some(3)
            && data["version"].as_str() == Some(&item.version),
        "Пакет не соответствует выбранному расширению"
    );
    // Ключ из имени: ID не меняется от версии к версии, и настройки переживают обновление.
    data["key"] = Value::String(key);
    fs::write(manifest, serde_json::to_vec(&data)?)?;
    Ok(())
}

impl super::super::App {
    /// Раздел «Расширения» открыли: свежий каталог.
    pub(in crate::app) fn load_gallery(&mut self) {
        let root = self.paths.root.clone();
        let events = self.events.clone();
        let started = std::thread::Builder::new()
            .name("bastion-gallery".into())
            .spawn(move || {
                let (items, error) = catalog(&root);
                let event = super::Event::Gallery { items, error };
                let _ = events.send_event(crate::events::UserEvent::Extensions(event));
            });
        if let Err(error) = started {
            let items = parse(BUILT_IN.as_bytes()).unwrap_or_default();
            self.show_gallery(items, Some(error.to_string()));
        }
    }

    pub(super) fn show_gallery(&mut self, items: Vec<Item>, error: Option<String>) {
        self.gallery = items;
        self.send(&crate::ipc::ToUi::ExtensionGallery {
            items: &self.gallery,
            error: error.as_deref(),
        });
    }

    /// «Установить» или «Обновить» на карточке.
    pub(in crate::app) fn install_from_gallery(&mut self, slug: &str) {
        let Some(item) = self.gallery.iter().find(|item| item.slug == slug).cloned() else {
            return;
        };
        self.prepare_package("bastion-gallery-install", move |root| {
            super::Event::GalleryPrepared(prepare(root, &item))
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PACKAGES: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/extensions/packages");

    /// Всё, что лежит в каталоге, ставится: сумма, распаковка, manifest.json.
    #[test]
    fn every_package_in_the_catalog_unpacks() -> Result<()> {
        let items = parse(BUILT_IN.as_bytes())?;
        assert_eq!(items.len(), BUILT_IN.matches("\"slug\"").count());
        let root = tempfile::tempdir()?;
        for item in &items {
            assert!(item.fits, "{} просит более новый Bastion", item.slug);
            let bytes = fs::read(format!("{PACKAGES}/{}-{}.zip", item.slug, item.version))?;
            assert_eq!(bytes.len() as u64, item.size);
            let target = root.path().join(&item.slug);
            unpack(&bytes, item, "key".into(), &target)?;
            let manifest: Value = serde_json::from_slice(&fs::read(target.join("manifest.json"))?)?;
            assert_eq!(manifest["key"], "key");
            assert_eq!(manifest["name"], item.name);
            // Пакеты каталога ставятся как есть, поэтому фон должен сам начинаться с прослойки
            // «текущей вкладки» (её добавляет extensions/port.py).
            if let Some(worker) = manifest["background"]["service_worker"].as_str() {
                assert!(
                    fs::read_to_string(target.join(worker))?.contains("/bastion-current-tab.js"),
                    "{}",
                    item.slug
                );
                assert_eq!(
                    fs::read_to_string(target.join("bastion-current-tab.js"))?
                        .replace("\r\n", "\n"),
                    include_str!("current_tab.js")
                        .replace("\r\n", "\n")
                        .replace("__BASTION_PAGE__", "null"),
                    "{}: пересоберите port.py",
                    item.slug
                );
            }

            let mut broken = bytes.clone();
            broken[100] ^= 1;
            assert!(unpack(&broken, item, "key".into(), &root.path().join("broken")).is_err());
        }
        Ok(())
    }

    #[test]
    fn unsafe_names_never_reach_the_address_or_the_disk() -> Result<()> {
        let good = &parse(BUILT_IN.as_bytes())?[0];
        assert!(valid(good));
        for slug in ["", "../video", "a/b", "Video", "a.b", "a%2e"] {
            let item = Item {
                slug: slug.into(),
                ..good.clone()
            };
            assert!(!valid(&item), "{slug}");
        }
        for version in ["1.0", "1.0.0/..", "1..0", "1.0.0-beta", ""] {
            let item = Item {
                version: version.into(),
                ..good.clone()
            };
            assert!(!valid(&item), "{version}");
        }
        let newer = BUILT_IN.replacen("\"format\": 1", "\"format\": 2", 1);
        assert!(parse(newer.as_bytes()).is_err());
        Ok(())
    }
}
