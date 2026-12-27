'use strict';
// Защита от слежки: раздел настроек «Слежка» и список замеченного для окошка щита
// (само окошко — ui/adblock.js). Замечает и подменяет скрипт в странице
// (src/tabs/shield.js), сюда приходят исключения (shield) и замеченное (watched).

function createShield(ax) {
  const $ = (s, r = document) => r.querySelector(s);
  const { esc } = ax;
  const sheet = $('#sheet');
  let V = { sites: [], tor: false, recorders: [] };

  // ---------- выбор ----------
  // Готовые наборы: что поменять. Остальные настройки раздела набор не трогает.
  const LEVELS = [
    { id: 'watch', name: 'Только замечать', note: 'Сайты видят настоящие данные, Bastion показывает, кто что спросил',
      set: { shield_timezone: '', shield_canvas: 'default', shield_audio: 'default', shield_device: 'default', shield_webrtc: false, shield_stay: false, shield_deaf: false, shield_replay: false, shield_voices: false } },
    { id: 'spoof', name: 'Подменять', note: 'Отпечаток картинок и звука свой на каждом сайте, компьютер — как у большинства. Почти ничего не ломает',
      set: { shield_timezone: '', shield_canvas: 'noise', shield_audio: 'noise', shield_device: 'common', shield_webrtc: false, shield_stay: false, shield_deaf: false, shield_replay: false, shield_voices: false } },
    { id: 'max', name: 'Максимум', note: 'Ещё и пояс UTC, без WebRTC, без списка голосов, без записи страницы и без слежки за уходом со вкладки. Не работают звонки на сайтах, время на них — по Гринвичу',
      set: { shield_timezone: 'UTC', shield_canvas: 'noise', shield_audio: 'noise', shield_device: 'common', shield_webrtc: true, shield_stay: true, shield_deaf: false, shield_replay: true, shield_voices: true } },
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
    fonts: ['Список шрифтов', ''],
    timezone: ['Часовой пояс', ''],
    device: ['Процессор и память', ''],
    battery: ['Заряд батареи', ''],
    screen: ['Размеры экрана', ''],
    lang: ['Языки', ''],
    voices: ['Список голосов', 'Какие голоса для чтения вслух установлены'],
    media: ['Камеры и микрофоны', 'Сколько их, без доступа к ним'],
    browser: ['Точная версия браузера', 'Ещё версия Windows и модель устройства'],
    rtc: ['WebRTC', 'Может узнать настоящий IP-адрес'],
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
      const tag = kind === 'record' ? (hid ? 'не загружена' : 'работает') : kind === 'actions' || kind === 'replay' ? (hid ? 'закрыто' : 'видит') : kind === 'voices' && hid ? 'скрыто' : hid ? 'подменено' : 'видит';
      return `<div class="sh-row" title="${esc(hint)}"><span class="sh-t"><b>${name}</b><small>${esc(who)}</small></span><span class="sh-tag${hid ? ' ok' : ''}">${tag}</span></div>`;
    }).join('') : '';
    return `<div class="sh-head">${icon('eyeOff')}<b>${head}</b></div>${rows ? `<div class="sh-list">${rows}</div>` : ''}
      <label class="trp-row ab-row"><span class="pm-name"><span>Защищать от слежки на ${esc(host)}</span></span><input type="checkbox" class="tg" id="shSite"${on ? ' checked' : ''}></label>`;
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
        ${row('Скрыть список голосов', 'По установленным голосам для чтения вслух узнают систему. Чтение вслух на сайтах может замолчать', tg('shield_voices'), 'data-kw="голоса voices озвучка чтение вслух"')}
        ${row('Выключить WebRTC', 'Через него сайт может узнать настоящий IP-адрес в обход VPN и прокси. Без него не работают звонки на сайтах', tg('shield_webrtc'), 'data-kw="webrtc ip адрес утечка звонки vpn"')}
      </div>
      <h4 data-sh>Сайты без защиты</h4><div class="card" data-sh>
        ${row('Не защищать на сайтах', 'Если сайт из-за подмены работает неправильно. example.com — это и его поддомены. Добавить сайт можно и щитом в адресной строке', '', 'data-kw="слежка исключения не защищать сайты белый список"')}
        <div class="srow" data-kw="слежка исключения добавить сайт"><span class="inline"><input type="text" id="shIn" placeholder="example.com" aria-label="Сайт" spellcheck="false" maxlength="2048"><button class="btn primary" data-sh-act="add">Добавить</button></span></div>
        <div class="ns-list" id="shSites"></div>
      </div>
      <div class="note" data-sh>${icon('globe')}<span>Изменения подействуют на страницах, открытых или обновлённых после этого. Подмена браузера (User-Agent) — в разделе «Данные». Проверки «вы не робот» и вход в Google всегда видят настоящие данные, иначе они не пускают.</span></div>`;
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

  const save = (set) => { Object.assign(ax.B, set); ax.saveSettings(); ax.refresh(); };
  const flip = (list, name) => (list.includes(name) ? list.filter((n) => n !== name) : [...list, name]);
  const addSite = () => {
    const input = $('#shIn', sheet);
    const v = (input?.value || '').trim();
    if (!v) return;
    ax.send({ cmd: 'shield_allow', site: v });
    input.value = '';
  };
  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.shForget) ax.send({ cmd: 'shield_forget', site: d.shForget });
    else if (d.shAct === 'add') addSite();
    else if (d.shLevel) save(LEVELS.find((l) => l.id === d.shLevel).set);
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
  });

  function onState(m) {
    V = { sites: Array.isArray(m.sites) ? m.sites : [], tor: !!m.tor, recorders: Array.isArray(m.recorders) ? m.recorders : [] };
    syncSheet();
  }

  return { enabled, alarming, cardHtml, sectionHtml, syncSheet, onState };
}
