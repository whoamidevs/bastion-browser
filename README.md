<div align="center">

<img src="assets/logo.svg" width="112" height="112" alt="Логотип Bastion">

# Bastion

**Личный браузер на Rust: мало памяти, реклама заблокирована, никакой телеметрии.**

[![CI](https://github.com/whoamidevs/bastion-browser/actions/workflows/ci.yml/badge.svg)](https://github.com/whoamidevs/bastion-browser/actions/workflows/ci.yml)
[![Лицензия: MIT](https://img.shields.io/badge/лицензия-MIT-8b9cff)](LICENSE)
![Rust](https://img.shields.io/badge/Rust-2024-0f0f13?logo=rust)
![Платформы](https://img.shields.io/badge/платформы-Windows%20%7C%20Linux-0f0f13)

[Скачать](https://github.com/whoamidevs/bastion-browser/releases/latest) · [Возможности](#возможности) · [Сборка](#сборка) · [Планы](#планы) · [Конфиденциальность](PRIVACY.md) · [Лицензия](#лицензия)

<a href="assets/video/bastion-review.mp4"><img src="assets/video/bastion-review.webp" width="860" alt="Видеообзор Bastion: поиск с подсказками, блокировка рекламы, видео в островке, две страницы рядом, спящие вкладки, темы и раскладки"></a>

[Смотреть обзор со звуком](assets/video/bastion-review.mp4) (36 секунд)

</div>

## Возможности

| | |
|---|---|
| **Блокировка рекламы** | Включена сразу, движок от Brave, списки EasyList и RuAdList. Окошки «Примите cookie» тоже скрыты |
| **Спящие вкладки** | Неактивные вкладки выгружаются из памяти и возвращаются на то же место |
| **Защита от слежки** | Счётчики, телеметрия сайтов и чужие cookie не проходят, видно, какие компании следят. Часовой пояс, язык, отпечаток и другое можно подменить |
| **Чистые ссылки** | Метки слежки `utm_*`, `fbclid`, `yclid` убираются из адресов, ссылки через посредника открываются сразу |
| **Tor** | Весь браузер через сеть Tor: видно цепочку с адресами и странами узлов, обрыв сразу отключает страницы |
| **WARP и прокси** | Cloudflare WARP одной кнопкой или свой SOCKS5/HTTP-прокси |
| **Google AI Mode** | Ответ ИИ в боковой панели рядом с обычным поиском, `Ctrl+K` |
| **Мини-приложения** | Telegram, музыка или любой сайт в узкой панели рядом со страницей |
| **Менеджер паролей** | Хранилище на вашем компьютере, под мастер-паролем |
| **Перевод страниц** | Прямо на странице, через Google Переводчик, только по вашей команде |
| **Внешний вид** | 18 тем, свой акцент, вкладки сверху или сбоку, свой CSS |
| **Расширения** | Из магазинов Chrome и Firefox, пока только на Windows и не все функции |

Подробно обо всём — в [списке возможностей](docs/FEATURES.md).

<div align="center">
<img src="assets/screenshots/appearance.png" width="860" alt="Настройки внешнего вида">
</div>

## Конфиденциальность

У Bastion нет своего сервера: ни статистики, ни отчётов об ошибках он никому не отправляет. История, закладки и пароли остаются на вашем компьютере. Куда браузер всё-таки обращается сам, например за списками рекламы и обновлениями, и как это выключить, написано в [PRIVACY.md](PRIVACY.md). О защите данных — в [SECURITY.md](SECURITY.md).

## Платформы

| Система | Движок страниц | Состояние |
|---|---|---|
| Windows 10 и 11 | WebView2 | Собирается, тесты проходят |
| Linux | WebKitGTK 4.1 | Собирается, тесты проходят |
| macOS 14 и новее | WebKit | Собирается для Apple Silicon и Intel, тесты проходят |

**Windows:** скачайте `Bastion-Setup-x64.exe` со [страницы выпусков](https://github.com/whoamidevs/bastion-browser/releases/latest). Права администратора не нужны. Установщик пока без цифровой подписи, поэтому SmartScreen может предупредить о неизвестном издателе. Каждую сборку перед выпуском проверяет Microsoft Defender, а сверить файл можно по `SHA256SUMS.txt` в том же выпуске.

Этот же файл обновляет любую прежнюю версию: открытый Bastion он закроет сам, а вкладки, закладки, входы на сайты и настройки останутся.

**Linux:** готовых сборок пока нет, браузер нужно собрать самому.

**macOS:** откройте `Bastion-<версия>-macOS.dmg` и перетащите Bastion в «Программы». Подписи Apple у приложения пока нет, поэтому первый запуск macOS остановит. Откройте «Системные настройки → Конфиденциальность и безопасность» и внизу нажмите «Всё равно открыть». Что на Mac отличается, написано в [docs/MACOS.md](docs/MACOS.md).

## Сборка

```sh
git clone https://github.com/whoamidevs/bastion-browser
cd bastion-browser
cargo run --release
```

Понадобится [Rust](https://rustup.rs) и, в зависимости от системы:

- **Windows**: Visual Studio Build Tools с нагрузкой «Разработка классических приложений на C++».
- **Ubuntu, Debian**: `sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev libsoup-3.0-dev pkg-config build-essential`
- **macOS**: `xcode-select --install`. Приложение и образ диска собирает `packaging/macos/bundle.sh`.

<details>
<summary>Для разработки</summary>

`cargo run` без `--release` читает интерфейс из папки `ui/` с диска, поэтому его правки видны без пересборки. Отдельный профиль задаёт переменная `BASTION_PROFILE=<папка>`.

Перед отправкой изменений запустите то же, что проверяет CI:

```sh
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

Как устроен код: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Как работают WARP и прокси: [docs/WARP.md](docs/WARP.md). Как устроен режим Tor: [docs/TOR.md](docs/TOR.md).

</details>

## Планы

- [x] Версия для macOS
- [x] Прокси через Tor: включается в настройках или [щитом на панели](docs/TOR.md)
- [ ] Расширения на всех системах и более полная их поддержка
- [x] Готовый установщик для Windows
- [ ] Готовые сборки для Linux

## Лицензия

Bastion — открытая программа под лицензией [MIT](LICENSE): её можно свободно использовать, менять и распространять, сохраняя текст лицензии. Лицензии встроенных списков рекламы и других сторонних частей перечислены в [LICENSES](LICENSES/README.md).
