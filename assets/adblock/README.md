# Встроенные списки фильтров рекламы и слежки

С ними Bastion блокирует рекламу и счётчики и скрывает окошки «Примите cookie» сразу после установки и тогда, когда скачивание
свежих списков выключено («Настройки → Безопасность»). build.rs сжимает их в
программу (`src/adblock/lists.rs`); комментарии внутри списка выбрасываются,
заголовок с версией и лицензией остаётся.

- `easylist.txt` — [EasyList](https://easylist.to/), лицензия — GPLv3 или CC BY-SA 3.0
  ([подробно](https://easylist.to/pages/licence.html)).
- `ruadlist.txt` — [RuAdList](https://forums.lanik.us/viewforum.php?f=102)
  (`advblock.txt`), лицензия — CC BY 3.0.
- `cookies.txt` — [EasyList Cookie](https://github.com/easylist/easylist/tree/master/easylist_cookie),
  вариант с правилами `:style()`; скрывает окошки «Примите cookie». Лицензия
  в заголовке списка — CC BY 3.0, правил в репозитории EasyList — GPLv3 или CC BY-SA 3.0.
- `easyprivacy.txt` — [EasyPrivacy](https://easylist.to/), счётчики и сбор статистики; лицензия
  как у EasyList.
- `counters.txt` — RU AdList: Counters (`cntblock.txt`), счётчики русскоязычных сайтов;
  лицензия как у RuAdList.
- `telemetry.txt` — свой список Bastion (MIT): отчёты популярных сайтов самим себе и обмен
  cookie между рекламными сетями. Собран обходом сайтов (`.github/telemetry`), скачивать его
  неоткуда. После правки поднимите `! Version:`: по нему в настройках видно дату списка.

Правила здесь — в виде `/путь/*`: `/путь/` блокировщик понял бы как регулярное выражение.
Исключения EasyPrivacy (`@@`) сильнее своих правил.

Освежить перед выпуском:

```sh
curl -fsSL -o assets/adblock/easylist.txt https://easylist-downloads.adblockplus.org/easylist.txt
curl -fsSL -o assets/adblock/ruadlist.txt https://easylist-downloads.adblockplus.org/advblock.txt
curl -fsSL -o assets/adblock/cookies.txt https://secure.fanboy.co.nz/fanboy-cookiemonster_ubo.txt
curl -fsSL -o assets/adblock/easyprivacy.txt https://easylist-downloads.adblockplus.org/easyprivacy.txt
curl -fsSL -o assets/adblock/counters.txt https://easylist-downloads.adblockplus.org/cntblock.txt
```
