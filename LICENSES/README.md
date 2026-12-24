# Лицензии сторонних частей

Код Bastion распространяется по лицензии [MIT](../LICENSE). У этих частей лицензии свои:

| Что | Где | Лицензия |
|---|---|---|
| Список фильтров [EasyList](https://easylist.to/) | `assets/adblock/easylist.txt` | [GPLv3 или CC BY-SA 3.0](https://easylist.to/pages/licence.html) |
| Список фильтров [RuAdList](https://forums.lanik.us/viewforum.php?f=102) | `assets/adblock/ruadlist.txt` | CC BY 3.0 |
| Список окошек cookie [EasyList Cookie](https://github.com/easylist/easylist/tree/master/easylist_cookie) | `assets/adblock/cookies.txt` | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) по заголовку списка; правила в репозитории EasyList — [GPLv3 или CC BY-SA 3.0](https://easylist.to/pages/licence.html) |
| Движок фильтров [adblock](https://github.com/brave/adblock-rust) от Brave | зависимость Cargo | MPL-2.0 |
| [ByeDPI](https://github.com/hufrea/byedpi) | скачивается при включении WARP, в пакете Microsoft Store лежит внутри | MIT, [текст](byedpi.txt) |
| [usque](https://github.com/Diniboy1123/usque) | скачивается при включении WARP, в пакете Microsoft Store лежит внутри | MIT |

Остальные библиотеки Rust перечислены в [`Cargo.toml`](../Cargo.toml) и [`Cargo.lock`](../Cargo.lock), лицензия каждой указана на её странице на [crates.io](https://crates.io).
