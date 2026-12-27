//! Виджет «Погода» на новой вкладке: прогноз Open-Meteo для города, который вписал
//! человек. Без виджета (и без города в нём) Bastion к этому сервису не обращается,
//! местоположение сам не определяет (см. PRIVACY.md).
//!
//! Сеть — тот же системный curl, что у подсказок поиска: через Tor, если он включён.

use std::{
    thread,
    time::{Duration, Instant},
};

use serde::Serialize;
use serde_json::Value;
use tao::event_loop::EventLoopProxy;
use url::Url;

use crate::{events::UserEvent, suggest, tabs::WinId};

/// Длиннее названий городов не бывает.
pub const MAX_CITY: usize = 80;
const MAX_RESPONSE: u64 = 64 * 1024;
/// Сколько прогноз считается свежим: новая вкладка открывается часто, погода меняется редко.
const FRESH: Duration = Duration::from_secs(20 * 60);
/// Сколько городов помнить.
const CACHE: usize = 12;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Day {
    /// Дата в городе: `2026-12-26`.
    pub date: String,
    pub code: u32,
    pub min: f64,
    pub max: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Forecast {
    /// Как город называется у сервиса: видно, тот ли это город.
    pub place: String,
    pub temp: f64,
    pub feels: f64,
    /// Код погоды WMO.
    pub code: u32,
    pub is_day: bool,
    /// Ветер, м/с.
    pub wind: f64,
    pub days: Vec<Day>,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Error {
    /// Такого города сервис не знает.
    City,
    /// Нет сети или сервис не ответил.
    Net,
}

impl Error {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::City => "city",
            Self::Net => "net",
        }
    }
}

#[derive(Debug)]
pub struct Answer {
    pub win: WinId,
    pub city: String,
    pub result: Result<Forecast, Error>,
}

#[derive(Default)]
pub struct Weather {
    cache: Vec<(String, Instant, Forecast)>,
}

impl Weather {
    /// Прогноз для города: `Some` — свежий уже есть, `None` — запрос ушёл, ответ
    /// придёт событием [`UserEvent::Weather`].
    pub fn ask(
        &self,
        win: WinId,
        city: &str,
        events: &EventLoopProxy<UserEvent>,
    ) -> Option<Result<Forecast, Error>> {
        if city.is_empty() || city.chars().any(char::is_control) {
            return Some(Err(Error::City));
        }
        if let Some((.., forecast)) = self
            .cache
            .iter()
            .find(|(c, at, _)| c == city && at.elapsed() < FRESH)
        {
            return Some(Ok(forecast.clone()));
        }
        let city = city.to_string();
        let events = events.clone();
        let spawned = thread::Builder::new()
            .name("weather".into())
            .spawn(move || {
                let result = load(&city);
                let _ = events.send_event(UserEvent::Weather(Answer { win, city, result }));
            });
        spawned.is_err().then_some(Err(Error::Net))
    }

    pub fn remember(&mut self, answer: &Answer) {
        let Ok(forecast) = &answer.result else {
            return;
        };
        self.cache.retain(|(city, ..)| *city != answer.city);
        if self.cache.len() >= CACHE {
            self.cache.remove(0);
        }
        self.cache
            .push((answer.city.clone(), Instant::now(), forecast.clone()));
    }
}

fn load(city: &str) -> Result<Forecast, Error> {
    let get = |url: Option<String>| {
        url.and_then(|url| suggest::fetch(&url, None, MAX_RESPONSE))
            .and_then(|body| serde_json::from_str::<Value>(&body).ok())
            .ok_or(Error::Net)
    };
    let (place, lat, lon) = parse_place(&get(place_url(city))?).ok_or(Error::City)?;
    parse_forecast(&get(forecast_url(lat, lon))?, place).ok_or(Error::Net)
}

fn place_url(city: &str) -> Option<String> {
    Url::parse_with_params(
        "https://geocoding-api.open-meteo.com/v1/search",
        [
            ("name", city),
            ("count", "1"),
            ("language", "ru"),
            ("format", "json"),
        ],
    )
    .ok()
    .map(Into::into)
}

fn forecast_url(lat: f64, lon: f64) -> Option<String> {
    Url::parse_with_params(
        "https://api.open-meteo.com/v1/forecast",
        [
            // Сотые доли градуса — около километра: для города хватает.
            ("latitude", format!("{lat:.2}").as_str()),
            ("longitude", format!("{lon:.2}").as_str()),
            (
                "current",
                "temperature_2m,apparent_temperature,weather_code,is_day,wind_speed_10m",
            ),
            (
                "daily",
                "weather_code,temperature_2m_max,temperature_2m_min",
            ),
            ("timezone", "auto"),
            ("forecast_days", "4"),
            ("wind_speed_unit", "ms"),
        ],
    )
    .ok()
    .map(Into::into)
}

fn parse_place(value: &Value) -> Option<(String, f64, f64)> {
    let hit = value.get("results")?.get(0)?;
    let name = hit.get("name")?.as_str()?.chars().take(MAX_CITY).collect();
    Some((
        name,
        hit.get("latitude")?.as_f64()?,
        hit.get("longitude")?.as_f64()?,
    ))
}

fn parse_forecast(value: &Value, place: String) -> Option<Forecast> {
    let now = value.get("current")?;
    let num = |key: &str| now.get(key)?.as_f64();
    let code = |v: &Value| v.as_u64().and_then(|c| u32::try_from(c).ok());
    let daily = value.get("daily")?;
    let list = |key: &str| daily.get(key).and_then(Value::as_array);
    let (dates, codes) = (list("time")?, list("weather_code")?);
    let (max, min) = (list("temperature_2m_max")?, list("temperature_2m_min")?);
    let days = dates
        .iter()
        .zip(codes)
        .zip(max.iter().zip(min))
        .filter_map(|((date, c), (max, min))| {
            Some(Day {
                date: date.as_str()?.to_string(),
                code: code(c)?,
                min: min.as_f64()?,
                max: max.as_f64()?,
            })
        })
        .take(4)
        .collect();
    let temp = num("temperature_2m")?;
    Some(Forecast {
        place,
        temp,
        feels: num("apparent_temperature").unwrap_or(temp),
        code: code(now.get("weather_code")?)?,
        is_day: num("is_day").is_none_or(|v| v > 0.0),
        wind: num("wind_speed_10m").unwrap_or(0.0),
        days,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn city_goes_encoded_over_https() {
        let url = place_url("Ростов-на-Дону & x=1").unwrap_or_default();
        assert!(url.starts_with("https://geocoding-api.open-meteo.com/v1/search?name="));
        assert!(!url.contains("x=1"), "{url}");
        let url = forecast_url(50.450_12, 30.523_33).unwrap_or_default();
        assert!(url.contains("latitude=50.45&longitude=30.52"), "{url}");
    }

    #[test]
    fn parses_place() {
        let hit = json!({"results": [{"name": "Киев", "latitude": 50.45, "longitude": 30.52}]});
        assert_eq!(parse_place(&hit), Some(("Киев".into(), 50.45, 30.52)));
        // Ничего не нашлось: поля results нет вовсе.
        assert_eq!(parse_place(&json!({"generationtime_ms": 0.5})), None);
    }

    #[test]
    fn parses_forecast() {
        let body = json!({
            "current": {"time": "2026-12-26T00:00", "temperature_2m": -3.4, "apparent_temperature": -8.1,
                "weather_code": 71, "is_day": 0, "wind_speed_10m": 4.2},
            "daily": {"time": ["2026-12-26", "2026-12-27"], "weather_code": [71, null],
                "temperature_2m_max": [-1.0, 2.0], "temperature_2m_min": [-6.5, -2.0]}
        });
        let Some(f) = parse_forecast(&body, "Киев".into()) else {
            panic!("прогноз не разобран");
        };
        assert_eq!((f.temp, f.code, f.is_day), (-3.4, 71, false));
        // День без кода погоды пропущен.
        assert_eq!(f.days.len(), 1);
        assert_eq!(f.days[0].max, -1.0);
        assert_eq!(parse_forecast(&json!({"error": true}), "Киев".into()), None);
    }
}
