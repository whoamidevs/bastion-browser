'use strict';
// Защита от слежки: раздел настроек «Слежка» и список замеченного для окошка щита
// (само окошко — ui/adblock.js). Замечает и подменяет скрипт в странице
// (src/tabs/shield.js), сюда приходят исключения (shield) и замеченное (watched). Кто
// следил за всё время, считает блокировщик (src/adblock/tally.rs) — ответ watchers.

function createShield(ax) {
  const $ = (s, r = document) => r.querySelector(s);
  const { esc } = ax;
  const sheet = $('#sheet');
  let V = { sites: [], tor: false, recorders: [], remember: [] };
  // Кто следил за всё время; null — ещё не спрашивали.
  let W = null;

  // ---------- выбор ----------
  // Готовые наборы: что поменять. Остальные настройки раздела набор не трогает.
  const LEVELS = [
    { id: 'watch', name: 'Только замечать', note: 'Сайты видят настоящие данные, Bastion показывает, кто что спросил',
      set: { shield_timezone: '', shield_canvas: 'default', shield_audio: 'default', shield_device: 'default', shield_traits: false, shield_fonts: false, shield_beacons: false, shield_webrtc: false, shield_stay: false, shield_deaf: false, shield_replay: false, shield_voices: false, shield_edge: false, shield_window: 'real', shield_trail: 'keep', shield_origin: false } },
    { id: 'base', name: 'Обычная', note: 'Скрыто то, что сайтам не нужно: что это Bastion, где стоит окно, скорость сети, раскладка, место на диске, точная версия браузера. Метки слежки живут до закрытия Bastion. Ничего не ломает',
      set: { shield_timezone: '', shield_canvas: 'default', shield_audio: 'default', shield_device: 'default', shield_traits: true, shield_fonts: false, shield_beacons: false, shield_webrtc: false, shield_stay: false, shield_deaf: false, shield_replay: false, shield_voices: false, shield_edge: true, shield_window: 'hide', shield_trail: 'trackers', shield_origin: true } },
    { id: 'spoof', name: 'Подменять', note: 'Отпечаток картинок и звука свой на каждом сайте, компьютер — как у большинства. Почти ничего не ломает',
      set: { shield_timezone: '', shield_canvas: 'noise', shield_audio: 'noise', shield_device: 'common', shield_traits: true, shield_fonts: false, shield_beacons: false, shield_webrtc: false, shield_stay: false, shield_deaf: false, shield_replay: false, shield_voices: false, shield_edge: true, shield_window: 'hide', shield_trail: 'trackers', shield_origin: true } },
    { id: 'max', name: 'Максимум', note: 'Ещё и пояс UTC, только обычные шрифты, никаких отчётов вдогонку, без WebRTC, списка голосов, записи страницы и слежки за уходом со вкладки. Не работают звонки на сайтах, время на них — по Гринвичу',
      set: { shield_timezone: 'UTC', shield_canvas: 'noise', shield_audio: 'noise', shield_device: 'common', shield_traits: true, shield_fonts: true, shield_beacons: true, shield_webrtc: true, shield_stay: true, shield_deaf: false, shield_replay: true, shield_voices: true, shield_edge: true, shield_window: 'hide', shield_trail: 'week', shield_origin: true } },
    { id: 'ghost', name: 'Невидимка', note: 'Всё из «Максимума», а ещё страницы одного ровного размера, как в Tor Browser, метки живут не дольше дня, и сайт забывает вас, как только закрыта его последняя вкладка. На сайты придётся входить заново, нужные добавьте в «Не забывать»',
      set: { shield_timezone: 'UTC', shield_canvas: 'noise', shield_audio: 'noise', shield_device: 'common', shield_traits: true, shield_fonts: true, shield_beacons: true, shield_webrtc: true, shield_stay: true, shield_deaf: false, shield_replay: true, shield_voices: true, shield_edge: true, shield_window: 'even', shield_trail: 'day', shield_origin: true, shield_forget: true } },
  ];
  const CANVAS = [
    { id: 'default', name: 'Как есть', note: 'Сайты читают нарисованное без изменений — по мелким отличиям узнают компьютер' },
    { id: 'noise', name: 'Менять незаметно', note: 'Глазу не видно, а отпечаток на каждом сайте свой и меняется после перезапуска Bastion' },
    { id: 'blank', name: 'Пусто', note: 'Сайты читают пустую картинку. Редакторы картинок на сайтах работать не будут' },
  ];
  const AUDIO = [
    { id: 'default', name: 'Как есть', note: 'Сайты обрабатывают звук без изменений — по мелким отличиям узнают компьютер. Музыки и видео это не касается' },
    { id: 'noise', name: 'Менять незаметно', note: 'На слух не отличить, а отпечаток на каждом сайте свой' },
    { id: 'blank', name: 'Тишина', note: 'Вместо обработанного звука сайт получает тишину. Редакторы звука на сайтах работать не будут' },
  ];
  const WINDOW = [
    { id: 'real', name: 'Как есть', note: 'Сайты видят, где на экране стоит окно и какого оно размера' },
    { id: 'hide', name: 'Скрыть', note: 'Для сайтов окно всегда развёрнуто на весь экран. Размер самой страницы они знают: без него её не нарисовать' },
    { id: 'even', name: 'Ровный размер', note: 'Ещё и страница одного из немногих ровных размеров, как в Tor Browser: по её размеру вас не отличить. По краям видны полоски' },
  ];
  const TRAIL = [
    { id: 'keep', name: 'Как просит сайт', note: 'Метка, по которой вас узнают, может жить год и дольше' },
    { id: 'trackers', name: 'До закрытия Bastion', note: 'Известные метки счётчиков и рекламы (_ga, _fbp, _ym_uid и другие) исчезают вместе с Bastion. Вход на сайты и их настройки остаются' },
    { id: 'week', name: 'Неделя', note: 'Метки слежки исчезают вместе с Bastion, а всё остальное, что похоже на номер человека, через семь дней. На некоторые сайты придётся входить чаще' },
    { id: 'day', name: 'День', note: 'То же, но через день' },
  ];
  const DEVICE = [
    { id: 'default', name: 'Как есть', note: 'Сайты видят настоящие видеокарту, процессор, память, батарею и экран' },
    { id: 'common', name: 'Как у большинства', note: 'Обычный ноутбук: 8 ядер, 8 ГБ, встроенная видеокарта Intel, экран 1920×1080, батарея полная' },
    { id: 'random', name: 'Случайный', note: 'На каждом сайте свой компьютер, после перезапуска Bastion — другой' },
    { id: 'custom', name: 'Свой', note: 'Сайты видят компьютер, который вы соберёте ниже' },
  ];
  // Порядок — как в GPUS (src/tabs/shield.rs).
  const GPUS = ['Intel UHD 620', 'NVIDIA RTX 3060', 'AMD Radeon', 'Intel Iris Xe', 'NVIDIA GTX 1650', 'NVIDIA RTX 4060'];
  const CORES = [2, 4, 6, 8, 12, 16, 24, 32];
  const MEMORY = [4, 8, 16, 32];
  const SCREENS = ['1366x768', '1536x864', '1920x1080', '1920x1200', '2560x1440', '3440x1440', '3840x2160'];
  const ZONES = [
    ['Europe/Kaliningrad', 'Калининград'], ['Europe/Moscow', 'Москва'], ['Europe/Samara', 'Самара'], ['Asia/Yekaterinburg', 'Екатеринбург'],
    ['Asia/Novosibirsk', 'Новосибирск'], ['Asia/Vladivostok', 'Владивосток'], ['Europe/Kyiv', 'Киев'], ['Asia/Almaty', 'Алматы'],
    ['Europe/London', 'Лондон'], ['Europe/Berlin', 'Берлин'], ['Europe/Istanbul', 'Стамбул'], ['Asia/Dubai', 'Дубай'],
    ['Asia/Singapore', 'Сингапур'], ['Asia/Tokyo', 'Токио'], ['America/New_York', 'Нью-Йорк'], ['America/Los_Angeles', 'Лос-Анджелес'],
  ];
  const LANGS = [
    ['ru-RU', 'Русский'], ['en-US', 'Английский (США)'], ['en-GB', 'Английский (Британия)'], ['uk-UA', 'Украинский'], ['kk-KZ', 'Казахский'], ['de-DE', 'Немецкий'],
    ['fr-FR', 'Французский'], ['es-ES', 'Испанский'], ['it-IT', 'Итальянский'], ['pl-PL', 'Польский'], ['tr-TR', 'Турецкий'], ['ja-JP', 'Японский'],
  ];

  // ---------- замеченное ----------
  const KINDS = {
    record: ['Запись действий', 'Мышь, щелчки, прокрутка и набранное'],
    replay: ['Запись страницы', 'Скрипт следит за каждым изменением страницы: так записывают всё, что на ней происходит'],
    actions: ['Следит за мышью и клавишами', 'Скрипт другого сайта слушает всю страницу'],
    canvas: ['Отпечаток картинки', 'Рисует невидимый текст и читает точки'],
    gpu: ['Модель видеокарты', ''],
    audio: ['Отпечаток звука', ''],
    fonts: ['Список шрифтов', 'По редким шрифтам узнают компьютер'],
    timezone: ['Часовой пояс', ''],
    device: ['Процессор и память', ''],
    battery: ['Заряд батареи', ''],
    screen: ['Размеры экрана', ''],
    window: ['Место и размер окна', 'У каждого своё, особенно если окно не развёрнуто'],
    lang: ['Языки', ''],
    voices: ['Список голосов', 'Какие голоса для чтения вслух установлены'],
    media: ['Камеры и микрофоны', 'Сколько их, без доступа к ним'],
    browser: ['Точная версия браузера', 'Ещё версия Windows и модель устройства'],
    rtc: ['WebRTC', 'Может узнать настоящий IP-адрес'],
    net: ['Скорость сети', 'Вид подключения и задержка'],
    keys: ['Раскладка клавиатуры', 'Какие буквы на клавишах: выдаёт страну и язык'],
    disk: ['Место на диске', 'Сколько всего и свободно: по нему узнают и окно инкогнито'],
    apps: ['Установленные приложения', 'Стоит ли на компьютере приложение этого сайта'],
  };
  const ORDER = Object.keys(KINDS);
  const ignored = () => ax.B.shield_ignore || [];
  const list = (t) => (Array.isArray(t?.watch) ? t.watch.filter((i) => KINDS[i.kind] && !ignored().includes(i.kind)) : []);
  // Не просто спросил, а собирает: запись, слежка за мышью или три признака отпечатка.
  const PRINT = ['canvas', 'gpu', 'audio', 'fonts'];
  const alarming = (t) => {
    if (ax.B.shield_dot === false) return false;
    const items = list(t).filter((i) => !i.hidden);
    return items.some((i) => i.kind === 'record' || i.kind === 'replay' || i.kind === 'canvas' || i.kind === 'audio')
      || new Set(items.filter((i) => PRINT.includes(i.kind)).map((i) => i.kind)).size > 1;
  };
  const enabled = () => ax.B.shield !== false;
  const plural = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'признак' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'признака' : 'признаков');

  // Строки окошка: по одной на вид, кто спросил — через запятую.
  function cardHtml(t, host) {
    const on = t.shielded !== false;
    const kinds = ORDER.map((kind) => [kind, list(t).filter((i) => i.kind === kind)]).filter(([, v]) => v.length);
    const head = !on ? 'Слежка не проверяется' : kinds.length ? `Слежка: ${kinds.length} ${plural(kinds.length)}` : 'Слежки не замечено';
    const rows = on ? kinds.map(([kind, items]) => {
      const [name, hint] = KINDS[kind];
      const by = [...new Set(items.map((i) => (i.by.replace(/^www\./, '') === host ? 'сам сайт' : i.by)))];
      const who = by.slice(0, 2).join(', ') + (by.length > 2 ? ` и ещё ${by.length - 2}` : '');
      const hid = items.every((i) => i.hidden);
      const tag = kind === 'record' ? (hid ? 'не загружена' : 'работает') : kind === 'actions' || kind === 'replay' ? (hid ? 'закрыто' : 'видит') : kind === 'rtc' && hid ? 'IP скрыт' : ['voices', 'fonts', 'apps'].includes(kind) && hid ? 'скрыто' : hid ? 'подменено' : 'видит';
      return `<div class="sh-row" title="${esc(hint)}"><span class="sh-t"><b>${name}</b><small>${esc(who)}</small></span><span class="sh-tag${hid ? ' ok' : ''}">${tag}</span></div>`;
    }).join('') : '';
    return `<div class="sh-head">${icon('eyeOff')}<b>${head}</b></div>${rows ? `<div class="sh-list">${rows}</div>` : ''}
      <label class="trp-row ab-row"><span class="pm-name"><span>Защищать от слежки на ${esc(host)}</span></span><input type="checkbox" class="tg" id="shSite"${on ? ' checked' : ''}></label>
      ${ax.B.shield_forget ? `<label class="trp-row ab-row"><span class="pm-name"><span>Не забывать ${esc(host)}</span></span><input type="checkbox" class="tg" id="shKeepSite"${keeps(host) ? ' checked' : ''}></label>` : ''}`;
  }
  const keptBy = (host) => V.remember.find((s) => host === s || host.endsWith(`.${s}`));
  const keeps = (host) => !!keptBy(host);
  const keep = (host, on) => ax.send({ cmd: 'shield_remember', site: on ? host : keptBy(host) || host, on });

  // ---------- что сайт видит обо мне ----------
  // Ответы страницы и ответы без защиты (src/tabs/face.js): разница — это подмена.
  const FACE = [
    ['browser', 'Браузер'], ['system', 'Система'], ['langs', 'Языки'], ['zone', 'Часовой пояс'], ['screen', 'Экран'], ['window', 'Окно'], ['page', 'Размер страницы'],
    ['cpu', 'Ядер процессора'], ['memory', 'Память, ГБ'], ['gpu', 'Видеокарта'], ['canvas', 'Отпечаток картинки'], ['net', 'Сеть'], ['voices', 'Голосов для чтения'], ['from', 'Откуда вы пришли'],
  ];
  function faceHtml(host, sees, real, via) {
    const line = (name, value, hid, tag) => `<div class="sh-row"><span class="sh-t"><b>${name}</b><small title="${esc(value)}">${esc(value)}</small></span><span class="sh-tag${hid ? ' ok' : ''}">${tag}</span></div>`;
    const ip = { tor: 'адрес Tor', warp: 'адрес Cloudflare', custom: 'адрес вашего прокси' }[via];
    const rows = FACE.filter(([k]) => sees[k]).map(([k, name]) => {
      const same = sees[k] === real[k];
      // Размер страницы у интерфейса другой: сравнивать не с чем.
      if (k === 'page') return ax.B.shield_window === 'even' ? line(name, sees[k], true, 'ровный размер') : line(name, sees[k], false, 'настоящее');
      if (k === 'from') return line(name, sees[k], ax.B.shield_origin !== false, ax.B.shield_origin !== false ? 'без страницы' : 'целиком');
      return line(name, sees[k], !same, same ? 'настоящее' : 'подменено');
    });
    return `<div class="sh-head">${icon('eye')}<b>Что видит ${esc(host)}</b></div><div class="sh-list sh-sees">${line('IP-адрес', ip || 'ваш настоящий', !!ip, ip ? 'скрыт' : 'виден')}${rows.join('')}</div>`;
  }

  // ---------- Настройки → Слежка ----------
  const chips = (items, attr, label) => `<span class="chips" role="radiogroup" aria-label="${label}">${items.map((e) =>
    `<button class="chip" role="radio" ${attr}="${e.id}">${icon('check')}<span>${e.name}</span></button>`).join('')}</span>`;
  // Галочки россыпью: включённая — с птичкой.
  const checks = (items, attr) => items.map(([id, name, hint]) =>
    `<button class="chip" role="checkbox" ${attr}="${esc(id)}"${hint ? ` title="${esc(hint)}"` : ''}>${icon('check')}<span>${esc(name)}</span></button>`).join('');
  function sectionHtml() {
    const row = (title, note, control, extra = '') =>
      `<div class="srow" ${extra}><span class="sl"><b>${title}</b>${note ? `<small>${note}</small>` : ''}</span><span class="sc">${control}</span></div>`;
    const tg = (key) => `<input type="checkbox" class="tg" data-bkey="${key}">`;
    const opts = (items) => items.map(([v, n]) => `<option value="${v}">${n}</option>`).join('');
    const all = (Intl.supportedValuesOf ? Intl.supportedValuesOf('timeZone') : []).filter((z) => !ZONES.some(([v]) => v === z));
    return `
      <div class="card">
        ${row('Защита от слежки', 'Замечает, что сайты узнают о компьютере и кто записывает ваши действия. Что нашлось на странице — в окошке щита в адресной строке', tg('shield'), 'data-kw="слежка отпечаток fingerprint фингерпринт приватность антидетект логируют действия трекинг детект"')}
        <div class="srow col" data-sh data-kw="уровень защиты слежка подменять максимум замечать"><span class="sl"><b>Уровень</b><small id="shLevel"></small></span>${chips(LEVELS, 'data-sh-level', 'Уровень защиты')}</div>
        ${row('Помочь, если сайт не работает', 'Сайт не открылся, открылся пустым или не пускает из-за защиты: Bastion заметит и предложит, что сделать. Позвать его можно и самому, щитом в адресной строке', tg('shield_help'), 'data-sh data-kw="сайт не работает сломался не грузит пустая страница не пускает подсказка помощь починить"')}
        <div class="srow" data-sh data-kw="сменить личность новый человек отпечаток стереть cookie данные identity"><span class="sl"><b>Сменить личность</b><small id="shFaceNote">Сайты увидят другой отпечаток. Можно заодно стереть всё, что они о вас помнят: вы выйдете со всех сайтов, кроме тех, что в «Не забывать»</small></span><span class="sc sh-face"><button class="btn" data-sh-act="face">Только отпечаток</button><button class="btn" data-sh-act="person">И данные сайтов</button></span></div>
      </div>
      <h4 data-sh>Что не пускать</h4>
      <div data-sh><div class="card" data-sh-noads><div class="srow" data-sh-noads><span class="sl"><b>Блокировка рекламы выключена</b><small>Счётчики, телеметрия и программы записи не загружаются только вместе с ней</small></span><span class="sc"><button class="btn" data-sh-act="ads">Включить</button></span></div></div>
      <div class="card" data-sh-ads>
        ${row('Счётчики и сбор статистики', 'Google Analytics, Яндекс Метрика, пиксели Facebook, TikTok, VK и тысячи других: по ним собирают, что вы открываете на разных сайтах', tg('shield_counters'), 'data-sh-ads data-kw="счётчик аналитика метрика google analytics пиксель facebook tiktok статистика трекер easyprivacy"')}
        ${row('Телеметрия сайтов', 'Отчёты, которые сайты шлют сами себе: что нажали, сколько смотрели, как быстро открылось. Список собран двумя обходами популярных сайтов мира', tg('shield_telemetry'), 'data-sh-ads data-kw="телеметрия отчёты логи события rum sentry datadog clickstream"')}
        ${row('Никаких отчётов вдогонку', 'Не уходит ничего, на что страница не ждёт ответа, даже незнакомое. Изредка сайт не запомнит, где вы остановились', tg('shield_beacons'), 'data-sh-ads data-kw="beacon ping отчёт вдогонку уход со страницы"')}
      </div></div>
      <div class="card" data-sh>
        ${row('Чужие cookie', '<span id="shCkNote"></span>', tg('shield_cookies'), 'data-kw="cookie куки сторонние чужие third-party рекламные сети межсайтовая слежка"')}
        ${row('Не говорить, какую страницу вы читаете', 'Другим сайтам уходит только имя сайта, с которого вы пришли, без адреса страницы и того, что вы на ней искали. Полный адрес отдаёт каждый седьмой популярный сайт', tg('shield_origin'), 'data-kw="referer referrer адрес страницы откуда пришёл чужие сайты реферер"')}
        ${row('Скрывать окошки «Войти через Google»', 'Они выскакивают сами на каждом десятом сайте, показывают ваше имя и сообщают Google, что вы его открыли. Обычная кнопка входа через Google работает', tg('shield_prompts'), 'data-sh-ads data-kw="google one tap вход окошко всплывает аккаунт гугл fedcm"')}
        ${row('Просить не продавать данные', 'Каждый сайт получает сигнал Global Privacy Control. В Калифорнии и ещё нескольких штатах США сайты обязаны его соблюдать, в других местах это просьба', tg('shield_gpc'), 'data-kw="gpc global privacy control не продавать данные do not track dnt"')}
      </div>
      <h4 data-sh>Память сайтов</h4><div class="card" data-sh>
        <div class="srow col" data-kw="cookie куки метки срок жизни год неделя день счётчик _ga узнают снова"><span class="sl"><b>Сколько живут метки слежки</b><small id="shTrailNote"></small></span>${chips(TRAIL, 'data-sh-trail', 'Сколько живут метки слежки')}</div>
        ${row('Забывать сайт после закрытия', 'Закрыли последнюю вкладку сайта, и через полминуты стёрты его cookie, вход и всё, что он сохранил. Ушли с сайта в той же вкладке, сотрётся через десять минут', tg('shield_forget'), 'data-kw="забывать стирать удалять cookie куки данные после закрытия вкладки автоудаление"')}
        <div data-sh-forget-on><div class="srow" data-kw="не забывать исключения помнить вход сайт"><span class="sl"><b>Не забывать</b><small>На этих сайтах вход останется. Добавить сайт можно и щитом в адресной строке</small></span></div>
        <div class="srow" data-kw="не забывать добавить сайт"><span class="inline"><input type="text" id="shKeep" placeholder="example.com" aria-label="Сайт" spellcheck="false" maxlength="2048"><button class="btn primary" data-sh-act="keep">Добавить</button></span></div>
        <div class="ns-list" id="shKept"></div></div>
      </div>
      <h4 data-sh>Кто следит</h4><div class="card" data-sh>
        ${row('Считать, кто следит', 'Сколько запросов каждой компании остановил Bastion. Счёт остаётся на этом компьютере, сайтов в нём нет, окна инкогнито в него не попадают', tg('shield_stats'), 'data-kw="статистика кто следит компании google meta яндекс счёт сколько заблокировано"')}
        <div class="srow col" id="shWatchers" data-kw="статистика кто следит компании список"></div>
      </div>
      <h4 data-sh>Что замечать</h4><div class="card" data-sh>
        <div class="srow col" data-kw="признаки замечать показывать виды слежки отключить признак"><span class="sl"><b>Признаки слежки</b><small id="shKindNote"></small></span><span class="chips" role="group" aria-label="Признаки слежки">${checks(ORDER.map((k) => [k, ...KINDS[k]]), 'data-sh-kind')}</span></div>
        ${row('Точка на щите', 'Оранжевая точка в адресной строке, когда сайт собирает отпечаток или записывает действия', tg('shield_dot'), 'data-kw="точка значок оранжевая предупреждение уведомлять щит"')}
      </div>
      <h4 data-sh>Запись действий</h4><div class="card" data-sh>
        ${row('Не загружать программы записи', '<span id="shRecNote"></span>', tg('shield_recorders'), 'data-kw="запись действий вебвизор метрика hotjar clarity сессия мышь клики логируют"')}
        <div class="srow col" id="shRecRow" data-kw="какие программы записи блокировать метрика вебвизор hotjar clarity heap posthog разрешить"><span class="sl"><b>Какие именно</b><small>С птичкой — не загружается. Снимите её, если сайт без этой программы работает неправильно</small></span><span class="chips" role="group" aria-label="Программы записи" id="shRecs"></span></div>
        ${row('Мешать незнакомым записывать', 'Скрипт, который следит за каждым изменением страницы, перестаёт их получать. Изредка из-за этого сайт не обновляет часть страницы', tg('shield_replay'), 'data-kw="незнакомая запись страницы replay rrweb sentry мешать блокировать"')}
        ${row('Не говорить, что я ушёл', 'Сайт думает, что его вкладка всегда открыта и вы на неё смотрите. Видео и игры не встанут на паузу сами', tg('shield_stay'), 'data-kw="вкладка фокус ушёл переключился visibility неактивна пауза"')}
        ${row('Чужим скриптам — без мыши и клавиш', 'Скрипты других сайтов не слушают мышь и клавиатуру всей страницы. На некоторых сайтах перестанут работать меню и горячие клавиши', tg('shield_deaf'), 'data-kw="мышь клавиатура чужие скрипты сторонние кейлоггер"')}
      </div>
      <h4 data-sh>Что видят сайты</h4><div class="card" data-sh>
        ${row('Часовой пояс', '<span id="shTzNote"></span>', `<select data-bkey="shield_timezone" id="shTz" aria-label="Часовой пояс"><option value="">Настоящий</option><option value="UTC">UTC (по Гринвичу)</option><option value="random">Случайный на каждом сайте</option><optgroup label="Города">${opts(ZONES)}</optgroup><optgroup label="Все пояса">${opts(all.map((z) => [z, z.replace(/_/g, ' ')]))}</optgroup></select>`, 'data-kw="часовой пояс время timezone зона подмена город"')}
        ${row('Язык', 'На каком языке сайты предложат страницу и покажут даты', `<select data-bkey="shield_language" id="shLang" aria-label="Язык"><option value="">Настоящий</option>${opts(LANGS)}</select>`, 'data-kw="язык language accept-language подмена"')}
        <div class="srow col" data-kw="canvas канвас картинка отпечаток fingerprint webgl шум"><span class="sl"><b>Картинки</b><small id="shCanvasNote"></small></span>${chips(CANVAS, 'data-sh-canvas', 'Картинки')}</div>
        <div class="srow col" data-kw="звук audio отпечаток fingerprint шум тишина"><span class="sl"><b>Звук</b><small id="shAudioNote"></small></span>${chips(AUDIO, 'data-sh-audio', 'Звук')}</div>
        <div class="srow col" data-kw="видеокарта процессор память батарея экран железо компьютер webgl отпечаток"><span class="sl"><b>Компьютер</b><small id="shDeviceNote"></small></span>${chips(DEVICE, 'data-sh-device', 'Компьютер')}</div>
        ${[['Видеокарта', 'shield_gpu', GPUS.map((n, i) => [i, n])], ['Ядер процессора', 'shield_cores', CORES.map((n) => [n, n])],
          ['Память', 'shield_memory', MEMORY.map((n) => [n, `${n} ГБ`])], ['Экран', 'shield_screen', SCREENS.map((s) => [s, s.replace('x', '×')])]]
          .map(([name, key, items]) => row(name, key === 'shield_screen' ? 'Если окно Bastion больше, сайты увидят настоящий' : '', `<select data-sh-own="${key}" aria-label="${name}">${opts(items)}</select>`, 'data-sh-mine data-kw="свой компьютер видеокарта ядра процессор память экран разрешение подмена"')).join('')}
        <div class="srow col" data-kw="окно размер экран место letterbox ровный полоски tor разрешение"><span class="sl"><b>Окно</b><small id="shWindowNote"></small></span>${chips(WINDOW, 'data-sh-window', 'Окно')}</div>
        ${ax.windows() ? row('Выглядеть как обычный Edge', 'Движок сам сообщает каждому сайту, что это не браузер Edge, а программа на его основе. Таких людей мало, и по этому вас легко узнать', tg('shield_edge'), 'data-kw="edge webview2 bastion узнают браузер метка обычный"') : ''}
        ${row('Скрыть мелкие приметы', 'Скорость сети, раскладка клавиатуры, место на диске, приложения, точная версия браузера и Windows: сайты получают одинаковые у всех ответы', tg('shield_traits'), 'data-kw="приметы сеть раскладка клавиатура диск место версия браузера инкогнито отпечаток"')}
        ${row('Показывать только обычные шрифты', 'По редким шрифтам узнают компьютер. Сайты видят те, что есть в любой Windows, а страница, которой нужен ваш редкий шрифт, покажет другой', tg('shield_fonts'), 'data-kw="шрифты fonts отпечаток список установленные"')}
        ${row('Скрыть список голосов', 'По установленным голосам для чтения вслух узнают систему. Чтение вслух на сайтах может замолчать', tg('shield_voices'), 'data-kw="голоса voices озвучка чтение вслух"')}
        ${row('Не выдавать IP мимо прокси', 'Пока включён WARP или прокси, звонки на сайтах идут только через их серверы и ваш настоящий адрес не виден. Если звонок не соединяется, выключите защиту для сайта щитом в адресной строке', tg('shield_ip'), 'data-kw="ip адрес айпи webrtc утечка warp прокси vpn звонки"')}
        ${row('Выключить WebRTC', 'Через него сайт может узнать настоящий IP-адрес в обход VPN и прокси. Без него не работают звонки на сайтах', tg('shield_webrtc'), 'data-kw="webrtc ip адрес утечка звонки vpn"')}
      </div>
      <h4 data-sh>Сайты без защиты</h4><div class="card" data-sh>
        ${row('Не защищать на сайтах', 'Если сайт из-за подмены работает неправильно. example.com — это и его поддомены. Добавить сайт можно и щитом в адресной строке', '', 'data-kw="слежка исключения не защищать сайты белый список"')}
        <div class="srow" data-kw="слежка исключения добавить сайт"><span class="inline"><input type="text" id="shIn" placeholder="example.com" aria-label="Сайт" spellcheck="false" maxlength="2048"><button class="btn primary" data-sh-act="add">Добавить</button></span></div>
        <div class="ns-list" id="shSites"></div>
      </div>
      <div class="note" data-sh>${icon('globe')}<span>Изменения подействуют на страницах, открытых или обновлённых после этого. Подмена браузера (User-Agent) — в разделе «Данные». Проверки «вы не робот» и вход в Google всегда видят настоящие данные, иначе они не пускают.</span></div>`;
  }

  // ---------- кто следит ----------
  const num = (n) => Number(n || 0).toLocaleString('ru-RU');
  const word = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);
  const SHOWN = 8;
  let askedAt = -Infinity;
  let everyone = false;
  // Раздел открыт: счёт — свежий, но не чаще раза в пару секунд.
  function askWatchers() {
    if (performance.now() - askedAt < 2000) return;
    askedAt = performance.now();
    ax.send({ cmd: 'shield_watchers' });
  }
  function fillWatchers() {
    const box = $('#shWatchers', sheet);
    if (!box) return;
    box.hidden = !W || (!W.items.length && ax.B.shield_stats === false);
    if (box.hidden) return;
    if (!W.items.length) { box.innerHTML = '<span class="sl"><small>Пока никого: откройте несколько сайтов и загляните сюда снова</small></span>'; return; }
    const pages = Math.max(W.pages, 1);
    const share = (w) => Math.min(100, Math.round(w.pages / pages * 100));
    const since = W.since ? `С ${new Date(W.since * 1000).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}: ` : '';
    // Длина полосы — доля страниц, где компанию остановили.
    const rows = W.items.slice(0, everyone ? undefined : SHOWN).map((w) => {
      const [p, n] = [num(w.pages), num(w.n)];
      return `<li title="${esc(w.name)}: ${p} ${word(w.pages, 'страница', 'страницы', 'страниц')}, ${n} ${word(w.n, 'запрос', 'запроса', 'запросов')}"><b>${esc(w.name)}</b><i><i style="width:${Math.max(1, share(w))}%"></i></i><span>${share(w) || '<1'} %</span></li>`;
    }).join('');
    const more = W.items.length - SHOWN;
    box.innerHTML = `<span class="sl"><b>На какой доле страниц встретились</b><small>${since}открыто ${num(W.pages)} ${word(W.pages, 'страница', 'страницы', 'страниц')}, остановлено ${num(W.blocked)} ${word(W.blocked, 'запрос', 'запроса', 'запросов')}</small></span>
      <ul class="sh-who">${rows}</ul>
      <span class="sh-foot">${more > 0 ? `<button class="btn" data-sh-act="everyone">${everyone ? 'Свернуть' : `Показать ещё ${more}`}</button>` : ''}<button class="btn ghost" data-sh-act="forget">Стереть</button></span>`;
  }
  function onWatchers(m) {
    W = { since: m.since || 0, pages: m.pages || 0, blocked: m.blocked || 0, items: Array.isArray(m.items) ? m.items : [] };
    fillWatchers();
  }

  const audio = () => ax.B.shield_audio || ax.B.shield_canvas;
  const levelOf = () => LEVELS.find((l) => Object.entries(l.set).every(([k, v]) => (k === 'shield_audio' ? audio() : ax.B[k]) === v));
  function syncSheet() {
    if (!$('#shLevel', sheet)) return;
    const B = ax.B;
    const on = enabled();
    sheet.querySelectorAll('[data-sh]').forEach((el) => { el.hidden = !on; });
    const pickOne = (attr, id) => sheet.querySelectorAll(`[${attr}]`).forEach((b) => {
      const mine = b.getAttribute(attr) === id;
      b.classList.toggle('on', mine);
      b.setAttribute('aria-checked', String(mine));
    });
    const level = levelOf();
    pickOne('data-sh-level', level?.id);
    $('#shLevel', sheet).textContent = level ? level.note : 'Свой набор: настройки ниже выбраны по одной';
    // Россыпь галочек: какие включены.
    const pickSome = (attr, on) => sheet.querySelectorAll(`[${attr}]`).forEach((b) => {
      const yes = on(b.getAttribute(attr));
      b.classList.toggle('on', yes);
      b.setAttribute('aria-checked', String(yes));
    });
    pickSome('data-sh-kind', (k) => !ignored().includes(k));
    const off = ignored().length;
    $('#shKindNote', sheet).textContent = off ? `Щит не показывает: ${off} из ${ORDER.length}` : 'Щит показывает всё, что нашёл. Снимите птичку с того, что вам не важно';
    const recs = $('#shRecs', sheet);
    if (recs.childElementCount !== V.recorders.length) recs.innerHTML = checks(V.recorders.map((n) => [n, n]), 'data-sh-rec');
    pickSome('data-sh-rec', (n) => !(B.shield_allowed || []).includes(n));
    $('#shRecRow', sheet).hidden = B.shield_recorders === false || B.adblock === false;
    sheet.querySelectorAll('[data-sh-mine]').forEach((el) => { el.hidden = B.shield_device !== 'custom'; });
    sheet.querySelectorAll('[data-sh-own]').forEach((el) => {
      const v = String(B[el.dataset.shOwn]);
      if (![...el.options].some((o) => o.value === v)) el.add(new Option(v, v));
      if (el.value !== v) el.value = v;
    });
    // Счётчики и телеметрию не пускает блокировщик рекламы: без него эти строки ни при чём.
    sheet.querySelectorAll('[data-sh-noads]').forEach((el) => { el.hidden = B.adblock !== false; });
    sheet.querySelectorAll('[data-sh-ads]').forEach((el) => { el.hidden = B.adblock === false; });
    // На Mac чужие cookie всегда отклоняет сам WebKit: выбирать нечего.
    $('#shCkNote', sheet).closest('.srow').hidden = ax.mac();
    $('#shCkNote', sheet).textContent = `Рекламные сети, встроенные в сайты, не хранят в браузере метку, по которой узнают вас на других. ${ax.windows() ? 'Если на сайте перестал работать вход через другой сайт, добавьте его в исключения ниже. Подействует после перезапуска Bastion' : 'Если где-то перестал работать вход через другой сайт, выключите'}`;
    if (B.shield_stats !== false || W?.items.length) askWatchers();
    fillWatchers();
    pickOne('data-sh-window', B.shield_window);
    $('#shWindowNote', sheet).textContent = (WINDOW.find((c) => c.id === B.shield_window) || WINDOW[1]).note;
    pickOne('data-sh-trail', B.shield_trail);
    $('#shTrailNote', sheet).textContent = (TRAIL.find((c) => c.id === B.shield_trail) || TRAIL[1]).note;
    $('[data-sh-forget-on]', sheet).hidden = !B.shield_forget;
    $('#shKept', sheet).innerHTML = V.remember.map((s) => `<div class="srow"><span class="sl"><b>${esc(s)}</b></span>
      <span class="sc"><button class="ib sm" data-sh-unkeep="${esc(s)}" title="Снова забывать">${icon('x')}</button></span></div>`).join('');
    pickOne('data-sh-canvas', B.shield_canvas);
    pickOne('data-sh-audio', audio());
    $('#shAudioNote', sheet).textContent = (AUDIO.find((c) => c.id === audio()) || AUDIO[0]).note;
    pickOne('data-sh-device', B.shield_device);
    $('#shCanvasNote', sheet).textContent = (CANVAS.find((c) => c.id === B.shield_canvas) || CANVAS[0]).note;
    $('#shDeviceNote', sheet).textContent = (DEVICE.find((c) => c.id === B.shield_device) || DEVICE[0]).note;
    $('#shRecNote', sheet).textContent = B.adblock === false
      ? 'Работает вместе с блокировкой рекламы, сейчас она выключена (раздел «Безопасность»)'
      : 'Яндекс Вебвизор (вместе с Метрикой), Hotjar, Microsoft Clarity и другие записывают движения мыши, щелчки и набранное. С этой настройкой они не загружаются';
    const z = B.shield_timezone;
    let time = '';
    try { time = new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit', ...(z && z !== 'random' ? { timeZone: z } : !z && V.tor ? { timeZone: 'UTC' } : {}) }); } catch { /* пояса нет в этом движке */ }
    $('#shTzNote', sheet).textContent = z === 'random' ? 'На каждом сайте свой пояс. Время в письмах и календарях будет чужим'
      : z ? `Для сайтов сейчас ${time}. Время в письмах и календарях будет таким же`
      : V.tor ? `Включён Tor: сайты видят UTC, сейчас ${time}` : `Сайты видят ваш пояс, сейчас ${time}`;
    // Выбранного пояса или языка нет в списке — показать и его.
    for (const [id, v] of [['shTz', z], ['shLang', B.shield_language]]) {
      const el = $('#' + id, sheet);
      if (v && ![...el.options].some((o) => o.value === v)) el.add(new Option(v, v));
      if (el.value !== v) el.value = v;
    }
    $('#shSites', sheet).innerHTML = V.sites.map((s) => `<div class="srow"><span class="sl"><b>${esc(s)}</b></span>
      <span class="sc"><button class="ib sm" data-sh-forget="${esc(s)}" title="Снова защищать">${icon('x')}</button></span></div>`).join('');
  }

  const calm = (b) => { b.classList.remove('sure'); b.textContent = 'И данные сайтов'; };
  const save = (set) => { Object.assign(ax.B, set); ax.saveSettings(); ax.refresh(); };
  const flip = (list, name) => (list.includes(name) ? list.filter((n) => n !== name) : [...list, name]);
  const addSite = () => {
    const input = $('#shIn', sheet);
    const v = (input?.value || '').trim();
    if (!v) return;
    ax.send({ cmd: 'shield_allow', site: v });
    input.value = '';
  };
  const keepSite = () => {
    const input = $('#shKeep', sheet);
    const v = (input?.value || '').trim();
    if (!v) return;
    ax.send({ cmd: 'shield_remember', site: v, on: true });
    input.value = '';
  };
  // Уровень «Невидимка» включает и «Забывать»; уходя с него, вернём как было. На других
  // уровнях это отдельный выбор человека, и его не трогаем.
  const pickLevel = (id) => {
    const set = LEVELS.find((l) => l.id === id).set;
    save(levelOf()?.id === 'ghost' && id !== 'ghost' ? { ...set, shield_forget: false } : set);
  };
  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    const sure = $('[data-sh-act="person"].sure', sheet);
    if (sure && sure !== b) calm(sure);
    if (!b) return;
    const d = b.dataset;
    if (d.shForget) ax.send({ cmd: 'shield_forget', site: d.shForget });
    else if (d.shAct === 'add') addSite();
    else if (d.shUnkeep) ax.send({ cmd: 'shield_remember', site: d.shUnkeep, on: false });
    else if (d.shAct === 'keep') keepSite();
    else if (d.shAct === 'face') ax.send({ cmd: 'shield_new_face', data: false });
    else if (d.shAct === 'person') {
      // Выйти со всех сайтов по случайному щелчку было бы обидно: спрашиваем ещё раз.
      if (!b.classList.contains('sure')) { b.classList.add('sure'); b.textContent = 'Точно? Вы выйдете с сайтов'; return; }
      calm(b);
      ax.send({ cmd: 'shield_new_face', data: true });
    }
    else if (d.shWindow) save({ shield_window: d.shWindow });
    else if (d.shTrail) save({ shield_trail: d.shTrail });
    else if (d.shAct === 'ads') save({ adblock: true });
    else if (d.shAct === 'everyone') { everyone = !everyone; fillWatchers(); }
    else if (d.shAct === 'forget') { everyone = false; ax.send({ cmd: 'shield_watchers', clear: true }); }
    else if (d.shLevel) pickLevel(d.shLevel);
    else if (d.shKind) save({ shield_ignore: flip(ignored(), d.shKind) });
    else if (d.shRec) save({ shield_allowed: flip(ax.B.shield_allowed || [], d.shRec) });
    else if (d.shAudio) save({ shield_audio: d.shAudio });
    // Звук без своего выбора шёл за картинками: закрепляем его, чтобы он не поменялся.
    else if (d.shCanvas) save({ shield_audio: audio(), shield_canvas: d.shCanvas });
    else if (d.shDevice) save({ shield_device: d.shDevice });
  });
  sheet.addEventListener('change', (e) => {
    const key = e.target.dataset?.shOwn;
    if (key) save({ [key]: key === 'shield_screen' ? e.target.value : Number(e.target.value) });
  });
  sheet.addEventListener('keydown', (e) => {
    if (e.target.id === 'shIn' && e.key === 'Enter') { e.preventDefault(); addSite(); }
    if (e.target.id === 'shKeep' && e.key === 'Enter') { e.preventDefault(); keepSite(); }
  });

  function onState(m) {
    V = { sites: Array.isArray(m.sites) ? m.sites : [], tor: !!m.tor, recorders: Array.isArray(m.recorders) ? m.recorders : [], remember: Array.isArray(m.remember) ? m.remember : [] };
    syncSheet();
  }

  // Чьи запросы остановлены на странице: «Google, Яндекс и ещё 3».
  function whoLine(t) {
    const names = Array.isArray(t?.who) ? t.who.slice(0, 3).map((w) => w.name) : [];
    const more = Number(t?.who_all || 0) - names.length;
    return names.length ? names.join(', ') + (more > 0 ? ` и ещё ${more}` : '') : '';
  }

  return { enabled, alarming, whoLine, faceHtml, keep, cardHtml, sectionHtml, syncSheet, onState, onWatchers };
}
