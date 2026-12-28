# Лицензии сторонних частей

Код Bastion распространяется по лицензии [MIT](../LICENSE). У этих частей лицензии свои:

| Что | Где | Лицензия |
|---|---|---|
| Список фильтров [EasyList](https://easylist.to/) | `assets/adblock/easylist.txt` | [GPLv3 или CC BY-SA 3.0](https://easylist.to/pages/licence.html) |
| Список фильтров [RuAdList](https://forums.lanik.us/viewforum.php?f=102) | `assets/adblock/ruadlist.txt` | CC BY 3.0 |
| Список окошек cookie [EasyList Cookie](https://github.com/easylist/easylist/tree/master/easylist_cookie) | `assets/adblock/cookies.txt` | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) по заголовку списка; правила в репозитории EasyList — [GPLv3 или CC BY-SA 3.0](https://easylist.to/pages/licence.html) |
| Список счётчиков [EasyPrivacy](https://easylist.to/) | `assets/adblock/easyprivacy.txt` | [GPLv3 или CC BY-SA 3.0](https://easylist.to/pages/licence.html) |
| Список счётчиков [RU AdList: Counters](https://forums.lanik.us/viewforum.php?f=102) | `assets/adblock/counters.txt` | CC BY 3.0 |
| Движок фильтров [adblock](https://github.com/brave/adblock-rust) от Brave | зависимость Cargo | MPL-2.0 |
| [ByeDPI](https://github.com/hufrea/byedpi) | скачивается при включении WARP, в пакете Microsoft Store лежит внутри | MIT, [текст](byedpi.txt) |
| [usque](https://github.com/Diniboy1123/usque) | скачивается при включении WARP, в пакете Microsoft Store лежит внутри | MIT |
| [Tor](https://www.torproject.org/), [lyrebird](https://gitlab.torproject.org/tpo/anti-censorship/pluggable-transports/lyrebird) и другие части Tor Expert Bundle | папка `tor` рядом с программой (Windows) или внутри приложения (macOS) | BSD-3-Clause и другие, тексты — в `LICENSES\tor` рядом с программой |
| Снимок и рельеф Луны: [NASA's Scientific Visualization Studio](https://svs.gsfc.nasa.gov/4720), данные аппарата LRO | `ui/moon.jpg`, собран из карт в пакете [globe.gl](https://github.com/vasturiano/globe.gl) | материалы NASA, [правила использования](https://www.nasa.gov/nasa-brand-center/images-and-media/); пакет — MIT |

Остальные библиотеки Rust перечислены в [`Cargo.toml`](../Cargo.toml) и [`Cargo.lock`](../Cargo.lock), лицензия каждой указана на её странице на [crates.io](https://crates.io).
