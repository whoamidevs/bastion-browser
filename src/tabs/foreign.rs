//! Чужие cookie: сайт, которого человек не открывал, а лишь встроен в страницу, не хранит
//! в браузере ничего своего. По таким cookie рекламные сети и узнают человека на разных
//! сайтах. Вход через соседний домен и встроенные плееры без них обычно работают, а где нет
//! — сайт добавляют в исключения защиты.
//!
//! Windows: настройка движка в файле его профиля вкладок (`Default/Preferences`): WebView2
//! не даёт ни метода, ни аргумента для неё. Движок читает файл при запуске, поэтому пишем до
//! первого webview, а новый выбор действует после перезапуска Bastion. Окно инкогнито
//! берёт настройку у профиля вкладок. Своё в чужом файле — две настройки и исключения
//! вида `*,[*.]сайт`: в WebView2 их больше некому ставить.
//!
//! Linux: у WebKitGTK для этого есть метод, выбор действует сразу. Исключений для
//! отдельных сайтов у него нет.

#[cfg(any(windows, test))]
use serde_json::{Map, Value, json};

/// Настройки профиля движка до первого webview. `sites` — где чужие cookie оставить.
#[cfg(windows)]
pub fn prepare(data: &std::path::Path, refuse: bool, sites: &[String]) {
    const LIMIT: u64 = 32 << 20;
    let profile = data.join("EBWebView").join("Default");
    let path = profile.join("Preferences");
    let mut prefs = match std::fs::metadata(&path) {
        // Файла ещё нет: движок возьмёт наш и допишет в него своё.
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => {
            if !refuse {
                return;
            }
            json!({})
        }
        Err(_) => return,
        Ok(meta) if meta.len() > LIMIT => return,
        // Непонятный файл не трогаем: в нём все настройки движка.
        Ok(_) => match std::fs::read(&path)
            .ok()
            .and_then(|raw| serde_json::from_slice::<Value>(&raw).ok())
        {
            Some(prefs) if prefs.is_object() => prefs,
            _ => return,
        },
    };
    if !set(&mut prefs, refuse, sites) {
        return;
    }
    let result = std::fs::create_dir_all(&profile)
        .map_err(anyhow::Error::from)
        .and_then(|()| crate::storage::write_json_compact(&path, &prefs));
    if let Err(err) = result {
        eprintln!("чужие cookie: настройка движка не записана: {err:#}");
    }
}

/// Правит настройки движка. `false` — они уже такие.
#[cfg(any(windows, test))]
fn set(prefs: &mut Value, refuse: bool, sites: &[String]) -> bool {
    /// Исключение для страниц сайта: любые чужие cookie на нём.
    const ANY_ON: &str = "*,[*.]";
    let before = prefs.clone();
    let Some(profile) = object(prefs, &["profile"]) else {
        return false;
    };
    // 1 — отказывать везде, 0 — принимать; второе имя — для старых движков.
    profile.insert("cookie_controls_mode".into(), json!(u8::from(refuse)));
    profile.insert("block_third_party_cookies".into(), json!(refuse));
    let list = &["profile", "content_settings", "exceptions", "cookies"];
    if let Some(cookies) = object(prefs, list) {
        cookies.retain(|key, _| {
            key.strip_prefix(ANY_ON)
                .is_none_or(|site| refuse && sites.iter().any(|s| s == site))
        });
        for site in sites.iter().filter(|_| refuse) {
            cookies
                .entry(format!("{ANY_ON}{site}"))
                .or_insert_with(|| json!({ "setting": 1 }));
        }
    }
    *prefs != before
}

/// Вложенный объект; чего нет по дороге, заводит. `None` — на пути что-то другое.
#[cfg(any(windows, test))]
fn object<'a>(mut value: &'a mut Value, path: &[&str]) -> Option<&'a mut Map<String, Value>> {
    for key in path {
        value = value
            .as_object_mut()?
            .entry(*key)
            .or_insert_with(|| json!({}));
    }
    value.as_object_mut()
}

/// Выбор для окружения этого webview (у вкладок и интерфейса оно общее).
#[cfg(target_os = "linux")]
pub fn apply(webview: &wry::WebView, refuse: bool) {
    use webkit2gtk::{CookieAcceptPolicy, CookieManagerExt};
    let Ok(manager) = super::cookies::manager(webview) else {
        return;
    };
    manager.set_accept_policy(if refuse {
        CookieAcceptPolicy::NoThirdParty
    } else {
        CookieAcceptPolicy::Always
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_everything_else() {
        let mut prefs = json!({
            "browser": { "x": 1 },
            "profile": {
                "name": "Default",
                "content_settings": { "exceptions": {
                    "cookies": { "https://a.b,*": { "setting": 2 }, "*,[*.]old.example": { "setting": 1 } },
                    "geolocation": {},
                } },
            },
        });
        let sites = ["bank.example".to_owned()];
        assert!(set(&mut prefs, true, &sites));
        assert_eq!(
            prefs,
            json!({
                "browser": { "x": 1 },
                "profile": {
                    "name": "Default",
                    "cookie_controls_mode": 1,
                    "block_third_party_cookies": true,
                    "content_settings": { "exceptions": {
                        "cookies": { "https://a.b,*": { "setting": 2 }, "*,[*.]bank.example": { "setting": 1 } },
                        "geolocation": {},
                    } },
                },
            })
        );
        // То же ещё раз — записывать нечего.
        assert!(!set(&mut prefs, true, &sites));
        // Выключили — исключения больше не нужны.
        assert!(set(&mut prefs, false, &sites));
        assert_eq!(prefs["profile"]["cookie_controls_mode"], json!(0));
        assert_eq!(
            prefs["profile"]["content_settings"]["exceptions"]["cookies"],
            json!({ "https://a.b,*": { "setting": 2 } })
        );
    }

    #[test]
    fn fresh_and_odd_profiles() {
        let mut fresh = json!({});
        assert!(set(&mut fresh, true, &[]));
        assert_eq!(fresh["profile"]["cookie_controls_mode"], json!(1));
        // На месте раздела что-то другое: не трогаем.
        let mut odd = json!({ "profile": 5 });
        assert!(!set(&mut odd, true, &[]));
        assert_eq!(odd, json!({ "profile": 5 }));
    }
}
