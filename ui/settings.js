'use strict';
// Меню настроек (полноэкранный лист) и экран первого запуска.
// Вся логика темы живёт в app.js: сюда передаётся объект `ax` с доступом к ней.

// ---------- поисковые системы (те же, что в src/tabs/omnibox.rs) ----------
const SEARCH_ENGINES = [
  { id: 'duckduckgo', name: 'DuckDuckGo', note: 'Без слежки и персональной выдачи' },
  { id: 'google', name: 'Google', note: 'Самая полная выдача, но с персональной подборкой' },
  { id: 'yandex', name: 'Яндекс', note: 'Лучше всех ищет по рунету' },
  { id: 'bing', name: 'Bing', note: 'Поиск Microsoft' },
  { id: 'brave', name: 'Brave Search', note: 'Собственный индекс, без слежки' },
  { id: 'startpage', name: 'Startpage', note: 'Выдача Google без слежки' },
  { id: 'ecosia', name: 'Ecosia', note: 'На доход от рекламы сажают деревья' },
  { id: 'custom', name: 'Свой адрес', note: 'Адрес страницы результатов, %s — место запроса' },
];

// ---------- подмена для сайтов (те же, что в src/tabs/identity.rs) ----------
const AGENTS = [
  { id: 'default', name: 'Как есть', note: 'Сайты видят настоящий Bastion' },
  { id: 'chrome', name: 'Chrome', note: 'Google Chrome на Windows — самый частый браузер' },
  { id: 'firefox', name: 'Firefox', note: 'Firefox на Windows' },
  { id: 'safari', name: 'Safari', note: 'Safari на Mac' },
  { id: 'android', name: 'Android', note: 'Chrome на телефоне: сайты покажут мобильную версию' },
  { id: 'iphone', name: 'iPhone', note: 'Safari на iPhone: сайты покажут мобильную версию' },
  { id: 'custom', name: 'Свой', note: 'Любая строка латиницей, до 512 знаков' },
];
const REFERERS = [
  { id: 'default', name: 'Как есть', note: 'Как в Chrome: другим сайтам — только адрес сайта, без страницы' },
  { id: 'off', name: 'Не отправлять', note: 'Другие сайты не узнают, откуда вы пришли. Внутри одного сайта всё как обычно: иначе с некоторых не скачать файл' },
  { id: 'site', name: 'С того же сайта', note: 'Каждый сайт думает, что вы пришли с него самого. Выручает, когда картинка или файл не открываются по прямой ссылке' },
  { id: 'custom', name: 'Свой адрес', note: 'Все запросы будто идут с этого адреса' },
];

// ---------- статус в Discord (как Show в src/discord.rs) ----------
const DISCORD_SHOW = [
  { id: 'app', name: 'Только Bastion', note: 'Видно, что открыт Bastion, и ничего больше' },
  { id: 'site', name: 'Сайт', note: 'Например, youtube.com — без адреса страницы. Пока включён Tor, сайты не показываются' },
  { id: 'page', name: 'Страница и сайт', note: 'Заголовок открытой страницы и сайт. Заголовки бывают личными: тема письма, имя собеседника. Пока включён Tor, не показываются' },
  { id: 'text', name: 'Свой текст', note: 'Одна и та же строка, что бы ни было открыто' },
];
// Свой User-Agent: печатная латиница до 512 знаков (как valid_agent в Rust).
const agentOk = (v) => !!v && v.length <= 512 && /^[\x20-\x7e]+$/.test(v);
// Свой Referer: адрес http(s), без схемы — https:// (как clean_referer в Rust).
function refererOk(v) {
  v = String(v || '').trim();
  if (!v || v.length > 2048) return false;
  try { const u = new URL(v.includes('://') ? v : `https://${v}`); return /^https?:$/.test(u.protocol) && !!u.hostname; } catch { return false; }
}

// ---------- файлы к «Сообщить о проблеме» (как в src/reports/files.rs) ----------
const BUG_MAX_FILES = 10;
const BUG_MAX_MB = 50;
const BUG_SLOTS = 64;
const BUG_CHUNK = 176 * 1024;
const BUG_ACCEPT = 'image/png,image/jpeg,image/gif,image/webp,image/avif,video/*,.mkv,.mov,.3gp,text/plain,.txt,.log,.json,.md,.csv';

// ---------- сайты, которые не усыпляем (как в src/tabs/sleep.rs) ----------
const MAX_SLEEP_SITES = 200;
// Что браузер отправляет сам и как это выключить (её же показывает приветствие).
const PRIVACY_URL = 'https://github.com/whoamidevs/bastion-browser/blob/main/PRIVACY.md';
// Страница донатов автора. Обычная ссылка: открывается во вкладке только по нажатию (ей пользуется и update.js).
const LICENSE_URL = 'https://github.com/whoamidevs/bastion-browser/blob/main/LICENSE';
// Сайт для списка «не усыплять» (как sleep::site в Rust): https://www.YouTube.com/watch → youtube.com.
// Без схемы — тоже адрес, «*.» в начале — то же, что без него; одно слово (кроме localhost) — не сайт.
function sleepSite(v) {
  let s = String(v || '').trim().toLowerCase();
  if (!s || s.length > 2048 || /\s/.test(s)) return null;
  s = s.replace(/^(\*\.)+/, '').replace(/^\.+/, '');
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//.test(s) ? s : `https://${s}`); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || !u.hostname) return null;
  let h = u.hostname;
  if (h.startsWith('[') || /^\d+(\.\d+){3}$/.test(h)) return h;
  h = h.replace(/\.$/, '');
  const label = /^[a-z0-9_-]{1,63}$/;
  if (h.length > 253 || !(h.includes('.') || h === 'localhost') || !h.split('.').every((l) => label.test(l))) return null;
  // www.com — сайт, а не «все сайты в .com».
  return h.startsWith('www.') && h.slice(4).includes('.') ? h.slice(4) : h;
}
// Программа для списков игрового режима (как game::app в Rust): «C:\\Games\\CS2.exe» и «cs2» → cs2.exe.
function gameExe(v) {
  const s = String(v || '').trim().replace(/^"+|"+$/g, '').split(/[\\/]/).pop().trim().toLowerCase();
  const stem = s.replace(/\.exe$/, '').trimEnd();
  return !stem || [...stem].length > 100 || /[<>:"|?*\u0000-\u001f]/.test(stem) ? null : `${stem}.exe`;
}
const MAX_GAME_APPS = 100;
const sleepSites = (b) => (Array.isArray(b?.no_sleep_sites) ? b.no_sleep_sites : []);

// Свой адрес: http(s), с %s, и запрос не может поменять сайт (как valid_template в Rust).
function searchTemplateOk(t) {
  t = String(t || '').trim();
  if (!t.includes('%s') || t.length > 1024) return false;
  const host = (fill) => {
    try { const u = new URL(t.replaceAll('%s', fill)); return /^https?:$/.test(u.protocol) ? u.hostname : null; } catch { return null; }
  };
  const a = host('a');
  return !!a && a === host('b');
}

// Как называть выбранную систему в подписях: «Запрос уходит в …».
function searchEngineName(b) {
  if (b?.search_engine === 'custom' && searchTemplateOk(b.search_custom)) {
    return new URL(b.search_custom.trim().replaceAll('%s', 'q')).hostname.replace(/^www\./, '');
  }
  return (SEARCH_ENGINES.find((e) => e.id === b?.search_engine) || SEARCH_ENGINES[0]).name;
}

// Запрос со страницы результатов любой системы или своего адреса (как search_query в Rust).
function searchQueryOf(href, custom) {
  let u;
  try { u = new URL(href); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.replace(/^www\./, '');
  const search = u.pathname.replace(/\/+$/, '') === '/search';
  const p = (k) => u.searchParams.get(k);
  const clean = (q) => (q && q.trim()) || null;
  const domain = (d) => host === d || host.endsWith('.' + d);
  const brand = (b) => new RegExp(`^${b}\\.[a-z]+(\\.[a-z]+)?$`).test(host) && host.length - b.length <= 7;
  if (domain('duckduckgo.com')) return clean(p('q'));
  if (search && brand('google')) return p('udm') === '50' ? null : clean(p('q'));
  if (search && (brand('yandex') || host === 'ya.ru')) return clean(p('text'));
  if (search && (domain('bing.com') || domain('ecosia.org') || host === 'search.brave.com')) return clean(p('q'));
  if (domain('startpage.com') && (search || /^\/(sp\/search|do\/d?search)$/.test(u.pathname))) return clean(p('query') || p('q'));
  if (!searchTemplateOk(custom)) return null;
  const MARK = 'bastionquerymark';
  const t = new URL(String(custom).trim().replaceAll('%s', MARK));
  if (t.hostname !== u.hostname) return null;
  const cut = (s, tpl) => {
    const i = tpl.indexOf(MARK);
    const pre = tpl.slice(0, i), post = tpl.slice(i + MARK.length);
    return s.length >= pre.length + post.length && s.startsWith(pre) && s.endsWith(post) ? s.slice(pre.length, s.length - post.length) : null;
  };
  for (const [k, v] of t.searchParams) {
    if (v.includes(MARK)) return t.pathname === u.pathname && p(k) != null ? clean(cut(p(k), v)) : null;
  }
  if (!t.pathname.includes(MARK)) return null;
  const mid = cut(u.pathname, t.pathname);
  try { return mid == null ? null : clean(decodeURIComponent(mid)); } catch { return null; }
}

function createPanels(ax) {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const { esc } = ax;

  const SECTIONS = [
    { id: 'helper', icon: 'chat', title: 'Помощник', desc: 'Скажите своими словами — найду и поменяю настройку.' },
    { id: 'features', icon: 'spark', title: 'Функции', desc: 'Что включено и чьи кнопки есть на панели.' },
    { id: 'look', icon: 'palette', title: 'Внешний вид', desc: 'Тема, цвета и шрифт. Всё меняется сразу.' },
    { id: 'layout', icon: 'layout', title: 'Раскладка', desc: 'Где живут вкладки и сколько воздуха вокруг.' },
    { id: 'search', icon: 'sparkles', title: 'Поиск и ИИ', desc: 'Поисковая система и Google AI Mode.' },
    { id: 'translate', icon: 'translate', title: 'Перевод', desc: 'Страницы на других языках — в пару кликов.' },
    { id: 'webapps', icon: 'sideApps', title: 'Мини-приложения', desc: 'Telegram, музыка или любой сайт рядом со страницей.' },
    { id: 'memory', icon: 'cpu', title: 'Память', desc: 'Сколько берёт каждая функция и когда вкладки засыпают.' },
    { id: 'passwords', icon: 'key', title: 'Пароли', desc: 'Локальные зашифрованные контейнеры, мастер-пароль и автозаполнение без сервера.' },
    { id: 'data', icon: 'database', title: 'Данные', desc: 'Закладки и история из Chrome, Edge, Firefox и других браузеров.' },
    { id: 'proxy', icon: 'net', title: 'Tor, WARP и прокси', desc: 'Вкладки и панель ИИ — через сеть Tor, Cloudflare WARP или свой прокси. Включается здесь или щитом на панели.' },
    { id: 'extensions', icon: 'puzzle', title: 'Расширения', desc: 'Свои расширения Bastion и расширения из магазинов Chrome и Firefox.' },
    { id: 'shield', icon: 'eyeOff', title: 'Слежка', desc: 'Что сайты узнают о вас и компьютере, кто записывает действия и чем это подменить.' },
    { id: 'security', icon: 'shield', title: 'Безопасность', desc: 'Блокировка рекламы и что сайтам можно: микрофон, камера, место, уведомления и запуск приложений.' },
    { id: 'system', icon: 'monitor', title: 'Система', desc: 'Установка, обновления и браузер по умолчанию.' },
    { id: 'keys', icon: 'keyboard', title: 'Клавиши', desc: 'Привычные сочетания плюс пара своих.' },
  ];
  const LAYOUTS = [
    { v: 'one', name: 'Одна строка', note: 'Вкладки и адрес рядом. Максимум места.' },
    { v: 'two', name: 'Две строки', note: 'Классика: вкладки сверху, адрес под ними.' },
    { v: 'side', name: 'Сбоку', note: 'Вертикальные вкладки слева.' },
  ];
  const KEYS = [
    ['Ctrl T', 'Новая вкладка'], ['Ctrl W', 'Закрыть вкладку'], ['Ctrl Shift T', 'Вернуть закрытую'],
    ['Ctrl Tab', 'Следующая вкладка'], ['Ctrl 1…9', 'Вкладка по номеру'], ['Ctrl Alt ← →', 'Соседнее рабочее пространство'], ['Ctrl Shift E', 'Обзор вкладок (клавиши меняются в «Раскладке»)'], ['Ctrl L', 'Адресная строка'], ['Ctrl Shift A', 'Быстрый поиск: вкладки, закладки, история и настройки'],
    ['Ctrl K', 'Панель ИИ'], ['Ctrl Enter', 'Спросить ИИ из адресной строки'], ['Alt Enter', 'Открыть в новой вкладке'],
    ['Ctrl D', 'Закладка'], ['Ctrl H', 'История'], ['Ctrl J', 'Загрузки'], ['Ctrl F', 'Найти на странице'], ['F5', 'Обновить'], ['Alt ← →', 'Назад, вперёд'], ['Ctrl ,', 'Настройки'],
    ['Ctrl Shift R', 'Обновить без кэша'], ['Ctrl + −', 'Масштаб'], ['Ctrl 0', 'Обычный масштаб'], ['Ctrl M', 'Выключить звук вкладки'],
    ['Колесо', 'Громкость вкладки — над её значком звука'],
    ['Ctrl P', 'Печать'], ['Ctrl U', 'Исходный код страницы'], ['F12', 'Инструменты разработчика'],
    ['Shift Esc', 'Диспетчер задач: сколько памяти у каждой вкладки'],
  ];

  const EXT_TABS = [['bastion', 'От Bastion'], ['installed', 'Установленные'], ['stores', 'Другие магазины']];
  const sheet = $('#sheet');
  // Расширения самого Bastion с GitHub (ui/extstore.js).
  const gallery = createExtStore(ax, { sheet, request: (m) => requestExtensions(m) });
  const onb = $('#onb');
  let built = false;
  let section = 'helper';
  // Помощник: вопрос обычными словами — ответ с самой настройкой (ui/helper.js).
  // Функции одной галкой: раздел «Функции» и шаг приветствия (ui/features.js).
  const feat = createFeatures(ax);
  const helper = createHelper(ax, { sheet, sections: SECTIONS, show: (id) => show(id), open: (id) => ax.openSettings(id), sync: () => sync() });
  // Сколько памяти берёт каждая функция: подписи в строках и список в «Памяти» (ui/memcost.js).
  const mem = createMemCost(ax, { sheet, jump: (el) => helper.showRow(el, show) });
  // Строка помощника в панели ИИ: ответы — копии строк листа, поэтому лист строится сразу.
  function helperPanel(box, opt) {
    if (!built) build();
    return helper.mount(box, opt);
  }
  // Быстрый поиск (ui/quick.js): подходящие строки листа, с пустым запросом — главные разделы.
  function quick(q, limit) {
    if (!built) build();
    return helper.quick(q, limit);
  }
  // Перенос из браузеров: какой идёт сейчас и чем закончился каждый.
  let importState = { busy: '', res: {} };
  let onbPick = '';
  // Значок браузера — буква, без чужих логотипов.
  const MARK = { chrome: 'C', edge: 'E', yandex: 'Я', opera: 'O', opera_gx: 'GX', brave: 'B', vivaldi: 'V', chromium: 'C', firefox: 'F', zen: 'Z' };

  // ---------- общие кусочки разметки ----------
  const kbd = (combo) => combo.split(' ').map((k) => `<kbd>${esc(k)}</kbd>`).join('');
  const toggle = (attr, key) => `<input type="checkbox" class="tg" ${attr}="${key}">`;
  const row = (title, note, control, extra = '') =>
    `<div class="srow" ${extra}><span class="sl"><b>${title}</b>${note ? `<small>${note}</small>` : ''}</span><span class="sc">${control}</span></div>`;
  // Ползунок с пузырьком значения над бегунком: виден, пока тянешь, при наведении и фокусе.
  const range = (attrs) => `<span class="rng"><input type="range" ${attrs}><output class="bub" aria-hidden="true"></output></span>`;
  const engineChips = () => `<span class="chips" role="radiogroup" aria-label="Поисковая система">${SEARCH_ENGINES.map((e) =>
    `<button class="chip" role="radio" data-engine="${e.id}">${icon('check')}<span>${e.name}</span></button>`).join('')}</span>`;
  const pickChips = (list, attr, label) => `<span class="chips" role="radiogroup" aria-label="${label}">${list.map((e) =>
    `<button class="chip" role="radio" ${attr}="${e.id}">${icon('check')}<span>${e.name}</span></button>`).join('')}</span>`;
  // «Фоновых вкладок в памяти»: 1–30, последний шаг ползунка — без ограничения (в настройках 0).
  const LIVE_MAX = 30;
  const liveToRange = (n) => (+n > 0 ? Math.min(+n, LIVE_MAX) : LIVE_MAX + 1);
  const rangeToLive = (v) => (v > LIVE_MAX ? 0 : v);
  // Что показывает пузырёк над ползунком.
  const BUBBLE = {
    hue: (v) => `${v}°`,
    tint: (v) => `${Math.round((v / 0.06) * 100)}%`,
    fontSize: (v) => `${v} px`,
    radius: (v) => `${v} px`,
    gap: (v) => `${v} px`,
    speed: (v) => (v ? `×${v}` : 'выкл'),
    aiWidth: (v) => `${v} px`,
    live_tabs: (v) => (v > LIVE_MAX ? 'без ограничения' : `${v} ${plural(v, 'вкладка', 'вкладки', 'вкладок')}`),
    sleep_minutes: (v) => (v ? `${v} мин` : 'никогда'),
    bgAngle: (v) => `${v}°`,
    bgDim: (v) => `${Math.round(v * 100)}%`,
    glass: (v) => `${Math.round(v * 100)}%`,
    glassBlur: (v) => `${v} px`,
    depth: (v) => (v ? `${Math.round(v * 100)}%` : 'плоско'),
  };
  // Свой цвет части интерфейса: кружок с выбором цвета и крестик «как в теме» (`none`).
  const colorPick = (key, label, none = 'Как в теме') => `<span class="cpick" data-cpick="${key}"><small class="cp-auto">${none}</small>
    <label class="cp" title="${label}"><input type="color" data-key="${key}" aria-label="${label}"></label>
    <button class="ib sm cp-x" data-act="col-clear" data-k="${key}" title="${none}" aria-label="${label}: ${none.toLowerCase()}">${icon('x')}</button></span>`;
  // «Свой адрес» нажат, но годного шаблона ещё нет: поле открыто, система прежняя.
  let customOpen = false;
  // Крупные карточки — для первого запуска: там только первые шесть тем, иначе шаг не влезет в окно.
  const presetCards = (big) => Object.entries(ax.PRESETS).slice(0, big ? 6 : undefined).map(([k, p]) =>
    `<button class="preset${big ? ' big' : ''}" data-preset="${k}" data-mode="${p.mode}" data-oled="${p.oled}" style="--h:${p.hue};--c:${p.tint};--acc:${p.accent}">
      <span class="pv"><i class="a"><b></b><b></b><b></b></i><i class="b"><b></b><b></b></i><i class="c"></i></span>
      <span class="pn">${p.name}<i class="ok">${icon('check')}</i></span></button>`).join('');
  const seg3 = (key, opts) => `<span class="seg" data-key="${key}">${opts.map(([v, t]) => `<button data-v="${v}">${t}</button>`).join('')}</span>`;
  const layoutCards = () => LAYOUTS.map((l) =>
    `<button class="lcard" data-layout-pick="${l.v}"><span class="lmini" data-l="${l.v}"><i class="t"></i><i class="s"></i><i class="p"></i></span>
      <span class="ln"><b>${l.name}</b><small>${l.note}</small></span></button>`).join('');
  const swatches = () => ax.ACCENTS.map((c) => `<button class="sw" data-accent="${c}" style="--sw:${c}" title="${c}"></button>`).join('') +
    '<label class="sw own" title="Свой цвет"><input type="color" data-key="accent"></label>';
  const preview = () => `<div class="pvw" id="pvw"><div class="pvw-bar"><i class="pvw-nav"></i><span class="pvw-tabs"><i class="on"></i><i></i><i></i></span><i class="pvw-omni"></i><i class="pvw-dot"></i></div>
    <div class="pvw-main"><i class="pvw-side"><b></b><b></b><b></b></i><i class="pvw-page"><b></b><b></b><b></b><b></b></i><i class="pvw-ai"><b></b><b></b></i></div></div>`;

  // Макет окна для «Где панель»: панель хватают и тянут к верхнему или нижнему краю.
  const barPreview = () => `<span class="bpos" id="bpos" data-bar="top"><i class="bpos-zone t"></i><i class="bpos-zone b"></i>
    <i class="bpos-page"><b></b><b></b><b></b></i>
    <span class="bpos-bar" role="button" tabindex="0" aria-label="Панель. Потяните вверх или вниз, стрелки и Enter тоже переносят"><i class="n"></i><i class="tb on"></i><i class="tb"></i><i class="o"></i><i class="d"></i></span></span>`;

  // ---------- лист настроек ----------
  function build() {
    const S = {
      look: `
        ${preview()}
        <h4>Темы</h4><div class="presets">${presetCards(false)}</div>
        <h4>Цвет</h4><div class="card">
          ${row('Режим', 'Авто — как в системе', '<span class="seg" data-key="mode"><button data-v="dark">Тёмный</button><button data-v="light">Светлый</button><button data-v="system">Авто</button></span>')}
          ${row('Акцент', 'Кнопки, ссылки, выделение', `<span class="swatches">${swatches()}</span>`)}
          ${row('Оттенок фона', '', range('class="hue" min="0" max="360" step="1" data-key="hue"'))}
          ${row('Насыщенность фона', '0 — чистый серый', range('min="0" max="0.06" step="0.002" data-key="tint"'))}
          ${row('Чистый чёрный', 'Для OLED-экранов', toggle('data-key', 'oled'))}
        </div>
        <h4>Фон окна</h4><div class="card">
          <div class="srow col" data-kw="фон обои картинка изображение градиент wallpaper background фото"><span class="sl"><b>Фон</b><small>Виден за вкладками и адресной строкой, в отступах вокруг страницы и на новой вкладке. Сами сайты он не меняет</small></span>
            <span class="seg" data-key="bgKind"><button data-v="theme">Как в теме</button><button data-v="scene">Галерея</button><button data-v="live">Живые</button><button data-v="video">Видео</button><button data-v="color">Цвет</button><button data-v="gradient">Градиент</button><button data-v="image">Картинка</button></span></div>
          <div class="srow col" data-show="bgKind=scene" data-kw="галерея фоны обои пейзажи космос градиенты узоры"><div class="bgs" id="bgScenes"></div></div>
          <div class="srow col" data-show="bgKind=live" data-kw="живые обои анимация анимированный фон движется снег дождь сияние"><div class="bgs" id="bgLives"></div></div>
          ${row('Своё видео', 'MP4 или WebM до 200 МБ, играет без звука и по кругу. Лежит в профиле Bastion, в сеть не уходит', `<span class="wp"><span class="wp-thumb" id="wvThumb"></span><button class="btn" data-act="wv-pick" id="wvPick">Выбрать…</button><button class="ib sm" data-act="wv-clear" id="wvClear" title="Убрать видео" aria-label="Убрать видео">${icon('trash')}</button><input type="file" id="wvFile" hidden accept="video/mp4,video/webm,video/quicktime,.mp4,.m4v,.mov,.webm"></span>`, 'data-show="bgKind=video" data-kw="живые обои видео ролик mp4 webm"')}
          ${row('Скорость обоев', '', `${range('min="0.25" max="2" step="0.25" data-key="liveSpeed"')}<output data-out="liveSpeed"></output>`, 'data-show="bgKind=live|video" data-kw="живые обои скорость анимация"')}
          ${row('Плавность обоев', '«Экономно» меньше нагружает видеокарту, «Максимум» — 60 кадров в секунду и полная чёткость', '<span class="seg" data-key="liveQuality"><button data-v="eco">Экономно</button><button data-v="normal">Обычно</button><button data-v="max">Максимум</button></span>', 'data-show="bgKind=live" data-kw="живые обои плавность fps кадры качество нагрузка"')}
          ${row('Останавливать без фокуса', 'Обои замирают, когда вы работаете в другой программе. Если окно не видно совсем, они стоят всегда', toggle('data-key', 'liveIdle'), 'data-show="bgKind=live|video" data-kw="живые обои пауза фокус батарея экономия"')}
          ${row('Цвет фона', '', '<label class="cp big"><input type="color" data-key="bgColor" aria-label="Цвет фона"></label>', 'data-show="bgKind=color"')}
          ${row('Цвета градиента', 'Средний можно убрать крестиком', `<span class="cps"><label class="cp" title="Начало"><input type="color" data-key="bgFrom" aria-label="Начало градиента"></label>${colorPick('bgVia', 'Середина градиента', 'Без середины')}<label class="cp" title="Конец"><input type="color" data-key="bgTo" aria-label="Конец градиента"></label></span>`, 'data-show="bgKind=gradient"')}
          ${row('Направление', '', range('min="0" max="360" step="5" data-key="bgAngle"'), 'data-show="bgKind=gradient"')}
          ${row('Картинка', 'Файл с компьютера. Bastion уменьшает его до размера экрана и хранит в своём профиле — в сеть картинка не уходит', `<span class="wp"><span class="wp-thumb" id="wpThumb"></span><button class="btn" data-act="wp-pick" id="wpPick">Выбрать…</button><button class="ib sm" data-act="wp-clear" id="wpClear" title="Убрать картинку" aria-label="Убрать картинку">${icon('trash')}</button><input type="file" id="wpFile" hidden accept="image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp"></span>`, 'data-show="bgKind=image" data-kw="картинка обои фото изображение wallpaper"')}
          ${row('Затемнение', 'Фон тонет в цвете темы — текст на нём читается лучше', range('min="0" max="0.8" step="0.05" data-key="bgDim"'), 'data-show="bgKind!=theme"')}
          ${row('Фон на новой вкладке', 'Вместо свечения — сам фон, чёткий', toggle('data-key', 'bgNewtab'), 'data-show="bgKind!=theme"')}
          ${row('Фон за панелями окна', 'Виден за вкладками, адресной строкой и вокруг страницы. Выключите — фон останется только на новой вкладке', toggle('data-key', 'bgPanels'), 'data-show="bgKind!=theme"')}
        </div>
        <div data-show="bgKind!=theme"><h4>Стекло</h4><div class="card">
          ${row('Прозрачность панелей', '0 — панели цвета темы, фон виден только на новой вкладке', range('min="0" max="1" step="0.05" data-key="glass"'), 'data-kw="прозрачность стекло glass акрил mica панели"')}
          ${row('Размытие под панелями', '0 — фон под вкладками чёткий', range('min="0" max="40" step="1" data-key="glassBlur"'), 'data-kw="размытие блюр blur стекло матовое"')}
        </div></div>
        <h4>Объём</h4><div class="card">
          ${row('Объём', '0 — плоско, как было. Дальше — тени, блик и обводка у вкладки, адресной строки и страницы', range('min="0" max="1" step="0.05" data-key="depth"'), 'data-kw="объём тени глубина 3d выпуклый shadow тень"')}
        </div>
        <h4>Цвета частей</h4><div class="card">
          ${row('Открытая вкладка', 'Текст на ней сам станет чёрным или белым', colorPick('colTab', 'Цвет открытой вкладки'), 'data-kw="цвет вкладки активная вкладка"')}
          ${row('Адресная строка', 'И поле поиска на новой вкладке', colorPick('colOmni', 'Цвет адресной строки'), 'data-kw="цвет адресной строки омнибокс поиск"')}
          ${row('Текст', 'Подписи, вкладки, меню', colorPick('colText', 'Цвет текста'), 'data-kw="цвет текста шрифт"')}
          ${row('Значки кнопок', '', colorPick('colIcons', 'Цвет значков'), 'data-kw="цвет значков иконки кнопки"')}
        </div>
        <h4>Сайты</h4><div class="card">
          ${row('Тема сайтов', 'Сайты получают тему Bastion: в тёмном режиме DuckDuckGo, GitHub, YouTube и другие сами становятся тёмными', '<span class="pill-v" id="siteScheme"></span>')}
          ${row('Тёмные сайты принудительно', 'Затемняет и сайты без своей тёмной темы. Применится после перезапуска Bastion.', toggle('data-bkey', 'force_dark'), 'id="forceDarkRow"')}
        </div>
        <h4>Текст</h4><div class="card">
          ${row('Шрифт', '', '<select data-key="font"><option value="system">Системный</option><option value="rounded">Округлый</option><option value="mono">Моноширинный</option><option value="serif">С засечками</option><option value="custom">Свой…</option></select>')}
          ${row('Название шрифта', 'Любой установленный', '<input type="text" data-key="customFont" placeholder="Inter">', 'data-show="font=custom"')}
          ${row('Размер текста', '', `${range('min="11" max="15" step="0.5" data-key="fontSize"')}<output data-out="fontSize"></output>`)}
        </div>
        <h4>Свой CSS</h4>
        <div class="card pad"><textarea data-key="customCss" spellcheck="false" placeholder=".tab.on { box-shadow: inset 0 -2px var(--acc) }"></textarea>
          <small class="css-cut" id="cssCut" hidden>Загрузки извне (url(), @import, шрифты) не применяются</small>
          <div class="btns"><button class="btn" data-act="copy">Скопировать тему</button><button class="btn" data-act="import-toggle">Вставить тему</button><button class="btn ghost" data-act="reset">Сбросить всё</button></div>
          <div class="import-box" hidden><textarea id="themeJson" spellcheck="false" placeholder='{"accent":"#ff7aa2","radius":14}'></textarea><div class="btns"><button class="btn primary" data-act="import-apply">Применить</button></div></div>
        </div>`,
      layout: `
        <div class="lcards">${layoutCards()}</div>
        <div data-show="layout!=side"><h4>Панель</h4><div class="card">
          <div class="srow bpos-row" data-kw="панель снизу внизу сверху вверху перенести переместить перетащить">
            <span class="sl"><b>Где панель</b><small>Вкладки и адресная строка — у верхнего или нижнего края окна. Потяните панель на макете или выберите здесь.</small>
              <span class="seg" data-key="barPos"><button data-v="top">Сверху</button><button data-v="bottom">Снизу</button></span></span>
            ${barPreview()}
          </div>
        </div></div>
        <div id="barKitCard"><h4>Кнопки и вид панели</h4><div class="card">
          ${row('Кнопки панели', 'Перетаскивайте кнопки, вкладки и адресную строку прямо на панели, убирайте лишнее и добавляйте новое. То же — правый щелчок по пустому месту панели', '<button class="btn" data-act="bar-tune" data-tab="items">Настроить…</button>', 'data-kw="панель сверху верхняя toolbar кнопки порядок расположение переставить переместить перетащить убрать добавить настроить кастомизация вкладки адресная строка"')}
          ${row('Готовые варианты', 'Девять панелей: как на Mac, в две строки, минимум, капсулы, внизу окна и другие', '<button class="btn" data-act="bar-tune" data-tab="ready">Выбрать…</button>', 'data-kw="готовые варианты панели стиль mac chrome минимализм капсулы"')}
          ${row('Размер панели', '', seg3('barSize', [['s', 'Компактная'], ['m', 'Обычная'], ['l', 'Крупная']]))}
          ${row('Вкладки', '', seg3('tabShape', [['card', 'Карточки'], ['pill', 'Капсулы'], ['folder', 'Корешки'], ['line', 'Линия'], ['outline', 'Контур'], ['plain', 'Текст']]), 'data-kw="форма вид вкладок капсулы корешки линия контур"')}
          ${row('Адресная строка', '', seg3('omniShape', [['fill', 'Заливка'], ['pill', 'Капсула'], ['outline', 'Контур'], ['line', 'Линия'], ['clear', 'Без фона']]), 'data-kw="форма вид адресной строки капсула контур линия"')}
          ${row('Кнопки', '', seg3('btnShape', [['plain', 'Обычные'], ['round', 'Круглые'], ['tile', 'Плитки'], ['capsule', 'В капсуле']]), 'data-kw="форма вид кнопок круглые плитки капсула"')}
          ${row('Кнопки окна', '', seg3('winLook', [['win', 'Windows'], ['slim', 'Маленькие'], ['dots', 'Кружки']]), 'data-kw="свернуть развернуть закрыть кружки светофор mac"')}
        </div></div>
        <h4>Форма</h4><div class="card">
          ${row('Скругления', '', `${range('min="0" max="18" step="1" data-key="radius"')}<output data-out="radius"></output>`)}
          ${row('Отступы', '0 — страница во всё окно', `${range('min="0" max="14" step="1" data-key="gap"')}<output data-out="gap"></output>`)}
        </div>
        <h4>Элементы</h4><div class="card">
          ${row('Названия всех вкладок', 'Выключите — в одной строке название останется только у открытой вкладки, у остальных будут одни значки', toggle('data-key', 'tabTitles'), 'data-show="layout=one" data-kw="названия вкладок заголовки значки иконки узкие широкие сжимать скрывать компактно"')}
          ${row('Кнопки навигации', 'Назад, вперёд, обновить', toggle('data-key', 'showNav'))}
          ${row('Кнопка ИИ', 'Панель открывается и по Ctrl+K', toggle('data-key', 'showAiBtn'))}
          ${row('Панель закладок', 'Под адресной строкой, видна, когда есть закладки. Ctrl+Shift+B', toggle('data-key', 'bookmarksBar'), 'data-kw="закладки избранное bookmarks панель закладок"')}
          ${row('Кнопка прокси', 'Щит рядом с кнопкой ИИ: виден при своём прокси и при включённом WARP. Выключили WARP щитом — щит остаётся', toggle('data-key', 'showNetBtn'), 'data-kw="прокси proxy warp vpn впн cloudflare щит обход блокировок"')}
          ${row('Островок', 'Чёлка сверху: видео на других вкладках и загрузки. Выключите — чёлки не будет совсем', toggle('data-key', 'island'), 'id="islRow" data-kw="островок чёлка челка вырез dynamic island notch"')}
          ${row('Цвет островка', 'Чёлка и рамка видео под ней: цвета темы или чёрные, как вырез на макбуке', '<span class="seg" data-key="islandColor"><button data-v="theme">Как тема</button><button data-v="black">Чёрный</button></span>', 'id="islColorRow" data-kw="островок чёлка челка цвет тема чёрный черный рамка видео"')}
          ${row('Строго по центру', 'Чёлка всегда посередине окна и не сдвигается, сколько бы ни было вкладок. Выключено — в одну строку она встаёт в свободное место после «+»', toggle('data-key', 'islandCenter'), 'id="islCenterRow" data-kw="островок чёлка по центру середина центр посередине сдвигается двигается"')}
          ${row('Видео в островке', 'Навели мышь на чёлку — из неё вылетает видео той вкладки', toggle('data-key', 'islandVideo'), 'id="islVideoRow"')}
          ${row('Кнопка «Видео в окне»', 'В островке: видео в отдельное окошко, его можно таскать и закрыть', toggle('data-key', 'islandPip'), 'id="islPipRow"')}
          ${row('Островок при вкладках сбоку', 'Сверху — над страницей, в панели — над вкладками', '<span class="seg" data-key="islandSide"><button data-v="top">Сверху</button><button data-v="panel">В панели</button></span>', 'id="islSideRow"')}
          ${row('Полный адрес', 'Иначе — только домен', toggle('data-key', 'fullUrl'))}
        </div>
        <h4>Боковая панель</h4><div class="card">
          ${row('Открепить панель', 'Панель вкладок сбоку прячется, страница — во всё окно, а панель выезжает поверх страницы, когда мышь у левого края окна, как в Zen. То же — кнопка в левом верхнем углу панели. При вкладках сверху включает вкладки сбоку', toggle('data-key', 'sideFree'), 'id="sideFreeRow" data-kw="открепить свернуть панель скрыть боковую панель спрятать прятать автоскрытие компактный режим zen zephium выезжает сайдбар sidebar compact mode вкладки сбоку"')}
          ${row('Свёрнутая панель', 'Узкая полоса со значками вкладок — или ничего: тогда панель выезжает из-за края окна', '<span class="seg" data-key="sideFold"><button data-v="icons">Значки</button><button data-v="hide">Скрыта</button></span>', 'data-show="sideFree=true" data-kw="свернуть панель полоса значки скрыть совсем спрятать компактный zen"')}
        </div>
        <h4>Рабочие пространства</h4><div class="card">
          ${row('Рабочие пространства', 'Наборы вкладок со своим названием и значком, как в Zen: в полосе — только вкладки открытого. Переключатель — внизу боковой панели, а при вкладках сверху — перед вкладками, когда пространств больше одного. Ctrl+Alt+← и → — соседнее. Вкладку переносят из её меню или бросают на значок пространства. Выключите — вкладки всех пространств снова в одном списке', toggle('data-key', 'spaces'), 'id="spacesRow" data-kw="рабочие пространства пространство workspaces workspace spaces zen zephium наборы вкладок переключатель спейсы контейнеры профили вкладок"')}
        </div>
        <h4>Обзор вкладок</h4><div class="card">
          ${row('Обзор вкладок', 'Все вкладки сеткой на месте страницы: щелчок или Enter открывает, стрелки выбирают, Delete и средняя кнопка закрывают, а набранное ищет по названиям', toggle('data-key', 'overview'))}
          ${row('Сочетание клавиш', 'Ещё раз или Esc — закрыть обзор', '<span class="seg" data-key="overviewKey"><button data-v="cse">Ctrl+Shift+E</button><button data-v="tick">Ctrl+`</button><button data-v="f4">F4</button></span>', 'data-show="overview=true"')}
          ${row('Картинки страниц', 'Снимаются, пока страница на экране, и хранятся только в памяти. Выключите — на карточках останутся значки сайтов', toggle('data-key', 'overviewShots'), 'data-show="overview=true"')}
          ${row('Размер карточек', '', '<span class="seg" data-key="overviewSize"><button data-v="s">Мелкие</button><button data-v="m">Средние</button><button data-v="l">Крупные</button></span>', 'data-show="overview=true"')}
          ${row('Кнопка обзора', 'Перед вкладками, а при вкладках сбоку — рядом с «Новая вкладка»', toggle('data-key', 'overviewBtn'), 'data-show="overview=true"')}
        </div>
        <h4>Новая вкладка</h4><div class="card">
          ${row('Виджеты и фон', 'Часы, поиск, сайты, заметки, дела, погода, календарь, таймер: переставляйте, растягивайте, убирайте. То же — кнопкой «Настроить» на самой новой вкладке', '<button class="btn" data-act="nt-tune">Настроить…</button>', 'data-kw="новая вкладка стартовая страница виджеты кастомизация погода заметки календарь фон обои переставить"')}
          ${row('Часто посещаемые сайты', 'Плитки сайтов из истории после закреплённых. Выключите — останутся только сайты, которые вы закрепили или добавили плиткой «+»', toggle('data-bkey', 'newtab_frequent'), 'data-kw="новая вкладка плитки частые посещаемые история закреплённые закрепить свои сайты экспресс-панель ярлыки speed dial"')}
          ${row('Одна пустая вкладка', 'Новая пустая вкладка закрывает прежнюю пустую: сколько ни нажимай Ctrl+T, пустая вкладка одна. Закреплённые и вкладки в группах не закрываются', toggle('data-bkey', 'newtab_single'), 'data-kw="новая вкладка пустая пустые закрывать закрывает предыдущую дубли ctrl+t"')}
        </div>
        <h4>Движение</h4><div class="card">
          ${row('Скорость анимаций', '0 — выключены', `${range('min="0" max="2" step="0.25" data-key="speed"')}<output data-out="speed"></output>`)}
        </div>`,
      search: `
        <div class="card">
          <div class="srow col" data-kw="поисковик поисковая система поиск по умолчанию google yandex brave"><span class="sl"><b>Поисковая система</b><small id="seNote"></small></span>${engineChips()}</div>
          <div class="srow" id="seCustomRow" data-kw="свой адрес поиска шаблон %s"><span class="inline"><input type="text" id="seCustomIn" placeholder="https://example.com/search?q=%s" spellcheck="false"><button class="btn primary" data-act="search-custom">Применить</button></span></div>
          ${row('Двойной поиск', 'Запрос уходит в <span class="se-name">DuckDuckGo</span> и сразу в AI Mode — и из адресной строки, и из поиска на странице', toggle('data-bkey', 'double_search'))}
          ${row('Подсказки поисковой системы', 'Набрали «пр» — под строкой «привет», «прогноз погоды»… Для этого набранное уходит в <span class="se-name">DuckDuckGo</span> ещё до Enter. Адреса сайтов не отправляются. Свои прошлые запросы из истории подсказываются и без этого', toggle('data-bkey', 'search_suggest'), 'data-kw="подсказки автодополнение предложения запросы дополнение популярные"')}
        </div>
        <h4>Быстрый поиск</h4><div class="card">
          ${row('Быстрый поиск по всему', 'Ctrl+Shift+A — вкладки, закладки, история и настройки в одном окошке поверх страницы', toggle('data-key', 'quickSearch'))}
          ${row('История в быстром поиске', 'Выключите — в окошке не будет ни истории, ни недавно открытых страниц', toggle('data-key', 'quickHistory'), 'data-show="quickSearch=true"')}
        </div>
        <h4>Панель ИИ</h4><div class="card">
          ${row('Ширина панели', 'Или потяните за край панели', `${range('min="280" max="900" step="10" data-key="aiWidth"')}<output data-out="aiWidth"></output>`)}
          ${row('Новый разговор при каждом открытии', 'Закрыли панель — в следующий раз AI Mode начнёт с чистого листа. Выключите, чтобы панель помнила прежний разговор', toggle('data-bkey', 'ai_new_chat'), 'data-kw="разговор чат контекст история очищать сбрасывать новый"')}
          ${row('Шапка Google', 'Значки Google над ответом — «Войти», история и новый разговор — и вкладки «Режим ИИ», «Все», «Картинки». Включите, чтобы войти в аккаунт Google в панели', toggle('data-bkey', 'ai_google_header'), 'data-kw="шапка google войти вход аккаунт значки вкладки картинки история верх"')}
        </div>
        <div class="note">${icon('sparkles')}<span>В панели одна строка: просьбы о настройках («сделай тёмную тему») выполняет помощник, а вопросы уходят в AI Mode и продолжают начатый разговор — своё поле Google в панели спрятано. Ссылки из ответа, обычная выдача Google и другие сайты открываются в новой вкладке.</span></div>
`,
      translate: ax.translate.sectionHtml(),
      webapps: ax.webApps.sectionHtml(),
      passwords: ax.passwords.sectionHtml(),
      shield: ax.shield.sectionHtml(),
      security: ax.adblock.sectionHtml() + ax.perms.sectionHtml(),
      extensions: `
        <div class="card" id="extUnavailable" hidden><div class="srow">${ax.system().tor ? 'Пока включён Tor, расширения отключены: они могли бы пустить трафик мимо него. Выключите Tor, и они вернутся.' : 'Магазин расширений доступен в Bastion для Windows.'}</div></div>
        <div id="extWindows" hidden>
          <span class="seg ext-tabs" role="tablist" aria-label="Расширения">${EXT_TABS.map(([v, t]) => `<button type="button" role="tab" data-act="ext-tab" data-ext-tab="${v}">${t}</button>`).join('')}</span>
          <div class="ext-status" id="extStatus" role="status" hidden></div>
          <div class="ext-pane" data-ext-pane="bastion" role="tabpanel">${gallery.sectionHtml()}</div>
          <div class="ext-pane" data-ext-pane="stores" role="tabpanel">
            <div class="card">
            ${row('Chrome Web Store', 'Откройте расширение в магазине и нажмите «Установить в Bastion» на панели браузера', '<button type="button" class="btn" data-act="extension-store">Открыть</button>', 'data-kw="магазин хром google"')}
            ${row('Магазин Firefox', 'Работают почти все. Чего не хватит, Bastion скажет перед установкой', '<button type="button" class="btn" data-act="extension-store-firefox">Открыть</button>', 'data-kw="магазин mozilla addons аддоны"')}
            </div>
          </div>
          <div class="ext-pane" data-ext-pane="installed" role="tabpanel" id="extInstalled">
            <div class="card" id="extItems"></div>
            <details class="ext-dev">
              <summary>Для разработчиков</summary>
              <div class="card">
                <div class="srow col"><label class="sl" for="extFolder"><b>Распакованное расширение</b><small>Укажите путь к папке с manifest.json.</small></label>
                  <input id="extFolder" type="text" maxlength="4096" placeholder="Путь к папке" spellcheck="false">
                  <button type="button" class="btn" data-act="extension-load">Загрузить из папки</button>
                </div>
              </div>
            </details>
          </div>
        </div>`,
      features: `
        ${feat.tiles()}
        <div class="note">${icon('sliders')}<span>Выключите лишнее — и его кнопки не будет на панели. Подробные настройки остаются в своих разделах, панель ИИ и без кнопки открывается по Ctrl+K, а сохранённые пароли никуда не денутся.</span></div>
        <div class="card">${row('Tor, WARP и прокси', 'Скрывают ваш адрес от сайтов. Щит на панели появляется, когда они включены', '<button class="btn" data-sec="proxy">Открыть</button>')}</div>`,
      proxy: `
        <div class="card">
          <label class="srow" data-kw="включить выключить tor тор анонимность скрыть ip адрес луковая сеть"><span class="sl"><b>Tor</b><small id="torStatus" role="status"></small></span><input type="checkbox" class="tg" id="torSwitch"></label>
          <div class="srow col" id="torChainRow" data-kw="tor тор цепочка узлы страна ip адрес сменить личность"><span class="sl"><b>Цепочка</b><small>По этим узлам сейчас идут страницы. Сайт видит адрес последнего</small></span>
            <div id="torChain"></div><button class="btn" data-act="tor-circuit" id="torCircuit">Новая цепочка</button></div>
          ${row('После обрыва цепочки ждать меня', 'Если цепочка прервалась, все соединения отключаются сразу. Включите, чтобы браузер оставался без сети, пока вы сами не подключите новую цепочку. Иначе новая строится сама', toggle('data-bkey', 'tor_stop'), 'data-kw="tor тор обрыв разрыв kill switch отключить автоматически цепочка"')}
          <div class="srow col" data-kw="tor тор мосты snowflake obfs4 webtunnel блокировка обход провайдер"><span class="sl"><b>Как подключаться к Tor</b><small id="torNote"></small></span>
            <span class="seg" id="torSeg"><button data-tor="auto">Авто</button><button data-tor="direct">Напрямую</button><button data-tor="snowflake">Snowflake</button><button data-tor="obfs4">obfs4</button><button data-tor="custom">Свои мосты</button></span></div>
          <div class="srow col" id="torBridgesRow" data-kw="свои мосты tor bridge webtunnel obfs4 GetBridgesBot"><label class="sl" for="torBridges"><b>Свои мосты</b><small>По одному в строке: webtunnel, obfs4 или snowflake. Выдаёт бот @GetBridgesBot в Telegram: напишите ему /webtunnel</small></label>
            <textarea id="torBridges" rows="4" maxlength="20000" spellcheck="false" placeholder="webtunnel [2001:db8::1]:443 … url=https://…"></textarea>
            <button class="btn primary" data-act="tor-apply">Применить</button></div>
        </div>
        <div class="note">${icon('net')}<span>Пока включён Tor, всё идёт только через него: не подключился — страницы ждут. Расширения, WebRTC, доступ к местоположению и домашняя сеть на это время отключаются: они могли бы выдать ваш настоящий адрес. Cookie и входы общие с обычным режимом, поэтому сайт, где вы вошли, узнает вас и через Tor. От слежки по отпечатку браузера, как Tor Browser, Bastion не защищает.</span></div>
        <h4 class="px-part">WARP и свой прокси</h4>
        <div class="card px-part">
          <div class="srow col" data-kw="прокси proxy warp варп vpn впн socks socks5 usque masque cloudflare обход блокировок свой"><span class="sl"><b>Через что</b><small id="pxNote"></small></span>
            <span class="seg" id="pxSeg"><button data-px="warp">WARP от Cloudflare</button><button data-px="custom">Свой прокси</button></span></div>
          <label class="srow" data-kw="включить выключить warp варп прокси proxy vpn впн cloudflare щит"><span class="sl"><b id="pxSwitchName">Включить WARP</b><small id="pxStatus" role="status"></small></span><input type="checkbox" class="tg" id="pxSwitch"></label>
          <div class="srow" id="warpKeepRow" hidden data-kw="щит кнопка прокси warp убрать спрятать панель"><span class="sl"><b>Щит на панели</b><small>WARP выключили щитом, и щит остался, чтобы им же включить WARP снова</small></span><span class="sc"><button class="btn" data-act="warp-unkeep">Убрать щит</button></span></div>
          <div class="srow col" id="warpInstall" hidden>
            <span class="sl"><small>Нажимая «Установить и включить», вы принимаете <button class="netc-a" data-act="warp-terms">условия Cloudflare</button> и <button class="netc-a" data-act="warp-privacy">политику конфиденциальности</button>.</small></span>
            <button class="btn primary" data-act="warp-install">Установить и включить</button>
          </div>
          <div class="srow" id="warpCancel" hidden><button class="btn" data-act="warp-cancel">Отменить установку</button></div>
          <div class="srow col" id="pxCustomRow" data-kw="свой прокси адрес socks5 http usque 18080"><span class="sl"><b>Адрес своего прокси</b><small>SOCKS5 или HTTP без логина и пароля. Например, свой usque: <code>usque socks -b 127.0.0.1 -p 18080</code></small></span>
            <span class="inline"><input type="text" id="pxIn" placeholder="socks5://127.0.0.1:18080" spellcheck="false" maxlength="512"><button class="btn primary" data-act="px-apply">Применить</button></span></div>
          ${row('IPv6 через WARP', 'Включите, если нужен сайт, доступный только по IPv6.', toggle('data-bkey', 'warp_ipv6'), 'id="warpV6Row" data-kw="ipv6 warp варп"')}
        </div>
        <h4 class="px-part">Сайты напрямую</h4><div class="card px-part">
          ${row('Не пускать через прокси', 'Эти сайты и их поддомены пойдут напрямую — полезно для российских сайтов, которые не работают через VPN. Сайт увидит ваш IP, а DNS спросит системный резолвер.', '', 'data-kw="исключения blacklist whitelist напрямую без прокси vpn russian сайты домены"')}
          <div class="srow" data-kw="добавить сайт напрямую домен"><span class="inline"><input type="text" id="pxBypassIn" placeholder="yandex.ru" spellcheck="false" maxlength="2048"><button class="btn primary" data-act="px-bypass-add">Добавить</button></span></div>
          <div class="ns-list" id="pxBypassList"></div>
        </div>
        <div class="note px-part">${icon('net')}<span>Прокси включается и выключается здесь или щитом на панели. Выключили WARP щитом — щит остаётся на месте, выключили здесь — щит прячется. Правый клик по щиту показывает состояние подключения. Через прокси идут вкладки и панель ИИ, а остальные программы на компьютере — напрямую, как и локальная сеть (роутер, localhost). Свой прокси в первый раз подключится после перезапуска Bastion — он произойдёт сам.</span></div>`,
      memory: `
        <div class="card">
          ${row('Диспетчер задач', 'Сколько оперативной памяти и процессора занимает каждая вкладка и сам браузер. Там же — усыпить тяжёлую вкладку. Сколько занимает вкладка, видно и при наведении на неё', '<button class="btn" data-act="tasks">Открыть · Shift+Esc</button>', 'data-kw="диспетчер задач память оперативка процессор нагрузка мегабайты тормозит жрёт shift esc"')}
        </div>
        ${mem.sectionHtml()}
        <h4>Сон вкладок</h4><div class="card">
          ${row('Фоновых вкладок в памяти', '<span id="liveOut"></span>', range(`min="1" max="${LIVE_MAX + 1}" step="1" data-bkey="live_tabs"`), 'data-kw="живые вкладки лимит без ограничения сколько"')}
          ${row('Усыплять вкладки', '<span id="sleepOut"></span>', range('min="0" max="120" step="5" data-bkey="sleep_minutes"'), 'data-kw="сон спящие таймер минуты"')}
          ${row('Раньше срока, если мало памяти', 'Свободно меньше 15% — вкладки, спрятанные мини-приложения и панель ИИ засыпают через минуту. Выключено — нехватка памяти срок не меняет', toggle('data-bkey', 'low_memory_sleep'), 'data-kw="сон усыплять раньше не хватает памяти оперативка"')}
        </div>
        <div id="gameBox"><h4>Игровой режим</h4><div class="card">
          ${row('Освобождать память для игр', '<span id="gameNote"></span>', toggle('data-bkey', 'game_mode'), 'data-kw="игра игры игровой режим гейминг фпс fps steam полный экран память"')}
          <div class="srow" id="gameNow" data-kw="игровой режим не игра"><span class="sl"><b></b><small></small></span><span class="sc"><button class="btn" data-act="game-yes">Это игра</button><button class="btn" data-act="game-not">Это не игра</button></span></div>
          <div class="srow" id="gameAdd" data-kw="игровой режим добавить игру программу exe"><span class="inline"><input type="text" id="gameIn" placeholder="cs2.exe" aria-label="Программа игры" spellcheck="false" maxlength="2048"><button class="btn primary" data-act="game-add">Добавить игру</button></span></div>
          <div class="ns-list" id="gameList"></div>
        </div></div>
        <h4>Сайты без сна</h4><div class="card">
          ${row('Не усыплять на сайтах', 'Их вкладки не засыпают, как отмеченные кружкой. youtube.com — это и www.youtube.com, и m.youtube.com', '', 'data-kw="не усыплять никогда всегда сайты домены список исключения сон"')}
          <div class="srow" data-kw="не усыплять сайт добавить домен"><span class="inline"><input type="text" id="nsIn" placeholder="youtube.com" spellcheck="false" maxlength="2048"><button class="btn primary" data-act="ns-add">Добавить</button></span></div>
          <div class="ns-list" id="nsList"></div>
        </div>
        <div class="note">${icon('moon')}<span>Спящая вкладка полностью выгружается из памяти — остаются адрес, заголовок и место прокрутки. Не засыпают вкладки, где играет звук или остался недописанный текст, те, что вы отметили кружкой в адресной строке, и вкладки сайтов из списка выше. Фоновые вкладки сразу переходят в экономный режим.</span></div>`,
      data: `
        <div class="card imp-card">
          <div class="imp-head"><div class="hero-ic">${icon('download')}</div>
            <div class="hero-t"><b>Перенести из другого браузера</b><small>Закладки и история последнего профиля. Браузер можно не закрывать.</small></div></div>
          <div id="impList"></div></div>
        <div class="card">
          ${row('История', 'Все страницы, которые вы открывали, с поиском и удалением. Из неё берутся подсказки адресной строки и плитки новой вкладки<span id="histExt"></span>', '<button class="btn" data-act="history">Открыть историю</button>', 'data-kw="история посещений журнал удалить очистить ctrl+h"')}
          ${row('Загрузки', 'Все скачанные файлы с поиском: открыть, показать в папке, скачать заново, убрать из списка или удалить в корзину', '<button class="btn" data-act="downloads">Открыть загрузки</button>', 'data-kw="загрузки скачанные файлы скачивания download корзина удалить ctrl+j"')}
          <div class="srow" id="dlDirRow" data-kw="папка загрузок куда сохранять скачивать скачивание загрузки путь download folder сменить изменить"><span class="sl"><b>Папка загрузок</b><small id="dlDirNote"></small></span><span class="sc"><button class="btn ghost" data-act="dl-dir-reset" id="dlDirReset" hidden>Как в системе</button><button class="btn" data-act="dl-dir">Изменить…</button></span></div>
          ${row('Убирать метки слежки из ссылок', 'utm_*, fbclid, gclid, yclid и другие: сайт не узнает, откуда вы пришли. Ссылки через посредника (Google, VK, Facebook, YouTube) открываются сразу, без него. Формы и кнопку «Назад» это не трогает.', toggle('data-bkey', 'strip_tracking'), 'data-kw="utm приватность трекинг метки слежка"')}
        </div>
        <h4>Cookie</h4><div class="card">
          ${row('Cookie сайта', 'Удалить cookie одного сайта и выйти с него — или скопировать вход и вставить его в Bastion на другом компьютере', '<button class="btn" data-act="cookies" id="ckOpen">Открыть</button>', 'data-kw="cookie cookies куки кука удалить удаление очистить стереть почистить выйти скопировать вставить копирование вставка перенести вход аккаунт сессия экспорт импорт"')}
          <div id="ckBox" hidden>
            <div class="srow col"><span class="inline"><input type="text" id="ckIn" placeholder="youtube.com" aria-label="Сайт" spellcheck="false" maxlength="2048"><button class="btn" data-act="ck-copy">${icon('copy')}Скопировать</button><button class="btn" data-act="ck-paste">${icon('clipboard')}Вставить</button><button class="btn" data-act="ck-delete">${icon('trash')}Удалить</button></span><span class="chips" id="ckSites"></span></div>
          </div>
          <div id="ckFrom"></div>
          <div class="srow" id="ckDone" role="status" hidden><span class="sl"><b></b></span></div>
          <div class="srow col" id="ckAsk" hidden><span class="sl"><b id="ckAskTitle"></b><small id="ckAskNote"></small></span><div class="btns"><button class="btn primary" data-act="ck-yes" id="ckYes"></button><button class="btn ghost" data-act="ck-no">Отмена</button></div></div>
        </div>
        <h4>Подмена для сайтов</h4><div class="card">
          <div class="srow col" data-kw="user agent юзер агент useragent ua браузер подмена маскировка мобильная версия"><span class="sl"><b>User-Agent</b><small id="uaNote"></small></span>${pickChips(AGENTS, 'data-ua', 'User-Agent')}<code class="ua-str" id="uaStr"></code></div>
          <div class="srow" id="uaCustomRow" data-kw="свой user agent строка"><span class="inline"><input type="text" id="uaCustomIn" placeholder="Mozilla/5.0 (…)" spellcheck="false" maxlength="512"><button class="btn primary" data-act="ua-custom">Применить</button></span></div>
          <div class="srow col" id="refRow" data-kw="referer реферер referrer рефер откуда пришли подмена ссылка картинки хотлинк"><span class="sl"><b>Referer</b><small id="refNote"></small></span>${pickChips(REFERERS, 'data-ref', 'Referer')}</div>
          <div class="srow" id="refCustomRow" data-kw="свой referer адрес"><span class="inline"><input type="text" id="refCustomIn" placeholder="https://www.google.com/" spellcheck="false"><button class="btn primary" data-act="ref-custom">Применить</button></span></div>
        </div>
        <div class="note">${icon('globe')}<span id="idNote"></span></div>
        <div class="note">${icon('lock')}<span>Входы на сайты переносятся только из Firefox и Zen, кнопкой в разделе Cookie выше: остальные браузеры шифруют их так, что прочитать их может только сам браузер. Там войдите на нужные сайты один раз — Bastion предложит сохранить пароль.</span></div>`,
      system: `
        <h4>Запуск</h4><div class="card">
          ${row('Восстанавливать вкладки', 'Открывать вкладки, которые были при закрытии. Выключите — Bastion начнёт с новой вкладки (закреплённые останутся). После обновления, перезапуска самим Bastion и аварийного закрытия вкладки вернутся всегда', toggle('data-bkey', 'restore_tabs'), 'data-kw="восстанавливать вкладки сессия сохранение вкладок при перезапуске запуске открывать прошлые продолжить с того же места"')}
          ${row('Открывать развёрнутым', 'Окно Bastion при запуске — на весь экран, как бы его ни закрыли', toggle('data-bkey', 'start_maximized'), 'data-kw="развёрнутым развернуть на весь экран полноэкранный максимизировать окно при запуске размер окна"')}
        </div>
        <div class="card">
          <div class="srow" id="instRow"><span class="sl"><b>Установка</b><small id="instNote"></small></span><span class="sc"><button class="btn primary" data-act="install" id="instBtn">Установить</button></span></div>
          <div class="srow"><span class="sl"><b>Браузер по умолчанию</b><small id="defNote"></small></span><span class="sc"><button class="btn" data-act="default" id="defBtn">Открыть параметры</button></span></div>
          ${row('Отрисовка страниц', 'Если страницы мигают, когда двигаете окно, или Bastion закрывается сам (чаще на NVIDIA). «Без DMA-BUF» и «Без ускорения» — крайние меры: страницы рисует процессор, и на видео (например, YouTube) Bastion может вылетать. После трёх вылетов подряд режим сбросится сам. Если видеокарты нет, «Авто» и так рисует процессором ради памяти, а «Ничего не менять» это отключает. Применится после перезапуска Bastion', '<select data-bkey="gpu"><option value="auto">Авто</option><option value="no_dmabuf">Без DMA-BUF (может вылетать на видео)</option><option value="no_compositing">Без ускорения (может вылетать на видео)</option><option value="off">Ничего не менять</option></select>', 'id="gpuRow" hidden data-kw="nvidia мигание видеокарта wayland hyprland dmabuf видео вылет краш youtube"')}
          ${row('Интерфейс без видеокарты', 'Панель, вкладки и островок рисует процессор: Bastion занимает меньше оперативной памяти. Страницы по-прежнему рисует видеокарта. Анимации интерфейса могут стать менее плавными. Применится после перезапуска Bastion', toggle('data-bkey', 'ui_cpu'), 'id="uiCpuRow" hidden data-kw="память оперативка озу ram видеокарта gpu ускорение интерфейс"')}
        </div>
        <div class="card">
          <div class="srow" id="updRow"><span class="sl"><b>Обновления</b><small id="updNote"></small></span><span class="sc"><button class="btn ghost" data-act="notes" id="notesSet">Что нового</button><button class="btn" data-act="update" id="updSet">Проверить</button></span></div>
          ${row('Проверять автоматически', 'При запуске и раз в несколько часов Bastion узнаёт у GitHub номер последней версии', toggle('data-bkey', 'check_updates'), 'id="updAutoRow"')}
          ${row('Предлагать обновление при запуске', 'Если вышла новая версия, Bastion покажет окошко «Обновить и перезапустить». Выключено — останется только кнопка на панели', toggle('data-bkey', 'offer_updates'), 'id="updOfferRow"')}
          ${row('Бета-версии', 'Исправления и новинки сразу, не дожидаясь выхода версии. Возможны ошибки. Выключите — со следующей версии вернётесь на обычные', toggle('data-bkey', 'beta'), 'id="betaRow" hidden data-kw="бета тест beta ранние сборки"')}
          <div class="srow" id="betaApplyRow" hidden data-kw="бета тест beta ранние сборки заявка закрытая"><span class="sl"><b>Бета-тест</b><small id="betaNote"></small></span><span class="sc"><button class="btn" data-act="beta-open" id="betaOpen">Подать заявку</button></span></div>
          <div class="bug-box beta-box" id="betaBox" hidden>
            <input type="text" id="betaContact" maxlength="200" spellcheck="false" placeholder="Как с вами связаться: ник в Telegram или почта">
            <textarea id="betaAbout" maxlength="2000" placeholder="Пара слов о себе: чем пользуетесь, что хотите проверять (необязательно)"></textarea>
            <div class="btns"><button class="btn primary" data-act="beta-send" id="betaSend">Отправить заявку</button><button class="btn ghost" data-act="beta-cancel">Отмена</button><small class="bug-hint">Заявку прочитает разработчик. Одобрят — бета включится сама</small></div>
          </div>
        </div>
        <h4>Discord</h4><div class="card">
          ${row('Статус в Discord', '<span id="dcStatus" role="status"></span>', toggle('data-bkey', 'discord'), 'data-kw="discord дискорд rpc rich presence статус активность играет профиль друзья"')}
          <div class="srow col" data-dc data-kw="discord дискорд rpc статус что показывать сайт страница заголовок"><span class="sl"><b>Что показывать</b><small id="dcNote"></small></span>${pickChips(DISCORD_SHOW, 'data-dc-show', 'Что показывать в Discord')}</div>
          <div class="srow" data-dc id="dcTextRow" data-kw="discord дискорд свой текст статус"><span class="inline"><input type="text" id="dcTextIn" placeholder="Например: пишу курсовую" maxlength="128" aria-label="Свой текст статуса"><button class="btn primary" data-act="dc-text">Применить</button></span></div>
          ${row('Сколько времени открыт', 'Счётчик под статусом: с запуска Bastion', toggle('data-bkey', 'discord_time'), 'data-dc data-kw="discord дискорд время счётчик таймер"')}
        </div>
        <div class="card">
          ${row('Что отправляет Bastion', 'Всё, что браузер отправляет сам, куда и как это выключить', '<button class="btn" data-act="privacy">Политика конфиденциальности</button>', 'data-kw="приватность конфиденциальность политика данные privacy телеметрия"')}
          <div class="srow" hidden data-kw="баг ошибка отчёт проблема жалоба не работает ответ разработчика сообщения скриншот снимок экрана фото видео файл"><span class="sl"><b>Сообщить о проблеме</b><small>Что-то сломалось или ведёт себя странно — расскажите, это уйдёт разработчику</small></span><span class="sc"><button class="btn" data-act="bug-open" id="bugOpen">Сообщить о проблеме</button></span></div>
          <div class="bug-box" id="bugBox" hidden>
            <textarea id="bugText" maxlength="4000" placeholder="Что не работает?"></textarea>
            <div class="bug-files" id="bugFiles" hidden></div>
            <div class="bug-attach"><button class="btn" data-act="bug-attach">${icon('clip')}Приложить файлы</button><small id="bugFilesNote">Снимки экрана, фото, видео, текст — до ${BUG_MAX_FILES} файлов и ${BUG_MAX_MB} МБ. Можно перетащить сюда или вставить снимок через Ctrl+V</small></div>
            <input type="file" id="bugPick" multiple hidden accept="${BUG_ACCEPT}">
            <label class="bug-log"><input type="checkbox" class="tg" id="bugLog" checked><span class="sl"><b>Приложить журнал</b><small id="bugLogNote">Последние записи Bastion о его работе</small></span></label>
            <div class="btns"><button class="btn primary" data-act="bug-send" id="bugSend">Отправить</button><button class="btn ghost" data-act="bug-cancel">Отмена</button><small class="bug-hint">Если разработчик ответит, ответ появится здесь же, в Bastion</small></div>
          </div>
          <div class="msgs" id="msgList" hidden></div>
        </div>
        <div class="note">${icon('monitor')}<span id="sysNote"></span></div>
        <div class="about" data-kw="о программе версия лицензия license mit"><span class="about-logo">${logoSvg(44, 'about')}</span><span class="about-t"><b>Bastion</b><small id="verNote"></small></span><button class="btn" data-act="license" title="Bastion — открытая программа под лицензией MIT">Лицензия</button></div>`,
      helper: helper.sectionHtml(),
      keys: `<div class="card keys">${KEYS.map(([k, v]) => `<div class="krow"><span>${v}</span><span>${kbd(k)}</span></div>`).join('')}</div>`,
    };

    sheet.innerHTML = `<div class="sheet-card">
      <nav class="snav">
        <div class="snav-head">${logoSvg(30, 'nav')}<span><b>Настройки</b><small>Bastion</small></span></div>
        <label class="sfind">${icon('search')}<input id="setFind" type="text" placeholder="Найти настройку" spellcheck="false"></label>
        ${SECTIONS.map((s) => `<button class="snav-b" data-sec="${s.id}">${icon(s.icon)}<span>${s.title}</span></button>`).join('')}
        <span class="grow"></span>
        <span class="snav-foot">${kbd('Esc')} закрыть</span>
      </nav>
      <div class="sbody">
        <header class="shead"><span><h2 id="secTitle"></h2><p id="secDesc"></p></span><button class="ib" data-act="close" title="Закрыть (Esc)">${icon('x')}</button></header>
        <div class="sscroll" id="sscroll">${[...SECTIONS.slice(1), SECTIONS[0]].map((s) => `<section class="ssec" data-sec="${s.id}"><h3 class="ssec-t">${s.title}</h3>${S[s.id]}</section>`).join('')}
          <div class="nothing" id="nothing">Ничего не нашлось. Нажмите Enter — помощник поищет по смыслу</div></div>
      </div></div>`;
    built = true;
    bindSheet();
    helper.bind();
    show(section);
    sync();
  }

  function show(id) {
    // Прежний раздел «WARP» теперь часть «WARP и прокси»: старые ссылки ведут туда.
    if (id === 'warp') id = 'proxy';
    section = id;
    const s = SECTIONS.find((x) => x.id === id) || SECTIONS[0];
    $$('.snav-b', sheet).forEach((b) => b.classList.toggle('on', b.dataset.sec === s.id));
    $$('.ssec', sheet).forEach((x) => { x.hidden = x.dataset.sec !== s.id; x.classList.toggle('in', x.dataset.sec === s.id); });
    $('#secTitle').textContent = s.title;
    $('#secDesc').textContent = s.desc;
    sheet.classList.remove('searching');
    $('#nothing').hidden = true;
    $('#sscroll').scrollTop = 0;
    if (s.id === 'extensions') syncExtensions(true);
    if (s.id === 'features') feat.sync(sheet);
    if (s.id === 'look') syncLook(sheet);
    if (s.id === 'proxy') syncProxy(sheet);
    if (s.id === 'helper') helper.opened();
    mem.watch();
  }

  // Поиск по настройкам: показываем подходящие строки из всех разделов.
  function filter(q) {
    q = q.trim().toLowerCase();
    if (!q) { $$('.srow,.card,h4,.lcards,.presets,.fns,.pvw,.note,.krow,.about', sheet).forEach((e) => e.classList.remove('miss')); show(section); return; }
    sheet.classList.add('searching');
    $('#secTitle').textContent = 'Поиск';
    $('#secDesc').textContent = `«${q}»`;
    let any = false;
    // В data-kw — слова, которых нет в тексте строки, но которыми её ищут.
    const text = (r) => `${r.textContent} ${r.dataset.kw || ''}`.toLowerCase();
    $$('.ssec', sheet).forEach((sec) => {
      // Ответы помощника — не настройки: при поиске их не видно.
      if (sec.dataset.sec === 'helper') { sec.hidden = true; return; }
      let hit = false;
      // Кроме точного куска текста — по смыслу: «реклама», «тёмную тему», «вкладки сбоку».
      $$('.srow,.krow,.about', sec).forEach((r) => { const m = text(r).includes(q) || helper.fits(r, q); r.classList.toggle('miss', !m); hit ||= m && !r.hidden; });
      $$('.card', sec).forEach((c) => c.classList.toggle('miss', !$$('.srow:not(.miss),.krow:not(.miss)', c).length && !c.textContent.toLowerCase().includes(q)));
      $$('h4,.lcards,.presets,.fns,.pvw,.note', sec).forEach((e) => e.classList.add('miss'));
      if (!hit && sec.querySelector('.hero-card')?.textContent.toLowerCase().includes(q)) { hit = true; sec.querySelector('.hero-card').classList.remove('miss'); }
      sec.hidden = !hit;
      any ||= hit;
    });
    $('#nothing').hidden = any;
  }

  function sync() {
    if (built) { syncScope(sheet); feat.sync(sheet); renderMsgs(); }
    if (onb.classList.contains('on')) { syncScope(onb); feat.sync(onb); syncMine(); syncDone(); }
    const ds = document.getElementById('dsBtn');
    if (ds) {
      const name = searchEngineName(ax.B);
      ds.title = ax.B.double_search ? `Двойной поиск включён: ${name} + ИИ` : `Двойной поиск выключен: только ${name}`;
    }
    if (built) {
      const sys = ax.system();
      const win = sys.platform === 'windows';
      if (section === 'extensions') syncExtensions();
      syncHistoryNote();
      $('#instRow').hidden = !sys.can_install;
      $('#instNote').textContent = sys.installed ? 'Установлен в профиль пользователя, есть в меню «Пуск»' : 'Сейчас запущена переносная копия. Установка скопирует Bastion в профиль и добавит в «Пуск».';
      $('#instBtn').textContent = sys.installed ? 'Обновить регистрацию' : 'Установить';
      $('#defNote').textContent = sys.default_browser ? 'Bastion — браузер по умолчанию' : 'Сейчас по умолчанию другой браузер';
      $('#defBtn').textContent = win ? 'Открыть параметры' : 'Сделать основным';
      $('#sysNote').textContent = win
        ? 'Windows не разрешает программам самим становиться браузером по умолчанию: Bastion откроет нужную страницу параметров, там достаточно выбрать Bastion.'
        : sys.platform === 'macos'
          ? 'macOS спросит, открывать ли ссылки в Bastion: подтвердите в её окошке.'
          : 'Браузер по умолчанию меняется через xdg-settings.';
      syncUpdate(sys);
      $('#verNote').textContent = `Версия ${sys.version || ''} · Rust + ${win ? 'WebView2' : sys.platform === 'linux' ? 'WebKitGTK' : 'WebKit'}`;
      syncImportList(sys.browsers || []);
      syncCookiesFrom(sys.browsers || []);
      const pv = $('#pvw');
      if (pv) { pv.dataset.l = ax.A.layout; pv.dataset.bar = ax.A.barPos === 'bottom' ? 'bottom' : 'top'; }
      $('#cssCut').hidden = !ax.cssCut();
      $('#siteScheme').textContent = ax.A.mode === 'system' ? 'Как в системе' : document.documentElement.dataset.mode === 'light' ? 'Светлая' : 'Тёмная';
      // Кнопки окна на Mac — родные: их вид и место не выбирают.
      $('[data-key=winLook]').closest('.srow').hidden = sys.platform === 'macos';
      $('#forceDarkRow').hidden = sys.platform !== 'windows';
      $('#gpuRow').hidden = sys.platform !== 'linux';
      // Настройки островка — пока он включён: выключенного нет совсем.
      const isl = ax.A.island !== false;
      $('#islColorRow').hidden = !isl;
      $('#islVideoRow').hidden = !isl || (!win && sys.platform !== 'linux');
      $('#uiCpuRow').hidden = sys.platform !== 'linux';
      // «Картинки в картинке» в WebKitGTK нет.
      $('#islPipRow').hidden = !isl || !win;
      $('#islSideRow').hidden = !isl || ax.A.layout !== 'side';
      $('#islCenterRow').hidden = !isl || ax.A.layout === 'side';
      // Папка загрузок: своя — путём и кнопкой «Как в системе».
      const dlDir = ax.B.download_dir || '';
      const dlNote = $('#dlDirNote');
      if (dlNote) dlNote.textContent = dlDir || 'Системная папка «Загрузки». Выберите другую — например, на другом диске';
      const dlReset = $('#dlDirReset');
      if (dlReset) dlReset.hidden = !dlDir;
      ax.translate.syncSheet();
      ax.adblock.syncSheet();
      ax.shield.syncSheet();
      ax.perms.syncSheet();
      ax.passwords.syncSheet();
      ax.webApps.syncSheet();
      mem.sync();
      helper.mirror();
    }
  }

  function syncUpdate(sys) {
    const u = ax.update();
    const b = $('#updSet');
    const checking = u?.phase === 'checking';
    b.disabled = checking;
    // Из Microsoft Store: обновляет сам магазин, проверять нечего.
    b.hidden = !!sys.store;
    $('#updAutoRow').hidden = !!sys.store;
    // Без проверки предлагать нечего.
    $('#updOfferRow').hidden = !!sys.store || ax.B.check_updates === false;
    b.classList.toggle('primary', !!u?.latest);
    // Бета-версии есть для Windows и Arch; на остальных системах переключатель не нужен.
    // Бета — по заявке: переключатель только у одобренных, остальным — заявка.
    const access = u?.beta_access || 'none';
    $('#betaRow').hidden = !u?.beta_available || access !== 'approved';
    $('#betaApplyRow').hidden = !u?.beta_available || access === 'approved';
    $('#betaNote').textContent = {
      none: 'Бета-версии — по заявке. Подайте её. После одобрения Bastion предложит установить бету',
      pending: 'Заявка отправлена и ждёт решения. После одобрения Bastion предложит установить бету',
      rejected: 'Заявку отклонили. Можно подать снова',
      revoked: 'Доступ к бета-тесту отозван',
    }[access] || '';
    $('#betaOpen').hidden = access === 'pending' || access === 'revoked';
    if ($('#betaOpen').hidden) $('#betaBox').hidden = true;
    $('#updRow').classList.toggle('has', !!u?.latest);
    if (u?.latest) {
      b.textContent = 'Обновить';
      $('#updNote').textContent = `Доступна версия ${u.latest}, у вас ${u.current}`;
      return;
    }
    b.textContent = checking ? 'Проверяю…' : 'Проверить';
    const current = u?.current || sys.version || '';
    $('#updNote').textContent = checking ? 'Спрашиваю у GitHub…'
      : sys.store ? `Установлена версия ${current}, обновляет Microsoft Store`
      : u?.checked === 'ok' ? `У вас последняя версия — ${current}`
      : u?.checked === 'failed' ? `Не удалось проверить: ${u.check_error}`
      : `Установлена версия ${current}`;
  }

  function syncScope(box) {
    const A = ax.A;
    const B = ax.B;
    $$('[data-key]', box).forEach((el) => {
      const v = A[el.dataset.key];
      if (el.classList.contains('seg')) $$('button', el).forEach((b) => b.classList.toggle('on', b.dataset.v === String(v)));
      else if (el.type === 'checkbox') el.checked = !!v;
      else if (document.activeElement !== el) el.value = v ?? '';
    });
    $$('[data-bkey]', box).forEach((el) => {
      const v = B[el.dataset.bkey];
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = el.dataset.bkey === 'live_tabs' ? liveToRange(v) : v;
    });
    $$('input[type=range]', box).forEach(syncRange);
    $$('[data-out]', box).forEach((el) => {
      const k = el.dataset.out;
      el.textContent = k === 'speed' ? (ax.speed() ? `×${ax.speed()}` : 'выкл') : k === 'liveSpeed' ? `×${A[k]}` : k === 'fontSize' ? `${A[k]}px` : String(A[k]);
    });
    syncProxy(box);
    $$('[data-preset]', box).forEach((b) => b.classList.toggle('on', b.dataset.preset === A.preset));
    $$('[data-accent]', box).forEach((b) => b.classList.toggle('on', b.dataset.accent.toLowerCase() === String(A.accent).toLowerCase()));
    $$('[data-layout-pick]', box).forEach((b) => b.classList.toggle('on', b.dataset.layoutPick === A.layout));
    // data-show="ключ=значение" — строка видна при этом значении (или одном из «а|б»), «ключ!=значение» — при любом другом.
    $$('[data-show]', box).forEach((el) => {
      const [k, v] = el.dataset.show.split('=');
      const not = k.endsWith('!');
      el.hidden = v.split('|').includes(String(A[not ? k.slice(0, -1) : k])) === not;
    });
    const bp = $('#bpos', box);
    if (bp && !bp.classList.contains('drag')) bp.dataset.bar = A.barPos === 'bottom' ? 'bottom' : 'top';
    const so = $('#sleepOut', box);
    if (so) { const m = +B.sleep_minutes; so.textContent = m ? `Через ${m} мин без активности` : 'Никогда'; }
    const lo = $('#liveOut', box);
    if (lo) {
      const n = +B.live_tabs;
      lo.textContent = n ? `Не больше ${n}, лишние засыпают сразу`
        : +B.sleep_minutes ? 'Без ограничения: вкладки засыпают только по таймеру' : 'Без ограничения';
    }
    syncSleepSites(box);
    syncGame(box);
    syncSearch(box);
    syncIdentity(box);
    syncDiscord(box);
    syncLook(box);
  }

  // ---------- фон окна, цвета частей, порядок ----------
  const isHex = (v) => /^#[0-9a-f]{6}$/i.test(String(v));
  // Пока свой цвет не выбран, палитра открывается на нынешнем цвете из темы, а не на чёрном.
  const THEME_COLOR = { colTab: 'var(--s1)', colOmni: 'var(--s1)', colText: 'var(--t1)', colIcons: 'var(--t2)', bgVia: 'var(--acc)' };
  function syncLook(box) {
    const A = ax.A;
    $$('.cp', box).forEach((l) => {
      const input = l.querySelector('input');
      const v = A[input.dataset.key];
      l.style.setProperty('--sw', isHex(v) ? v : 'transparent');
      if (!isHex(v) && THEME_COLOR[input.dataset.key] && document.activeElement !== input) input.value = ax.cssHex(THEME_COLOR[input.dataset.key]);
    });
    $$('[data-cpick]', box).forEach((w) => w.classList.toggle('auto', !isHex(A[w.dataset.cpick])));
    const thumb = $('#wpThumb', box);
    if (thumb) {
      const has = +A.bgImage > 0;
      thumb.style.backgroundImage = has ? `url("wallpaper.jpg?v=${Math.round(+A.bgImage)}")` : '';
      thumb.classList.toggle('none', !has);
      $('#wpClear', box).hidden = !has;
      $('#wpPick', box).textContent = has ? 'Заменить…' : 'Выбрать…';
    }
    const film = $('#wvThumb', box);
    if (film) {
      const has = +A.bgVideo > 0;
      const still = has ? Live.videoStill(A.bgVideo) : '';
      film.style.backgroundImage = still ? `url("${still}")` : '';
      film.classList.toggle('none', !has);
      $('#wvClear', box).hidden = !has;
      if (!wpSend?.video) $('#wvPick', box).textContent = has ? 'Заменить…' : 'Выбрать…';
    }
    fillScenes();
  }
  // Галерея рисуется, когда её открыли: в остальное время она не нужна.
  function fillScenes() {
    const bgs = $('#bgScenes');
    if (bgs && ax.A.bgKind === 'scene') {
      if (!bgs.firstChild && bgs.parentElement.offsetParent) {
        bgs.innerHTML = Backdrops.groups.map((g) => g.items.map((i) => `<button data-scene="${i.id}" title="${i.name}" aria-label="${i.name}"></button>`).join('')).join('');
        Backdrops.paint([...bgs.children].map((b) => [b, b.dataset.scene]));
      }
      for (const b of bgs.children) b.classList.toggle('on', b.dataset.scene === ax.A.bgScene);
    }
    const lives = $('#bgLives');
    if (lives && ax.A.bgKind === 'live') {
      if (!lives.firstChild && lives.parentElement.offsetParent) {
        lives.innerHTML = Live.groups.map((g) => g.items.map((i) => `<button data-live="${i.id}" title="${i.name}" aria-label="${i.name}"></button>`).join('')).join('');
        Live.paint([...lives.children].map((b) => [b, b.dataset.live]));
      }
      for (const b of lives.children) b.classList.toggle('on', b.dataset.live === ax.A.bgLive);
    }
  }

  // Своя картинка фона. Интерфейс сам уменьшает её до размера экрана (не больше 3840 px по
  // длинной стороне) и пересжимает в JPEG: так в профиль не попадут ни мегабайты исходника,
  // ни метаданные снимка (место съёмки, камера). В Rust — кусками, как файлы отчёта.
  const WP_CHUNK = 96 * 1024;
  let wpSend = null;
  // before — что поменять в виде, когда картинка готова (выбрали на новой вкладке).
  async function pickWallpaper(file, before) {
    if (!file) return;
    if (wpSend) { ax.toast('Подождите: прошлый файл ещё сохраняется'); return; }
    if (!/^image\//.test(file.type)) { ax.toast('Это не картинка'); return; }
    const btn = $('#wpPick');
    btn?.classList.add('busy');
    const url = URL.createObjectURL(file);
    let blob = null;
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const screenPx = Math.max(screen.width, screen.height) * (devicePixelRatio || 1);
      const k = Math.min(1, Math.min(3840, Math.max(1920, screenPx)) / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k));
      c.height = Math.max(1, Math.round(img.naturalHeight * k));
      const g = c.getContext('2d');
      // Прозрачное в PNG — цветом фона темы (в JPEG прозрачности нет).
      g.fillStyle = ax.cssHex('var(--bg)');
      g.fillRect(0, 0, c.width, c.height);
      g.drawImage(img, 0, 0, c.width, c.height);
      blob = await new Promise((done) => c.toBlob(done, 'image/jpeg', 0.9));
    } catch {
      blob = null;
    }
    URL.revokeObjectURL(url);
    if (!blob) { btn?.classList.remove('busy'); ax.toast('Эту картинку не открыть'); return; }
    wpSend = { bytes: new Uint8Array(await blob.arrayBuffer()), sent: 0, expect: 0, before };
    sendWallpaperChunk();
  }
  // Своё видео для живых обоев: файл как есть, читаем его с диска кусками.
  async function pickVideo(file, before) {
    if (!file) return;
    if (wpSend) { ax.toast('Подождите: прошлый файл ещё сохраняется'); return; }
    // Занимаем место сразу: пока файл проверяется, второй не выбрать.
    const mine = { video: true, file, sent: 0, expect: 0, before };
    wpSend = mine;
    $('#wvPick')?.classList.add('busy');
    const bad = await Live.check(file);
    if (bad) { wpSend = null; $('#wvPick')?.classList.remove('busy'); ax.toast(bad); return; }
    if (file.size > 20 * 1024 * 1024) ax.toast('Сохраняем видео, это займёт немного времени');
    sendWallpaperChunk();
  }
  async function sendWallpaperChunk() {
    const job = wpSend;
    let part;
    if (job.video) {
      try { part = new Uint8Array(await job.file.slice(job.sent, job.sent + WP_CHUNK).arrayBuffer()); } catch {
        // Файл убрали с диска посреди чтения.
        wpSend = null;
        $('#wvPick')?.classList.remove('busy');
        ax.toast('Видео не прочиталось');
        return;
      }
      const btn = $('#wvPick');
      if (btn) btn.textContent = `${Math.floor(job.sent / job.file.size * 100)}%`;
    } else part = job.bytes.subarray(job.sent, job.sent + WP_CHUNK);
    job.expect = job.sent + part.length;
    ax.send({ cmd: 'wallpaper_chunk', offset: job.sent, data: b64(part), video: !!job.video });
  }
  function clearVideo() {
    ax.send({ cmd: 'wallpaper_clear', video: true });
    Live.forget();
  }
  function onWallpaper(m) {
    if (!wpSend) return;
    const { video } = wpSend;
    const done = () => { wpSend = null; $(video ? '#wvPick' : '#wpPick')?.classList.remove('busy'); };
    if (m.error) { done(); ax.toast(m.error); return; }
    if (m.done) {
      const { before } = wpSend;
      done();
      if (video) Live.forget();
      ax.swap(() => { before?.(); ax.A.bgKind = video ? 'video' : 'image'; ax.A[video ? 'bgVideo' : 'bgImage'] = Date.now(); ax.applyAppearance(); });
      ax.saveSettings();
      return;
    }
    if (m.size !== wpSend.expect) return;
    wpSend.sent = m.size;
    const size = video ? wpSend.file.size : wpSend.bytes.length;
    if (wpSend.sent >= size) ax.send({ cmd: 'wallpaper_commit', video, size });
    else sendWallpaperChunk();
  }

  // Заливка до бегунка и пузырёк над ним.
  function syncRange(r) {
    const p = (r.value - r.min) / (r.max - r.min) || 0;
    r.style.setProperty('--fill', `${p * 100}%`);
    const wrap = r.parentElement;
    if (!wrap?.classList.contains('rng')) return;
    wrap.style.setProperty('--p', p);
    const fmt = BUBBLE[r.dataset.key || r.dataset.bkey];
    wrap.querySelector('.bub').textContent = fmt ? fmt(+r.value) : r.value;
  }

  // Сайты без сна: свежие сверху, у каждого крестик «снова усыплять».
  let nsKey = '';
  function syncSleepSites(box) {
    const el = $('#nsList', box);
    if (!el) return;
    const list = sleepSites(ax.B);
    const key = JSON.stringify(list);
    if (key === nsKey) return;
    nsKey = key;
    el.innerHTML = list.length
      ? list.slice().reverse().map((s) => row(esc(s), '', `<button class="ib sm" data-ns-rm="${esc(s)}" title="Снова усыплять на этом сайте">${icon('x')}</button>`)).join('')
      : row('Пока ни одного сайта', 'Или правой кнопкой по вкладке — «Не усыплять на этом сайте»', '');
  }
  // Игровой режим: идёт ли игра, говорит Rust; списки программ — в настройках.
  let game = { on: false, exe: '', sure: false };
  function onGame(m) {
    game = { on: !!m.on, exe: String(m.exe || ''), sure: !!m.sure };
    if (built) syncGame(sheet);
  }
  const gameList = (key) => (Array.isArray(ax.B[key]) ? ax.B[key] : []);
  let gameKey = '';
  function syncGame(box) {
    const el = $('#gameList', box);
    if (!el) return;
    // Что на экране, Bastion видит только на Windows.
    $('#gameBox', box).hidden = ax.system().platform !== 'windows';
    const on = ax.B.game_mode !== false;
    $('#gameNote', box).textContent = +ax.B.sleep_minutes
      ? 'Запустили игру — фоновые вкладки, спрятанные мини-приложения и панель ИИ сразу засыпают, не дожидаясь срока выше. Вкладки со звуком, загрузкой, недописанным текстом и сайты с доступом к микрофону остаются'
      : 'Запустили игру — Bastion переходит в экономный режим. Вкладки не засыпают: вы выключили сон вкладок выше';
    const [apps, not] = [gameList('game_apps'), gameList('game_ignore')];
    const now = $('#gameNow', box);
    now.hidden = !on || (!game.on && !game.exe) || not.includes(game.exe);
    $('b', now).textContent = game.sure || apps.includes(game.exe) ? (game.on ? 'Сейчас идёт игра' : 'Последняя игра') : 'Похоже на игру';
    $('small', now).textContent = !game.exe ? 'Программа на весь экран' : game.sure || apps.includes(game.exe) ? game.exe : `${game.exe} была на весь экран. Вкладки из-за неё не засыпают`;
    $('[data-act=game-not]', now).hidden = !game.exe;
    // Незнакомая программа на весь экран: вкладки не усыпляет, пока её не назовут игрой.
    $('[data-act=game-yes]', now).hidden = !game.exe || !!game.sure || apps.includes(game.exe);
    $('#gameAdd', box).hidden = !on;
    el.hidden = !on;
    const key = JSON.stringify([apps, not]);
    if (key === gameKey) return;
    gameKey = key;
    const item = (s, list, note) => row(esc(s), note, `<button class="ib sm" data-game-rm="${esc(s)}" data-list="${list}" title="Убрать из списка">${icon('x')}</button>`);
    el.innerHTML = [...apps.slice().reverse().map((s) => item(s, 'game_apps', 'Всегда игра')), ...not.slice().reverse().map((s) => item(s, 'game_ignore', 'Не игра'))].join('')
      || row('Игры Bastion узнаёт сам', 'Из Steam, Epic Games и других магазинов, те, что помнит Windows, а программу на весь экран предложит назвать игрой. Не узнал — впишите имя программы', '');
  }
  function setGame(exe, to) {
    const other = to === 'game_apps' ? 'game_ignore' : 'game_apps';
    if (!gameList(to).includes(exe)) {
      if (gameList(to).length >= MAX_GAME_APPS) { ax.toast(`Не больше ${MAX_GAME_APPS} программ: уберите лишние`); return false; }
      ax.B[to] = [...gameList(to), exe];
    }
    ax.B[other] = gameList(other).filter((s) => s !== exe);
    ax.saveSettings(true);
    ax.refresh();
    return true;
  }
  function addGame() {
    const input = $('#gameIn');
    const exe = gameExe(input.value);
    input.classList.toggle('bad', !exe);
    if (!exe) { ax.toast('Впишите имя программы, например cs2.exe'); input.focus(); return; }
    if (setGame(exe, 'game_apps')) { input.value = ''; ax.toast(`${exe} теперь считается игрой`); }
  }
  function removeGame(exe, list) {
    ax.B[list] = gameList(list).filter((s) => s !== exe);
    ax.saveSettings(true);
    ax.refresh();
  }
  // Cookie сайта. Сами cookie сюда не приходят: копирует, вставляет и удаляет Rust.
  let cookieAsk = null;
  function toggleCookies(on) {
    // Кнопка могла быть и в ответе помощника: показываем сам раздел.
    if (sheet.classList.contains('searching')) { $('#setFind').value = ''; filter(''); }
    if (section !== 'data') ax.openSettings('data');
    const box = $('#ckBox', sheet);
    box.hidden = on == null ? !box.hidden : !on;
    askCookies(null);
    $('#ckOpen', sheet).textContent = box.hidden ? 'Открыть' : 'Свернуть';
    if (box.hidden) return;
    // Сайты открытых вкладок — чтобы не набирать; открыт один — он уже в поле.
    const sites = [...new Set(ax.tabs().map((t) => (/^https?:/.test(t.url) ? sleepSite(t.url) : null)).filter(Boolean))].slice(0, 12);
    $('#ckSites', sheet).innerHTML = sites.map((s) => `<button class="chip" data-cksite="${esc(s)}"><span>${esc(s)}</span></button>`).join('');
    const input = $('#ckIn', sheet);
    if (!input.value && sites.length === 1) input.value = sites[0];
    box.scrollIntoView({ block: 'nearest' });
    input.focus();
  }
  // Сначала — чем это грозит: чужие просьбы «скопируй и пришли cookie» — частый обман.
  function askCookies(what) {
    const box = $('#ckAsk', sheet);
    cookieAsk = null;
    box.hidden = true;
    $('#ckDone', sheet).hidden = true;
    if (!what) return;
    const input = $('#ckIn', sheet);
    const site = sleepSite(input.value);
    input.classList.toggle('bad', !site);
    if (!site) { ax.toast(input.value.trim() ? 'Не похоже на адрес сайта' : 'Впишите сайт, например youtube.com'); input.focus(); return; }
    cookieAsk = { what, site };
    const [title, note, yes] = {
      copy: [`Скопировать cookie ${site}?`, 'С этими cookie любой войдёт в ваш аккаунт без пароля и кода. Никому их не отправляйте, даже если просит «поддержка». Через 2 минуты буфер обмена очистится.', 'Скопировать'],
      paste: [`Вставить cookie ${site} из буфера обмена?`, 'Нынешний вход на этот сайт заменится входом из буфера. Вставляйте только свои cookie: с чужими вы окажетесь в чужом аккаунте.', 'Вставить'],
      delete: [`Удалить cookie ${site}?`, 'Вы выйдете из аккаунта на этом сайте и всех его поддоменах, а его настройки могут сброситься. Другие сайты это не затронет.', 'Удалить'],
    }[what];
    $('#ckAskTitle', sheet).textContent = title;
    $('#ckAskNote', sheet).textContent = note;
    $('#ckYes', sheet).textContent = yes;
    box.hidden = false;
    box.scrollIntoView({ block: 'nearest' });
  }
  // Firefox и Zen хранят cookie без шифрования: только из них и можно забрать все входы.
  const COOKIE_BROWSERS = ['firefox', 'zen'];
  function syncCookiesFrom(list) {
    const html = list.filter((b) => COOKIE_BROWSERS.includes(b.id)).map((b) => row(`Входы из ${esc(b.from)}`,
      'Войти в Bastion на все сайты, где вы уже вошли там',
      `<button class="btn" data-act="ck-from" data-browser="${esc(b.id)}">Перенести</button>`)).join('');
    const box = $('#ckFrom', sheet);
    if (box.dataset.key === html) return;
    box.dataset.key = html;
    box.innerHTML = html;
  }
  function askCookiesFrom(id) {
    const b = browsers().find((x) => x.id === id);
    if (!b) return;
    askCookies(null);
    cookieAsk = { what: 'from', browser: id };
    $('#ckAskTitle', sheet).textContent = `Перенести все входы из ${b.from}?`;
    $('#ckAskNote', sheet).textContent = `Если на сайт вы вошли и здесь, и там, останется вход из ${b.from}. Данные никуда не отправляются, в самом ${b.from} ничего не изменится. Некоторые сайты могут попросить войти заново.`;
    $('#ckYes', sheet).textContent = 'Перенести';
    const box = $('#ckAsk', sheet);
    box.hidden = false;
    box.scrollIntoView({ block: 'nearest' });
  }
  function runCookies() {
    if (cookieAsk?.what === 'from') {
      ax.send({ cmd: 'cookies_from', browser: cookieAsk.browser });
      askCookies(null);
      cookiesDone({ text: 'Переносим…' });
      return;
    }
    if (cookieAsk) ax.send({ cmd: `cookies_${cookieAsk.what}`, site: cookieAsk.site });
    askCookies(null);
  }
  // Чем кончилось: в строке адреса такая фраза не помещается.
  function cookiesDone(m) {
    if (!built) return;
    const row = $('#ckDone', sheet);
    $('b', row).textContent = m.text || '';
    row.hidden = !m.text;
    row.scrollIntoView({ block: 'nearest' });
  }
  function addSleepSite() {
    const input = $('#nsIn');
    const v = input.value.trim();
    const site = sleepSite(v);
    input.classList.toggle('bad', !site);
    if (!site) { ax.toast(v ? 'Не похоже на адрес сайта' : 'Впишите сайт, например youtube.com'); input.focus(); return; }
    const list = sleepSites(ax.B);
    const has = list.find((s) => site === s || site.endsWith(`.${s}`));
    if (has) {
      input.value = '';
      ax.toast(has === site ? `${site} уже в списке` : `${site} и так не засыпает: в списке есть ${has}`);
      return;
    }
    if (list.length >= MAX_SLEEP_SITES) { ax.toast(`Не больше ${MAX_SLEEP_SITES} сайтов: уберите лишние`); return; }
    ax.B.no_sleep_sites = [...list, site];
    input.value = '';
    ax.saveSettings(true);
    ax.refresh();
    ax.toast(`Вкладки ${site} не будут засыпать`);
  }
  function removeSleepSite(site) {
    ax.B.no_sleep_sites = sleepSites(ax.B).filter((s) => s !== site);
    ax.saveSettings(true);
    ax.refresh();
  }

  // Сайты напрямую: тот же список, но маршрут решает SOCKS-релей.
  const bypassSites = (b) => (Array.isArray(b?.proxy_bypass) ? b.proxy_bypass : []);
  let bpKey = '';
  function syncBypass(box) {
    const el = $('#pxBypassList', box);
    if (!el) return;
    const list = bypassSites(ax.B);
    const key = JSON.stringify(list);
    if (key === bpKey) return;
    bpKey = key;
    el.innerHTML = list.length
      ? list.slice().reverse().map((s) => row(esc(s), '', `<button class="ib sm" data-pxb-rm="${esc(s)}" title="Снова через прокси">${icon('x')}</button>`)).join('')
      : row('Пока ни одного сайта', 'Например: yandex.ru, vk.com, gosuslugi.ru', '');
  }
  function addBypassSite() {
    const input = $('#pxBypassIn');
    const v = input.value.trim();
    const site = sleepSite(v);
    input.classList.toggle('bad', !site);
    if (!site) {
      ax.toast(v ? 'Не похоже на адрес сайта' : 'Впишите сайт, например yandex.ru');
      input.focus();
      return;
    }
    const list = bypassSites(ax.B);
    const has = list.find((s) => site === s || site.endsWith(`.${s}`));
    if (has) {
      input.value = '';
      ax.toast(has === site ? `${site} уже идёт напрямую` : `${site} уже покрыт: ${has}`);
      return;
    }
    if (list.length >= 200) {
      ax.toast('Не больше 200 сайтов: уберите лишние');
      return;
    }
    ax.B.proxy_bypass = [...list, site];
    input.value = '';
    ax.saveSettings(true);
    ax.refresh();
    ax.toast(`${site} теперь идёт напрямую, мимо прокси`);
  }
  function removeBypassSite(site) {
    ax.B.proxy_bypass = bypassSites(ax.B).filter((s) => s !== site);
    ax.saveSettings(true);
    ax.refresh();
  }

  // Выбранная поисковая система: пилюли, поле своего адреса и подписи с её именем.
  function syncSearch(box) {
    const B = ax.B;
    const id = SEARCH_ENGINES.some((e) => e.id === B.search_engine) ? B.search_engine : 'duckduckgo';
    const custom = id === 'custom' || customOpen;
    // Пока свой адрес не применён, выбранной остаётся прежняя система, а «Свой адрес» лишь обведён.
    $$('[data-engine]', box).forEach((b) => {
      const on = b.dataset.engine === id;
      b.classList.toggle('on', on);
      b.classList.toggle('open', !on && custom && b.dataset.engine === 'custom');
      b.setAttribute('aria-checked', String(on));
    });
    const name = searchEngineName(B);
    $$('.se-name', box).forEach((el) => { el.textContent = name; });
    const note = $('#seNote', box);
    if (note) note.textContent = SEARCH_ENGINES.find((e) => e.id === (custom ? 'custom' : id)).note;
    const rowC = $('#seCustomRow', box);
    if (rowC) rowC.hidden = !custom;
    const input = $('#seCustomIn', box);
    if (input && document.activeElement !== input && !input.classList.contains('bad')) input.value = B.search_custom || '';
  }

  // Подмена для сайтов: пилюли User-Agent и Referer, поля своих значений, подписи.
  // Как со своим поиском: пока своё значение не применено, выбранным остаётся прежнее.
  let uaOpen = false;
  let refOpen = false;
  function syncChoice(box, attr, list, value, open) {
    const id = list.some((e) => e.id === value) ? value : 'default';
    const custom = id === 'custom' || open;
    $$(`[${attr}]`, box).forEach((b) => {
      const v = b.getAttribute(attr);
      const on = v === id;
      b.classList.toggle('on', on);
      b.classList.toggle('open', !on && custom && v === 'custom');
      b.setAttribute('aria-checked', String(on));
    });
    return { id, custom, note: list.find((e) => e.id === (custom ? 'custom' : id)).note };
  }
  function syncIdentity(box) {
    const uaNote = $('#uaNote', box);
    if (!uaNote) return;
    const B = ax.B;
    const ua = syncChoice(box, 'data-ua', AGENTS, B.user_agent, uaOpen);
    const ref = syncChoice(box, 'data-ref', REFERERS, B.referer, refOpen);
    uaNote.textContent = ua.note;
    $('#refNote', box).textContent = ref.note;
    $('#uaCustomRow', box).hidden = !ua.custom;
    const sys = ax.system();
    const agents = Object.fromEntries(sys.agents || []);
    // Что именно увидят сайты; пока своё значение не применено — не показываем.
    const str = ua.id === 'custom' ? B.user_agent_custom : agents[ua.id] || '';
    const code = $('#uaStr', box);
    code.textContent = str;
    code.hidden = !str || (ua.custom && ua.id !== 'custom');
    // Referer меняют перехват запросов WebView2 и расширение веб-процесса WebKitGTK.
    const spoof = sys.platform === 'windows' || sys.platform === 'linux';
    $('#refRow', box).hidden = !spoof;
    $('#refCustomRow', box).hidden = !spoof || !ref.custom;
    $('#idNote', box).textContent = spoof
      ? 'Только для вкладок: панель ИИ и сам Bastion не меняются. Новые запросы идут с подменой сразу, открытые страницы получат новый User-Agent после обновления. Если сайт перестал пускать или показывать картинки — верните «Как есть».'
      : 'Только для вкладок: панель ИИ и сам Bastion не меняются. Открытые страницы получат новый User-Agent после обновления.';
    for (const [id, v] of [['uaCustomIn', B.user_agent_custom], ['refCustomIn', B.referer_custom]]) {
      const input = $(`#${id}`, box);
      if (document.activeElement !== input && !input.classList.contains('bad')) input.value = v || '';
    }
  }
  // ---------- статус в Discord ----------
  // «Свой текст» нажат, но текста ещё нет: поле открыто, показывается прежнее.
  let dcTextOpen = false;
  let DC = { status: { state: 'off' } };
  function onDiscord(m) {
    DC = m;
    if (built) syncDiscord(sheet);
  }
  function syncDiscord(box) {
    const status = $('#dcStatus', box);
    if (!status) return;
    const B = ax.B;
    const s = DC.status || {};
    status.textContent = !B.discord ? 'Друзья увидят в вашем профиле, что вы сидите в Bastion. Окна инкогнито туда не попадают'
      : s.state === 'connected' ? (s.user ? `Подключено: ${s.user}` : 'Подключено')
      : s.state === 'bad_id' ? 'Discord не принял Bastion. Попробуем снова через несколько минут'
      : s.state === 'waiting' ? 'Discord не запущен. Откройте его — Bastion подключится сам'
      : 'Подключаемся к Discord…';
    $$('[data-dc]', box).forEach((r) => { r.hidden = !B.discord; });
    const picked = dcTextOpen ? 'text' : B.discord_show;
    $$('[data-dc-show]', box).forEach((b) => {
      const on = b.dataset.dcShow === B.discord_show;
      b.classList.toggle('on', on);
      b.classList.toggle('open', !on && b.dataset.dcShow === picked);
      b.setAttribute('aria-checked', String(on));
    });
    $('#dcNote', box).textContent = (DISCORD_SHOW.find((e) => e.id === picked) || DISCORD_SHOW[0]).note;
    $('#dcTextRow', box).hidden = !B.discord || picked !== 'text';
    const input = $('#dcTextIn', box);
    if (document.activeElement !== input && !input.classList.contains('bad')) input.value = B.discord_text || '';
  }
  function pickDiscordShow(id) {
    dcTextOpen = id === 'text';
    if (dcTextOpen && !ax.B.discord_text) { sync(); $('#dcTextIn')?.focus(); return; }
    ax.B.discord_show = id;
    ax.saveSettings(true);
    ax.refresh();
  }
  function applyDiscordText() {
    const input = $('#dcTextIn');
    const v = input.value.replace(/\s+/g, ' ').trim();
    const ok = v.length >= 2;
    input.classList.toggle('bad', !ok);
    if (!ok) { ax.toast('Нужно хотя бы два знака'); input.focus(); return; }
    Object.assign(ax.B, { discord_text: v, discord_show: 'text' });
    dcTextOpen = true;
    input.blur();
    ax.saveSettings(true);
    ax.refresh();
    ax.toast('Текст статуса применён');
  }
  function pickAgent(id) {
    uaOpen = id === 'custom';
    if (uaOpen && !agentOk(ax.B.user_agent_custom)) { sync(); $('#uaCustomIn')?.focus(); return; }
    ax.B.user_agent = id;
    ax.saveSettings(true);
    ax.refresh();
  }
  function pickReferer(id) {
    refOpen = id === 'custom';
    if (refOpen && !refererOk(ax.B.referer_custom)) { sync(); $('#refCustomIn')?.focus(); return; }
    ax.B.referer = id;
    ax.saveSettings(true);
    ax.refresh();
  }
  function applyCustomAgent() {
    const input = $('#uaCustomIn');
    const v = input.value.trim();
    const ok = agentOk(v);
    input.classList.toggle('bad', !ok);
    if (!ok) { ax.toast(v ? 'Только латиница, цифры и знаки, до 512' : 'Впишите строку User-Agent'); input.focus(); return; }
    Object.assign(ax.B, { user_agent_custom: v, user_agent: 'custom' });
    uaOpen = true;
    ax.saveSettings(true);
    ax.refresh();
    input.blur();
    ax.toast('Свой User-Agent применён');
  }
  function applyCustomReferer() {
    const input = $('#refCustomIn');
    const v = input.value.trim();
    const ok = refererOk(v);
    input.classList.toggle('bad', !ok);
    if (!ok) { ax.toast('Нужен адрес сайта, например https://www.google.com/'); input.focus(); return; }
    Object.assign(ax.B, { referer_custom: v, referer: 'custom' });
    refOpen = true;
    ax.saveSettings(true);
    ax.refresh();
    input.blur();
    ax.toast('Свой Referer применён');
  }

  function pickEngine(id) {
    if (id === 'custom') {
      customOpen = true;
      if (searchTemplateOk(ax.B.search_custom)) { setEngine('custom'); return; }
      sync();
      $('#seCustomIn')?.focus();
      return;
    }
    customOpen = false;
    setEngine(id);
  }
  function setEngine(id) {
    ax.B.search_engine = id;
    ax.saveSettings(true);
    ax.refresh();
  }
  function applyCustomSearch() {
    const input = $('#seCustomIn');
    const v = input.value.trim();
    const ok = searchTemplateOk(v);
    input.classList.toggle('bad', !ok);
    if (!ok) {
      ax.toast(!v.includes('%s') ? 'Поставьте %s на место запроса' : 'Нужен адрес сайта, начиная с https://');
      input.focus();
      return;
    }
    ax.B.search_custom = v;
    customOpen = true;
    setEngine('custom');
    input.blur();
    ax.toast(`Поиск: ${searchEngineName(ax.B)}`);
  }

  // ---------- общие обработчики для листа и приветствия ----------
  const readVal = (el) => (el.type === 'checkbox' ? el.checked : el.type === 'range' ? parseFloat(el.value) : el.value);

  // Палитра цвета и ползунки шлют input на каждое движение мыши, а применить вид — это
  // стили всего окна, раскладка и сверка всех настроек. Окошко палитры работает в том же
  // потоке, что и интерфейс: применяй вид на каждое событие — поток не успевает, палитра
  // получает мышь с опозданием, и точка отстаёт от курсора (#105). Поэтому такие
  // значения применяются не чаще раза в кадр, последним из пришедших.
  const live = new Map();
  let liveQueued = false;
  function applyLive(el) {
    live.set(el.dataset.key, el);
    if (liveQueued) return;
    liveQueued = true;
    requestAnimationFrame(() => {
      liveQueued = false;
      const els = [...live.values()];
      live.clear();
      for (const x of els) ax.setA(x.dataset.key, readVal(x));
    });
  }

  function onInput(e) {
    const el = e.target;
    if (el.id === 'wpFile') return;
    if (feat.onInput(el)) return;
    if (el.id === 'torSwitch') { ax.send({ cmd: 'tor', on: el.checked }); return; }
    if (el.id === 'pxSwitch') {
      if (!PX.ready || PX.kind !== proxyMode()) { syncProxy(sheet); return; }
      // Выключили WARP здесь — значит, совсем: щит, оставленный щитом же, прячется.
      if (!el.checked && PX.kind === 'warp') ax.keepNetBtn(false);
      ax.send({ cmd: 'proxy', on: el.checked });
      return;
    }
    if (el.dataset.extensionToggle) {
      requestExtensions({ cmd: 'extension_toggle', id: el.dataset.extensionToggle, on: el.checked });
      return;
    }
    if (el.id === 'setFind') { filter(el.value); return; }
    // Сайт поменяли — вопрос был про прежний.
    if (el.id === 'ckIn') { el.classList.remove('bad'); askCookies(null); return; }
    if (['seCustomIn', 'uaCustomIn', 'refCustomIn', 'nsIn', 'gameIn', 'dcTextIn'].includes(el.id)) { el.classList.remove('bad'); return; }
    if (el.dataset.key && (el.type === 'color' || el.type === 'range')) applyLive(el);
    else if (el.dataset.key) ax.setA(el.dataset.key, readVal(el));
    else if (el.dataset.bkey) {
      const v = readVal(el);
      ax.B[el.dataset.bkey] = el.dataset.bkey === 'live_tabs' ? rangeToLive(v) : v;
      ax.saveSettings();
      ax.refresh();
      if (el.dataset.bkey === 'gpu' && (el.value === 'no_dmabuf' || el.value === 'no_compositing')) ax.toast('Перезапустите Bastion, чтобы применить. Начнёт вылетать на видео — верните «Авто»');
      else if (['force_dark', 'gpu', 'ui_cpu'].includes(el.dataset.bkey) || (el.dataset.bkey === 'shield_cookies' && ax.system().platform === 'windows')) ax.toast('Перезапустите Bastion, чтобы применить');
    }
  }

  function onClick(e) {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.sec) { $('#setFind').value = ''; filter(''); show(b.dataset.sec); return; }
    if (b.dataset.preset) {
      const p = ax.PRESETS[b.dataset.preset];
      ax.swap(() => { Object.assign(ax.A, { mode: p.mode, hue: p.hue, tint: p.tint, accent: p.accent, oled: p.oled, preset: b.dataset.preset }); ax.applyAppearance(); }, e);
      ax.saveSettings();
      return;
    }
    if (b.dataset.layoutPick) { ax.swap(() => { ax.A.layout = b.dataset.layoutPick; ax.applyAppearance(); }, e); ax.saveSettings(); return; }
    const seg = b.closest('.seg');
    // «Картинка», а своей ещё нет — сразу выбор файла (щелчок человека: окно выбора откроется).
    if (seg?.dataset.key === 'bgKind' && b.dataset.v === 'image' && !(+ax.A.bgImage > 0)) $('#wpFile', sheet)?.click();
    if (seg?.dataset.key === 'bgKind' && b.dataset.v === 'video' && !(+ax.A.bgVideo > 0)) $('#wvFile', sheet)?.click();
    if (seg?.dataset.key && b.dataset.v) {
      const key = seg.dataset.key;
      ax.swap(() => { ax.A[key] = b.dataset.v; if (key === 'mode') ax.A.preset = 'custom'; ax.applyAppearance(); }, e);
      ax.saveSettings();
      return;
    }
    if (b.dataset.scene) { ax.setA('bgScene', b.dataset.scene); return; }
    if (b.dataset.live) { ax.setA('bgLive', b.dataset.live); return; }
    if (b.dataset.accent) { ax.setA('accent', b.dataset.accent); return; }
    if (b.dataset.engine) { pickEngine(b.dataset.engine); return; }
    if (b.dataset.ua) { pickAgent(b.dataset.ua); return; }
    if (b.dataset.dcShow) { pickDiscordShow(b.dataset.dcShow); return; }
    if (b.dataset.ref) { pickReferer(b.dataset.ref); return; }
    if (b.dataset.cksite) { $('#ckIn', sheet).value = b.dataset.cksite; $('#ckIn', sheet).classList.remove('bad'); askCookies(null); return; }
    if (b.dataset.gameRm) { removeGame(b.dataset.gameRm, b.dataset.list); return; }
    if (b.dataset.nsRm) { removeSleepSite(b.dataset.nsRm); return; }
    if (b.dataset.pxbRm) { removeBypassSite(b.dataset.pxbRm); return; }
    if (b.dataset.px) { pickProxy(b.dataset.px); return; }
    if (b.dataset.tor) { pickTor(b.dataset.tor); return; }
    switch (b.dataset.act) {
      case 'close': close(); break;
      case 'search-custom': applyCustomSearch(); break;
      case 'ua-custom': applyCustomAgent(); break;
      case 'dc-text': applyDiscordText(); break;
      case 'ref-custom': applyCustomReferer(); break;
      case 'cookies': toggleCookies(); break;
      case 'ck-copy': askCookies('copy'); break;
      case 'ck-paste': askCookies('paste'); break;
      case 'ck-delete': askCookies('delete'); break;
      case 'ck-from': askCookiesFrom(b.dataset.browser); break;
      case 'ck-yes': runCookies(); break;
      case 'ck-no': askCookies(null); break;
      case 'ns-add': addSleepSite(); break;
      case 'game-add': addGame(); break;
      case 'game-yes': if (game.exe) setGame(game.exe, 'game_apps'); break;
      case 'game-not': if (game.exe) setGame(game.exe, 'game_ignore'); break;
      case 'px-bypass-add': addBypassSite(); break;
      case 'tor-circuit': ax.send({ cmd: 'tor_circuit' }); break;
      case 'tor-apply': applyBridges(); break;
      case 'warp-install': ax.send({ cmd: 'proxy_setup' }); break;
      case 'warp-cancel': ax.send({ cmd: 'proxy_setup_cancel' }); break;
      case 'warp-unkeep': ax.keepNetBtn(false); syncProxy(sheet); break;
      case 'warp-terms': ax.send({ cmd: 'new_tab', input: 'https://www.cloudflare.com/application/terms/' }); break;
      case 'warp-privacy': ax.send({ cmd: 'new_tab', input: 'https://www.cloudflare.com/application/privacypolicy/' }); break;
      case 'ext-tab': showExtTab(b.dataset.extTab); break;
      case 'xg-install': case 'xg-remove': gallery.act(b); break;
      case 'extension-store':
        ax.send({ cmd: 'new_tab', input: 'https://chromewebstore.google.com/category/extensions' });
        break;
      case 'extension-store-firefox':
        ax.send({ cmd: 'new_tab', input: 'https://addons.mozilla.org/ru/firefox/extensions/' });
        break;
      case 'extension-load': {
        const input = $('#extFolder', sheet);
        if (input.value.trim()) requestExtensions({ cmd: 'extension_load', folder: input.value.trim() });
        else input.focus();
        break;
      }
      case 'extension-open':
        ax.openExtension(b.dataset.extensionId);
        break;
      case 'extension-remove':
        requestExtensions({ cmd: 'extension_remove', id: b.dataset.extensionId });
        break;
      case 'px-apply': applyProxy(); break;
      // Своя картинка фона остаётся у владельца: в тексте темы её нет. Как и щит WARP
      // и новая вкладка: там заметки и дела.
      case 'copy': ax.copyText(JSON.stringify({ ...ax.A, bgImage: undefined, bgVideo: undefined, webappsLast: undefined, netBtnKept: undefined, ntLayout: undefined }, null, 2)); ax.toast('Тема скопирована'); break;
      case 'import-toggle': { const box = $('.import-box', sheet); box.hidden = !box.hidden; break; }
      case 'import-apply': importTheme(); break;
      case 'reset':
        if (+ax.A.bgImage > 0) ax.send({ cmd: 'wallpaper_clear' });
        if (+ax.A.bgVideo > 0) clearVideo();
        ax.swap(() => { ax.resetAppearance(); }, e); ax.saveSettings(); ax.toast('Настройки вида сброшены'); break;
      case 'col-clear': ax.setA(b.dataset.k, ''); break;
      case 'wp-pick': $('#wpFile', sheet).click(); break;
      case 'wp-clear':
        ax.send({ cmd: 'wallpaper_clear' });
        ax.swap(() => { ax.A.bgImage = 0; ax.A.bgKind = 'theme'; ax.applyAppearance(); }, e);
        ax.saveSettings();
        break;
      case 'wv-pick': $('#wvFile', sheet).click(); break;
      case 'wv-clear':
        clearVideo();
        ax.swap(() => { ax.A.bgVideo = 0; ax.A.bgKind = 'theme'; ax.applyAppearance(); }, e);
        ax.saveSettings();
        break;
      case 'nt-tune': ax.customizeNewtab(); break;
      case 'bar-tune': ax.customizeBar(b.dataset.tab); break;
      case 'import': startImport(b.dataset.browser || onbPick); break;
      case 'install': ax.send({ cmd: 'install' }); b.classList.add('busy'); break;
      case 'default': ax.send({ cmd: 'open_default_apps' }); break;
      case 'notes': ax.openNotes(); break;
      case 'update':
        if (ax.update()?.latest) ax.openUpdate();
        else ax.send({ cmd: 'update_check' });
        break;
      case 'history': ax.openHistory(true); break;
      case 'tasks': ax.openTasks(); break;
      case 'downloads': ax.openDownloads(); break;
      case 'dl-dir': ax.send({ cmd: 'downloads_folder_pick' }); break;
      case 'dl-dir-reset': ax.send({ cmd: 'downloads_folder_reset' }); break;
      case 'privacy': ax.send({ cmd: 'new_tab', input: PRIVACY_URL }); close(); break;
      case 'license': ax.send({ cmd: 'new_tab', input: LICENSE_URL }); close(); break;
      case 'beta-open': { const box = $('#betaBox'); box.hidden = !box.hidden; if (!box.hidden) $('#betaContact').focus(); break; }
      case 'beta-cancel': $('#betaBox').hidden = true; break;
      case 'beta-send': {
        const contact = $('#betaContact').value.trim();
        if (!contact) { $('#betaContact').classList.add('bad'); $('#betaContact').focus(); break; }
        $('#betaContact').classList.remove('bad');
        ax.send({ cmd: 'beta_apply', contact, about: $('#betaAbout').value.trim() });
        $('#betaBox').hidden = true;
        break;
      }
      case 'bug-open': toggleBug(); break;
      case 'bug-cancel': toggleBug(false); break;
      case 'bug-send': sendBug(); break;
      case 'bug-attach': $('#bugPick').click(); break;
      case 'bug-unattach': unattach(+b.dataset.slot); break;
      default: break;
    }
  }

  // ---------- «Сообщить о проблеме» ----------
  // Журнал читает и чистит Rust: интерфейс знает только, сколько его уйдёт.
  function toggleBug(on) {
    const box = $('#bugBox');
    box.hidden = on === undefined ? !box.hidden : !on;
    if (box.hidden) return;
    ax.send({ cmd: 'report_info' });
    // Форма целиком на виду, с кнопкой «Отправить».
    requestAnimationFrame(() => {
      $('#bugText')?.focus({ preventScroll: true });
      box.scrollIntoView({ block: 'nearest', behavior: ax.speed() ? 'smooth' : 'auto' });
    });
  }
  function sendBug() {
    const input = $('#bugText');
    const text = input.value.trim();
    // Ctrl+Enter, пока отчёт ещё уходит, не шлёт его второй раз.
    if ($('#bugSend').classList.contains('busy')) return;
    if (!text) { ax.toast('Опишите, что не работает'); input.focus(); return; }
    $('#bugSend').classList.add('busy');
    // Файлы ещё переписываются в Bastion — отчёт уйдёт, как только они допишутся.
    if (bugFiles.some((f) => f.state === 'wait' || f.state === 'copy')) { bugSendLater = true; return; }
    const files = bugFiles.filter((f) => f.state === 'ok').map((f) => ({ slot: f.slot, name: f.name }));
    ax.send({ cmd: 'report', text, log: $('#bugLog').checked, files });
  }

  // Файлы к отчёту. Интерфейс читает их сам и передаёт в Rust кусками (base64):
  // следующий кусок — после ответа на предыдущий. Rust ещё раз проверяет тип по
  // первым байтам, а перед отправкой убирает у фото и видео место съёмки.
  let bugFiles = [];
  let bugSlot = 0;
  let bugCopying = null;
  let bugSendLater = false;
  function bugKind(f) {
    const ext = (f.name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
    const type = (f.type || '').toLowerCase();
    if (/heic|heif/.test(type) || ext === 'heic' || ext === 'heif') return 'heic';
    if (/^image\/(png|jpeg|gif|webp|avif)$/.test(type) || /^(png|jpe?g|gif|webp|avif)$/.test(ext)) return 'image';
    if (/^video\//.test(type) || /^(mp4|m4v|mov|webm|mkv|3gp)$/.test(ext)) return 'video';
    if (/^text\//.test(type) || /^(txt|log|json|md|csv)$/.test(ext)) return 'text';
    return '';
  }
  function attach(list) {
    const box = $('#bugBox');
    if (!list?.length || !box || box.hidden) return;
    let total = bugFiles.reduce((n, f) => n + f.size, 0);
    for (const file of list) {
      const kind = bugKind(file);
      let why = '';
      if (bugFiles.length >= BUG_MAX_FILES) why = `Не больше ${BUG_MAX_FILES} файлов`;
      else if (kind === 'heic') why = 'HEIC не открыть в браузере — сохраните фото как JPG или PNG';
      else if (!kind) why = `«${file.name}» не приложить: подойдут фото, снимки экрана, видео и текст`;
      else if (!file.size) why = `«${file.name}» пустой`;
      else if (total + file.size > BUG_MAX_MB * 1024 * 1024) why = `Файлы вместе — не больше ${BUG_MAX_MB} МБ`;
      if (why) { ax.toast(why); if (bugFiles.length >= BUG_MAX_FILES) break; continue; }
      // Место по кругу: ответ про убранный файл не спутать с новым на том же месте.
      while (bugFiles.some((f) => f.slot === bugSlot)) bugSlot = (bugSlot + 1) % BUG_SLOTS;
      // Снимок из буфера обмена приходит как image.png.
      const name = /^image\.(png|jpe?g|gif|webp)$/i.test(file.name) ? `Снимок экрана.${file.name.split('.').pop()}` : file.name;
      bugFiles.push({ slot: bugSlot, file, name, size: file.size, kind, sent: 0, state: 'wait', url: kind === 'text' ? '' : URL.createObjectURL(file) });
      bugSlot = (bugSlot + 1) % BUG_SLOTS;
      total += file.size;
    }
    renderBugFiles();
    pumpBugFiles();
  }
  function unattach(slot) {
    const f = bugFiles.find((x) => x.slot === slot);
    if (!f) return;
    if (f.url) URL.revokeObjectURL(f.url);
    bugFiles = bugFiles.filter((x) => x !== f);
    if (bugCopying === f) bugCopying = null;
    if (f.state !== 'wait') ax.send({ cmd: 'report_file_drop', slot });
    renderBugFiles();
    pumpBugFiles();
  }
  function clearBugFiles() {
    for (const f of bugFiles) if (f.url) URL.revokeObjectURL(f.url);
    bugFiles = [];
    bugCopying = null;
    renderBugFiles();
  }
  const b64 = (bytes) => {
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  };
  async function pumpBugFiles() {
    if (bugCopying) return;
    const f = bugFiles.find((x) => x.state === 'wait');
    if (!f) {
      if (bugSendLater) { bugSendLater = false; $('#bugSend')?.classList.remove('busy'); sendBug(); }
      return;
    }
    bugCopying = f;
    f.state = 'copy';
    sendBugChunk(f);
  }
  async function sendBugChunk(f) {
    let bytes;
    try {
      bytes = new Uint8Array(await f.file.slice(f.sent, f.sent + BUG_CHUNK).arrayBuffer());
    } catch {
      onReportFile({ slot: f.slot, error: `«${f.name}» не прочитать — может, его переместили` });
      return;
    }
    if (bugCopying !== f) return;
    f.expect = f.sent + bytes.length;
    ax.send({ cmd: 'report_file', slot: f.slot, offset: f.sent, data: b64(bytes) });
  }
  function onReportFile(m) {
    const f = bugCopying;
    if (!f || f.slot !== m.slot) return;
    if (m.error) {
      bugCopying = null;
      if (f.url) URL.revokeObjectURL(f.url);
      bugFiles = bugFiles.filter((x) => x !== f);
      ax.toast(m.error);
      // Файл не принят — и отчёт с ним не уйдёт сам: человек решит, отправлять ли без него.
      if (bugSendLater) { bugSendLater = false; $('#bugSend')?.classList.remove('busy'); }
      renderBugFiles();
      pumpBugFiles();
      return;
    }
    if (m.size !== f.expect) return;
    f.sent = m.size;
    if (f.sent >= f.size) { f.state = 'ok'; bugCopying = null; }
    renderBugFile(f);
    if (bugCopying === f) sendBugChunk(f);
    else pumpBugFiles();
  }
  function bugThumb(f) {
    if (f.kind === 'image') return `<img src="${esc(f.url)}" alt="">`;
    if (f.kind === 'video') return `<video src="${esc(f.url)}" muted preload="metadata"></video><span class="play">${icon('play')}</span>`;
    return icon('file');
  }
  function renderBugFiles() {
    const wrap = $('#bugFiles');
    if (!wrap) return;
    wrap.hidden = !bugFiles.length;
    wrap.innerHTML = bugFiles.map((f) => `<div class="bug-file" data-slot="${f.slot}">
        <span class="th">${bugThumb(f)}</span>
        <span class="nm"><b title="${esc(f.name)}">${esc(f.name)}</b><small></small></span>
        <button class="ib sm" data-act="bug-unattach" data-slot="${f.slot}" title="Убрать">${icon('x')}</button>
        <span class="bar"><i></i></span></div>`).join('')
      + (bugFiles.length ? '<p class="bug-files-note">У фото и видео Bastion уберёт место съёмки и данные камеры. То, что видно на самом снимке, уйдёт как есть.</p>' : '');
    for (const f of bugFiles) renderBugFile(f);
    const note = $('#bugFilesNote');
    if (note) {
      const left = BUG_MAX_FILES - bugFiles.length;
      const used = bugFiles.reduce((n, x) => n + x.size, 0);
      note.textContent = bugFiles.length
        ? `${bugFiles.length} из ${BUG_MAX_FILES}, ${size(used)} из ${BUG_MAX_MB} МБ${left ? '' : ' — больше не добавить'}`
        : `Снимки экрана, фото, видео, текст — до ${BUG_MAX_FILES} файлов и ${BUG_MAX_MB} МБ. Можно перетащить сюда или вставить снимок через Ctrl+V`;
    }
  }
  function renderBugFile(f) {
    const el = $(`.bug-file[data-slot="${f.slot}"]`);
    if (!el) return;
    const done = f.state === 'ok';
    el.classList.toggle('copy', !done);
    $('small', el).textContent = done || !f.size ? size(f.size) : `${size(f.size)} · ${Math.floor((f.sent / f.size) * 100)}%`;
    $('.bar i', el).style.width = `${done ? 100 : (f.sent / f.size) * 100}%`;
  }
  function bindBugFiles() {
    const box = $('#bugBox');
    const pick = $('#bugPick');
    pick.addEventListener('change', () => { attach(Array.from(pick.files || [])); pick.value = ''; });
    const hasFiles = (e) => Array.from(e.dataTransfer?.types || []).includes('Files');
    box.addEventListener('dragover', (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      box.classList.add('drag');
    });
    box.addEventListener('dragleave', (e) => { if (!box.contains(e.relatedTarget)) box.classList.remove('drag'); });
    box.addEventListener('drop', (e) => {
      box.classList.remove('drag');
      if (!hasFiles(e)) return;
      e.preventDefault();
      attach(Array.from(e.dataTransfer.files || []));
    });
    // Снимок экрана из буфера: Win+Shift+S, PrtSc, «Копировать изображение».
    box.addEventListener('paste', (e) => {
      const files = Array.from(e.clipboardData?.files || []);
      if (!files.length || (e.clipboardData.types || []).includes('text/plain')) return;
      e.preventDefault();
      attach(files);
    });
  }
  const size = (n) => (n < 1024 ? `${n} Б` : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} КБ` : `${(n / 1024 / 1024).toFixed(1).replace('.', ',')} МБ`);
  function onReportInfo(m) {
    const note = $('#bugLogNote');
    if (!note) return;
    const n = Math.max(0, +m.log || 0);
    // Журнал WARP Rust прикладывает сам, если WARP включали недавно.
    note.textContent = n
      ? `${size(n)} — последние записи Bastion о его работе${m.warp ? ' и журнал WARP' : ''}, без адресов страниц и личных данных`
      : 'Журнал пока пуст';
  }
  // «Написать ещё» из ответа разработчика: открыть форму, когда откроются настройки.
  let wantBug = false;
  const bugSoon = () => { wantBug = true; };

  // «Ваши сообщения»: что отправили и что ответил разработчик (ui/answers.js).
  let msgsShape = '';
  function renderMsgs() {
    const box = $('#msgList');
    const list = ax.answers?.list() || [];
    const shape = JSON.stringify(list);
    if (!box || shape === msgsShape) return;
    msgsShape = shape;
    box.hidden = !list.length;
    const day = (sec) => new Date(sec * 1000).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
    box.innerHTML = list.length ? `<div class="msgs-t">Ваши сообщения</div>${list.map((m) => (m.answer
      ? `<div class="msg">${ax.answers.card(m)}</div>`
      : `<div class="msg"><div class="ans-quote"><small>Вы писали ${day(m.at)} · ответа пока нет</small><p>${esc(m.text)}</p></div></div>`)).join('')}` : '';
  }

  function onReported(m) {
    $('#bugSend')?.classList.remove('busy');
    bugSendLater = false;
    if (!built) return;
    if (!m.done) {
      // Rust уже забрал файлы под неудавшийся отчёт: для новой попытки перепишем их заново.
      for (const f of bugFiles) { f.state = 'wait'; f.sent = 0; }
      bugCopying = null;
      renderBugFiles();
      pumpBugFiles();
      return;
    }
    $('#bugText').value = '';
    clearBugFiles();
    toggleBug(false);
  }

  // ---------- WARP и прокси ----------
  // Состояние щита (net::View): галочка включает и выключает сам прокси, как и щит.
  let PX = { ready: false, on: false, state: 'absent', kind: 'warp', addr: '', env: false };
  // Чем сейчас должны идти вкладки: BASTION_PROXY важнее настроек.
  const pickedMode = () => (ax.B.proxy_mode === 'custom' ? 'custom' : 'warp');
  const proxyMode = () => (PX.env ? 'custom' : pickedMode());
  function onProxy(m) {
    PX = { ...PX, ...m };
    syncProxy(sheet);
    // Можно ли включить WARP, становится известно отсюда.
    if (onbBuilt) feat.sync(onb);
  }
  const TOR_NOTE = {
    auto: 'Сначала напрямую, а если Tor заблокирован — через встроенные мосты Snowflake и obfs4',
    direct: 'Без мостов. Быстрее всего, но провайдер видит, что вы пользуетесь Tor',
    snowflake: 'Через браузеры добровольцев. Помогает, где Tor заблокирован',
    obfs4: 'Через встроенные мосты Tor Project',
    custom: 'Через мосты, которые вы получили сами. Помогает там, где встроенные заблокированы',
  };
  // «Свои мосты» выбраны, но ещё не вписаны: показываем поле, сохраняем вместе с ними.
  let torPick = null;
  function syncTor(box) {
    const on = !!ax.system().tor;
    const mode = torPick || ax.B.tor_mode || 'auto';
    $$('[data-tor]', $('#torSeg', box)).forEach((b) => b.classList.toggle('on', b.dataset.tor === mode));
    $('#torNote', box).textContent = TOR_NOTE[mode] || '';
    $('#torBridgesRow', box).hidden = mode !== 'custom';
    const input = $('#torBridges', box);
    if (document.activeElement !== input && !torPick) input.value = ax.B.tor_bridges || '';
    // Прокси и WARP в режиме Tor не действуют.
    $$('.px-part', box).forEach((el) => { el.hidden = on; });
    const control = $('#torSwitch', box);
    control.checked = on;
    control.disabled = !on && !ax.system().tor_ready;
    $('#torChainRow', box).hidden = !on;
    const ready = PX.state === 'up' || PX.state === 'broken';
    $('#torCircuit', box).disabled = !ready;
    $('#torCircuit', box).textContent = PX.state === 'broken' ? 'Подключить новую цепочку' : 'Новая цепочка';
    if (on) $('#torChain', box).innerHTML = torChainHtml(PX);
    $('#torStatus', box).textContent = !on ? (ax.system().tor_ready ? 'Выключен. Включите — и сайты не увидят ваш адрес, а провайдер не увидит, что вы открываете. Bastion перезапустится' : 'Не установлен: скачайте установщик Bastion и запустите его, он добавит Tor')
      : PX.state === 'up' ? 'Включён и подключён'
      : PX.state === 'broken' ? 'Цепочка прервалась: браузер отключён от сети'
      : PX.state === 'down' ? `Не подключается: ${PX.error || 'пробую снова'}` : `Подключаюсь: ${PX.percent || 0}%`;
  }
  function pickTor(mode) {
    if (mode === 'custom' && !ax.B.tor_bridges) {
      torPick = mode;
      syncTor(sheet);
      $('#torBridges', sheet).focus();
      return;
    }
    torPick = null;
    ax.B.tor_mode = mode;
    syncTor(sheet);
    ax.saveSettings(true);
  }
  function applyBridges() {
    const text = $('#torBridges', sheet).value.trim();
    if (!text) { ax.toast('Впишите хотя бы один мост'); return; }
    torPick = null;
    ax.B.tor_bridges = text;
    ax.B.tor_mode = 'custom';
    syncTor(sheet);
    ax.saveSettings(true);
  }

  function syncProxy(box) {
    if ($('#torSeg', box)) syncTor(box);
    const seg = $('#pxSeg', box);
    if (!seg) return;
    const picked = pickedMode();
    const mode = proxyMode();
    const warp = mode === 'warp';
    $$('[data-px]', seg).forEach((b) => b.classList.toggle('on', b.dataset.px === picked));
    // Источник только что сменили, а Rust ещё не ответил: состояние пока прежнего.
    const fresh = PX.kind === mode;
    const s = fresh ? PX.state : '';
    $('#pxCustomRow', box).hidden = picked !== 'custom';
    $('#warpV6Row', box).hidden = picked !== 'warp';
    $('#warpInstall', box).hidden = !warp || !['absent', 'failed'].includes(s);
    $('#warpCancel', box).hidden = !warp || s !== 'installing';
    $('#warpKeepRow', box).hidden = !warp || !PX.ready || PX.on || ax.A.netBtnKept !== true;
    $('#pxSwitchName', box).textContent = warp ? 'Включить WARP' : 'Включить прокси';
    const control = $('#pxSwitch', box);
    control.checked = fresh && PX.on;
    control.disabled = !fresh || !PX.ready || s === 'restart' || s === 'restarting';
    const via = warp ? 'Cloudflare' : PX.addr.replace(/^[a-z0-9]+:[/][/]/i, '');
    $('#pxStatus', box).textContent = !fresh ? ''
      : s === 'failed' ? (PX.error || 'Установка WARP не удалась')
      : s === 'absent' ? 'Выключен. Для первого подключения установите WARP'
      : s === 'installing' ? 'Установка WARP…'
      : s === 'unset' ? 'Впишите адрес своего прокси ниже'
      : s === 'restarting' ? 'Bastion перезапускается, чтобы подключить прокси'
      : s === 'restart' ? 'Перезапустите Bastion, чтобы подключить прокси'
      : !PX.on ? 'Выключен: вкладки идут напрямую'
      : s === 'up' ? `Включён: вкладки и панель ИИ идут через ${via}`
      : s === 'down' ? (warp ? 'Включён, но не подключается — страницы не открываются' : 'Включён, но прокси не отвечает — страницы не открываются')
      : 'Включён, подключается…';
    const input = $('#pxIn', box);
    if (document.activeElement !== input) input.value = ax.B.proxy_custom || '';
    syncBypass(box);
    $('#pxNote', box).textContent = PX.env ? `Сейчас действует BASTION_PROXY: ${PX.addr} — настройки применятся без неё`
      : picked === 'warp' ? 'Бесплатно и вписывать ничего не нужно: сайты видят адрес Cloudflare, а не ваш'
      : 'Свой SOCKS5- или HTTP-прокси: впишите его адрес ниже';
  }

  let extensions = null;
  let extensionRequest = null;
  let extTab = 'bastion';
  function showExtTab(tab) {
    extTab = tab;
    for (const b of $$('[data-ext-tab]', sheet)) {
      b.classList.toggle('on', b.dataset.extTab === tab);
      b.setAttribute('aria-selected', String(b.dataset.extTab === tab));
    }
    for (const pane of $$('[data-ext-pane]', sheet)) pane.classList.toggle('on', pane.dataset.extPane === tab);
  }
  function syncExtensions(refresh = false) {
    // В режиме Tor движок запущен без расширений.
    const platform = ax.system().tor ? 'tor' : ax.system().platform;
    $('#extWindows', sheet).hidden = platform !== 'windows';
    $('#extUnavailable', sheet).hidden = !platform || platform === 'windows';
    showExtTab(extTab);
    if (platform === 'windows' && refresh) gallery.load();
    if (platform === 'windows' && (!extensions || refresh) && !extensionRequest) {
      requestExtensions({ cmd: 'extensions_list' });
    } else if (platform === 'windows' && extensions && !extensionRequest) {
      renderExtensions();
    }
  }
  function requestExtensions(message) {
    if (extensionRequest) return;
    extensionRequest = message;
    renderExtensions();
    ax.send(message);
  }
  function onExtensions(message) {
    if (!message.error) {
      extensions = message.items;
      if (built && extensionRequest?.cmd === 'extension_load') $('#extFolder', sheet).value = '';
    }
    extensionRequest = null;
    if (built) { renderExtensions(message.error); syncHistoryNote(); }
  }
  // Историю заменило расширение: Ctrl+H открывает его страницу, а кнопка здесь — свою.
  function syncHistoryNote() {
    const ext = extensions?.find((item) => item.enabled && item.replaces_history);
    $('#histExt', sheet).textContent = ext ? `. Ctrl+H сейчас открывает вместо неё расширение «${ext.name}»` : '';
  }
  function renderExtensions(error) {
    const status = $('#extStatus', sheet);
    const busy = !!extensionRequest;
    gallery.render(extensions || [], busy);
    const count = extensions?.length;
    $('[data-ext-tab=installed]', sheet).textContent = count ? `Установленные · ${count}` : 'Установленные';
    $('[data-act="extension-load"]', sheet).disabled = busy;
    const list = $('#extItems', sheet);
    const rows = new Map(Array.from(list.querySelectorAll('[data-extension-row]'), (row) => [row.dataset.extensionRow, row]));
    if (extensions?.length) $('.ext-empty', list)?.remove();
    for (const item of extensions || []) {
      let row = rows.get(item.id);
      if (!row) {
        row = document.createElement('div');
        row.className = 'srow ext-installed ext-enter';
        row.dataset.extensionRow = item.id;
        row.innerHTML = `
          <label class="ext-toggle"><input type="checkbox" class="tg" data-extension-toggle="${esc(item.id)}"> <span></span></label>
          <div class="ext-actions">
            <button type="button" class="btn" data-act="extension-open" data-extension-id="${esc(item.id)}">Открыть</button>
            <button type="button" class="btn" data-act="extension-remove" data-extension-id="${esc(item.id)}">Удалить</button>
          </div>`;
        list.append(row);
      }
      rows.delete(item.id);
      $('.ext-toggle span', row).textContent = item.name;
      const control = $('[data-extension-toggle]', row);
      if (extensionRequest?.cmd !== 'extension_toggle' || extensionRequest.id !== item.id) control.checked = item.enabled;
      control.disabled = busy;
      const open = $('[data-act="extension-open"]', row);
      open.hidden = !item.can_open;
      open.disabled = busy || !item.enabled;
      $('[data-act="extension-remove"]', row).disabled = busy;
    }
    for (const row of rows.values()) row.remove();
    if (extensions?.length === 0 && !$('.ext-empty', list)) {
      list.insertAdjacentHTML('beforeend', '<div class="srow ext-empty">Расширений пока нет. Загляните в «От Bastion» — там всё ставится одним нажатием.</div>');
    }
    status.textContent = error || '';
    status.hidden = !status.textContent;
  }

  function pickProxy(mode) {
    if (ax.B.proxy_mode === mode) return;
    ax.B.proxy_mode = mode;
    syncProxy(sheet);
    // Свой прокси без адреса — сначала адрес; сохраняем, когда его впишут.
    if (mode === 'custom' && !ax.B.proxy_custom) { $('#pxIn', sheet)?.focus(); }
    ax.saveSettings(true);
  }
  function applyProxy() {
    const input = $('#pxIn', sheet);
    if (!input) return;
    ax.B.proxy_custom = input.value.trim();
    ax.B.proxy_mode = 'custom';
    syncProxy(sheet);
    ax.saveSettings(true);
  }

  function importTheme() {
    let obj;
    try { obj = JSON.parse($('#themeJson').value); } catch { ax.toast('Это не JSON'); return; }
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) { ax.toast('Нужен объект темы'); return; }
    // Чужой CSS с загрузкой извне мог бы выдать заголовки вкладок через селекторы атрибутов:
    // такой не берём вовсе (а при применении любого CSS загрузки и так вырезаются).
    const css = typeof obj.customCss === 'string' && obj.customCss.trim() ? obj.customCss : '';
    const external = !!css && ax.cssLoads(css);
    if (external) delete obj.customCss;
    ax.swap(() => { ax.mergeAppearance(obj); });
    ax.saveSettings();
    $('.import-box', sheet).hidden = true;
    // Свой CSS меняет вид самого браузера: о нём стоит знать, даже если он безобиден.
    ax.toast(external ? 'Тема применена без своего CSS: в нём загрузка извне'
      : css ? 'Тема применена вместе со своим CSS — проверьте его, если тема не ваша' : 'Тема применена');
  }

  // ---------- перенос из других браузеров ----------
  const browsers = () => ax.system().browsers || [];
  const mark = (b) => `<span class="bmark">${esc(MARK[b.id] || b.name.slice(0, 1))}</span>`;

  function startImport(id) {
    if (importState.busy || !browsers().some((b) => b.id === id)) return;
    importState.busy = id;
    importState.res[id] = { ok: true, text: 'Переносим…' };
    ax.send({ cmd: 'import', browser: id });
    sync();
    syncOnbImport();
  }

  let listKey = '';
  function syncImportList(list) {
    const key = JSON.stringify([list, importState]);
    if (key === listKey) return;
    listKey = key;
    $('#impList').innerHTML = list.length
      ? list.map((b, i) => {
        const res = importState.res[b.id];
        const sub = [b.profile ? `<small>Профиль «${esc(b.profile)}»</small>` : '', res ? `<small class="imp-res${res.ok ? '' : ' bad'}">${esc(res.text)}</small>` : ''].join('');
        return `<div class="srow imp-row">${mark(b)}<span class="sl"><b>${esc(b.name)}</b>${sub}</span>
          <span class="sc"><button class="btn${i === 0 ? ' primary' : ''}${importState.busy === b.id ? ' busy' : ''}" data-act="import" data-browser="${esc(b.id)}">Перенести</button></span></div>`;
      }).join('')
      : `<div class="srow"><span class="sl"><b>Других браузеров не нашлось</b><small>Bastion переносит закладки и историю из Chrome, Edge, Яндекс Браузера, Opera, Brave, Vivaldi, Firefox и Zen.</small></span></div>`;
  }

  function bindSheet() {
    sheet.addEventListener('input', onInput);
    sheet.addEventListener('click', onClick);
    bindBugFiles();
    sheet.addEventListener('keydown', (e) => {
      if (e.target.id === 'seCustomIn' && e.key === 'Enter') applyCustomSearch();
      // Enter в «Найти настройку» — тот же вопрос помощнику.
      if (e.target.id === 'setFind' && e.key === 'Enter' && e.target.value.trim()) {
        const q = e.target.value;
        e.target.value = '';
        filter('');
        show('helper');
        helper.ask(q);
      }
      if (e.target.id === 'pxIn' && e.key === 'Enter') applyProxy();
      if (e.target.id === 'bugText' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) sendBug();
      if (e.target.id === 'uaCustomIn' && e.key === 'Enter') applyCustomAgent();
      if (e.target.id === 'refCustomIn' && e.key === 'Enter') applyCustomReferer();
      if (e.target.id === 'dcTextIn' && e.key === 'Enter') applyDiscordText();
      if (e.target.id === 'nsIn' && e.key === 'Enter') addSleepSite();
      if (e.target.id === 'gameIn' && e.key === 'Enter') addGame();
      if (e.target.id === 'pxBypassIn' && e.key === 'Enter') addBypassSite();
    });
    sheet.addEventListener('pointerdown', dragBar);
    sheet.addEventListener('change', (e) => {
      if (e.target.id !== 'wpFile' && e.target.id !== 'wvFile') return;
      (e.target.id === 'wvFile' ? pickVideo : pickWallpaper)(e.target.files?.[0]);
      e.target.value = '';
    });
    sheet.addEventListener('keydown', (e) => {
      if (!e.target.matches?.('.bpos-bar')) return;
      const now = ax.A.barPos === 'bottom' ? 'bottom' : 'top';
      const to = e.key === 'ArrowDown' ? 'bottom' : e.key === 'ArrowUp' ? 'top'
        : e.key === 'Enter' || e.key === ' ' ? (now === 'bottom' ? 'top' : 'bottom') : null;
      if (!to) return;
      e.preventDefault();
      setBar(to, e.target);
    });
    // Пузырёк над ползунком держится, пока бегунок тянут, даже если мышь ушла с ползунка.
    sheet.addEventListener('pointerdown', (e) => {
      const wrap = e.target.closest?.('.rng');
      if (!wrap) return;
      wrap.classList.add('drag');
      const up = () => {
        wrap.classList.remove('drag');
        removeEventListener('pointerup', up, true);
        removeEventListener('pointercancel', up, true);
      };
      addEventListener('pointerup', up, true);
      addEventListener('pointercancel', up, true);
    });
  }

  // ---------- где панель: перетаскивание на макете ----------
  // Панель на макете едет за мышью; отпустили ближе к нижнему краю — панель окна
  // переезжает вниз (и наоборот). Щелчок без перетаскивания тоже переносит её.
  function setBar(to, at) {
    if (to === (ax.A.barPos === 'bottom' ? 'bottom' : 'top')) { sync(); return; }
    const r = at.getBoundingClientRect();
    ax.swap(() => { ax.A.barPos = to; ax.applyAppearance(); }, { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 });
    ax.saveSettings();
  }
  function dragBar(e) {
    const bar = e.target.closest?.('.bpos-bar');
    if (!bar || e.button !== 0) return;
    e.preventDefault();
    bar.focus({ preventScroll: true });
    const box = bar.parentElement;
    const zones = { top: $('.bpos-zone.t', box), bottom: $('.bpos-zone.b', box) };
    const b = box.getBoundingClientRect();
    const start = bar.getBoundingClientRect().top - b.top;
    const min = 6;
    const max = b.height - bar.offsetHeight - 6;
    const y0 = e.clientY;
    let moved = false;
    let to = box.dataset.bar;
    bar.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const dy = ev.clientY - y0;
      if (!moved && Math.abs(dy) < 4) return;
      moved = true;
      box.classList.add('drag');
      const y = Math.min(max, Math.max(min, start + dy));
      bar.style.top = `${y}px`;
      to = y + bar.offsetHeight / 2 > b.height / 2 ? 'bottom' : 'top';
      zones.top.classList.toggle('hot', to === 'top');
      zones.bottom.classList.toggle('hot', to === 'bottom');
    };
    const up = (ev) => {
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      bar.removeEventListener('pointercancel', up);
      zones.top.classList.remove('hot');
      zones.bottom.classList.remove('hot');
      if (ev.type === 'pointercancel') to = box.dataset.bar;
      else if (!moved) to = box.dataset.bar === 'bottom' ? 'top' : 'bottom';
      // Панель доезжает до своего края плавно: перетаскивание снято, а она пока там,
      // где её отпустили; в следующем кадре место ей даёт класс — и она едет.
      box.classList.remove('drag');
      box.dataset.bar = to;
      requestAnimationFrame(() => { bar.style.top = ''; });
      setBar(to, bar);
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
  }

  // Настройки — отдельная вкладка без своего webview (им нужен IPC, а у вкладок его нет).
  // Пока она активна, app.js показывает лист (open), ушли на другую вкладку — прячет (hide).
  // Закрыли саму вкладку — лист уходит плавно (leave), и только потом Rust показывает
  // страницу под ним: нативный webview перекрыл бы анимацию.
  let leaving = null;
  let afterLeave = [];
  function open(id) {
    if (!built) build();
    if (id) show(id);
    if (wantBug) { wantBug = false; toggleBug(true); }
    if (leaving) {
      // Настройки открыли снова, пока прежний лист уходил: он возвращается с начала.
      const a = leaving;
      leaving = null;
      a.cancel();
      sheet.inert = false;
      sheet.classList.remove('on');
      void sheet.offsetWidth;
    }
    if (sheet.classList.contains('on')) return;
    sheet.classList.add('on');
    $('#setBtn').classList.add('on');
    mem.watch();
    fillScenes();
    requestAnimationFrame(() => (section === 'helper' ? $('#hpIn') : $('#setFind'))?.focus({ preventScroll: true }));
  }
  function drop() {
    sheet.inert = false;
    sheet.classList.remove('on');
    $('#setBtn').classList.remove('on');
    // Галерея фонов соберётся снова, когда настройки откроют.
    $('#bgScenes')?.replaceChildren();
    $('#bgLives')?.replaceChildren();
  }
  // Переключились на другую вкладку: настройки прячутся сразу, как любая вкладка.
  function hide() {
    if (!leaving) drop();
  }
  function leave(done) {
    afterLeave.push(done);
    if (leaving) return;
    const flush = () => { const fns = afterLeave; afterLeave = []; fns.forEach((f) => f()); };
    if (!sheet.classList.contains('on')) { flush(); return; }
    $('#setBtn').classList.remove('on');
    // Уходящий лист уже не принимает ни кликов, ни ввода.
    sheet.inert = true;
    const a = sheet.animate(
      [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(10px) scale(.985)' }],
      { duration: Math.min(ax.ms(300), 800), easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' },
    );
    leaving = a;
    a.finished.then(() => {
      if (leaving !== a) return;
      leaving = null;
      drop();
      a.cancel();
    }, () => {}).finally(flush);
  }
  // × в листе и Esc закрывают саму вкладку настроек.
  function close() {
    if (isOpen()) ax.closeSettings();
  }
  const isOpen = () => sheet.classList.contains('on') && !leaving;

  // ---------- первый запуск ----------
  const STEPS = ['hello', 'look', 'mine', 'funcs', 'data', 'system', 'privacy', 'done'];
  let step = 0;
  let onbBuilt = false;
  // Шаг «mine»: виджеты и фон новой вкладки (ui/widgets.js) и готовые панели (ui/barkit.js).
  // Приветствие сдвигается к краю, а рядом виден сам браузер — всё меняется прямо в нём.
  const MINE = [['widgets', 'Виджеты'], ['bg', 'Фон'], ['bar', 'Панель']];
  const MINE_NOTE = {
    widgets: 'Щёлкните, чтобы поставить. На странице виджеты можно таскать мышью и растягивать за угол, а кнопка с палитрой меняет их вид.',
    bg: 'Картинка, градиент или своё фото для новой вкладки.',
    bar: 'Кнопки, вкладки и адресная строка: выберите готовый вариант.',
  };
  let mine = 'widgets';
  let docked = false;

  function buildOnb() {
    onb.innerHTML = `
      <div class="onb-top" data-drag><span class="grow" data-drag></span>
        <button class="ib" data-win="minimize" title="Свернуть">${icon('min')}</button>
        <button class="ib" data-win="close" title="Закрыть">${icon('x')}</button></div>
      <div class="onb-glow"></div>
      <div class="onb-card">
        <section class="step" data-step="hello">
          <div class="onb-logo">${logoSvg(112, 'onb', true)}</div>
          <h1>Bastion</h1>
          <p class="lead">Лёгкий браузер. Минимум памяти, никакого лишнего шума<br>и ИИ на расстоянии одного сочетания клавиш.</p>
          <div class="onb-actions"><button class="btn primary big" data-onb="next">Начать ${icon('arrowR')}</button></div>
        </section>
        <section class="step" data-step="look">
          <h2>Как будет выглядеть?</h2><p class="lead">Всё это можно поменять в настройках, там ещё 12 тем.</p>
          <div class="presets onb-presets">${presetCards(true)}</div>
          <div class="lcards compact">${layoutCards()}</div>
        </section>
        <section class="step onb-mine" data-step="mine">
          <h2>Сделайте Bastion своим</h2>
          <p class="lead" id="onbMineNote"></p>
          <div class="onb-mhead"><span class="seg" role="tablist" aria-label="Что настроить">${MINE.map(([v, t]) => `<button data-mine="${v}" role="tab">${t}</button>`).join('')}</span>
            <button class="btn ghost" id="onbMineUndo" title="Отменить последнее" aria-label="Отменить последнее">${icon('undo')}</button></div>
          <div class="onb-mbody" id="onbMine"><div class="onb-mbar" id="onbMineBar" hidden></div></div>
        </section>
        <section class="step onb-funcs" data-step="funcs">
          <h2>Какие функции включить?</h2>
          <p class="lead">Выключите лишнее — и его кнопки не будет возле адресной строки. Вернуть можно в «Настройки → Функции».</p>
          ${feat.tiles()}
          ${feat.netTiles()}
        </section>
        <section class="step" data-step="data">
          <div class="step-ic">${icon('download')}</div>
          <h2 id="onbImpTitle">Перенести из другого браузера?</h2>
          <p class="lead" id="onbImpLead"></p>
          <div class="onb-pick" id="onbPick"></div>
          <div class="onb-list" id="onbImpList"><span>${icon('check')}Закладки со всеми папками</span><span>${icon('check')}История — для подсказок и плиток</span><span class="muted">${icon('lock')}Пароли и входы — нет: браузеры не отдают их другим программам</span></div>
          <div class="onb-result" id="onbImport"></div>
          <div class="onb-actions"><button class="btn primary big" data-act="import" id="onbImpBtn">Перенести</button><button class="btn ghost big" data-onb="next" id="onbImpSkip">Пропустить</button></div>
        </section>
        <section class="step" data-step="system">
          <div class="step-ic">${icon('monitor')}</div>
          <h2>Сделать основным?</h2>
          <p class="lead">Ссылки из Telegram, почты и других программ будут открываться в Bastion.</p>
          <div class="card onb-cardw">
            <div class="srow" id="onbInstRow"><span class="sl"><b>Установить в систему</b><small id="onbInst"></small></span><span class="sc"><button class="btn primary" data-act="install" id="onbInstBtn">Установить</button></span></div>
            <div class="srow"><span class="sl"><b>Браузер по умолчанию</b><small id="onbDef"></small></span><span class="sc"><button class="btn" data-act="default" id="onbDefBtn">Выбрать</button></span></div>
          </div>
        </section>
        <section class="step" data-step="privacy">
          <div class="step-ic">${icon('shield')}</div>
          <h2>Что Bastion отправляет</h2>
          <p class="lead">Ваши страницы, история и закладки остаются на компьютере, своего сервера у Bastion нет. Сам он обращается в сеть только за этим — и всё можно выключить.</p>
          <div class="card onb-cardw">
            ${row('Проверять обновления', 'При запуске и раз в несколько часов Bastion узнаёт у GitHub номер последней версии', toggle('data-bkey', 'check_updates'), 'id="onbUpdRow"')}
            ${row('Подсказки поиска', 'Пока вы набираете запрос, текст уходит в выбранную поисковую систему — она подсказывает популярные запросы', toggle('data-bkey', 'search_suggest'))}
            ${row('Списки фильтров рекламы', 'Раз в 4 дня Bastion скачивает свежие EasyList, EasyPrivacy, RuAdList и EasyList Cookie — только сами списки, ничего о вас', toggle('data-bkey', 'adblock_updates'))}
            ${row('Пропуск рекламы в роликах YouTube', 'Открытая база SponsorBlock подсказывает, где реклама. Ей уходят 4 знака хеша, общие для многих роликов, а не номер вашего', toggle('data-bkey', 'sponsor'))}
            ${row('Статус в Discord', 'Если запущен Discord, друзья увидят в вашем профиле, что открыт Bastion. Сайты он не показывает', toggle('data-bkey', 'discord'))}
          </div>
          <p class="onb-small">Подробно — в Настройки → Система → «Политика конфиденциальности»</p>
        </section>
        <section class="step" data-step="done">
          <div class="done-mark">${icon('check')}</div>
          <h2>Готово</h2>
          <p class="lead"><kbd>Ctrl</kbd><kbd>K</kbd> — панель ИИ, <kbd>Ctrl</kbd><kbd>,</kbd> — настройки.<br>Виджеты и фон — кнопка «Настроить» на новой вкладке.</p>
          <p class="onb-small onb-net" id="onbNet" hidden></p>
          <div class="onb-actions"><button class="btn primary big" data-onb="finish">Начать пользоваться</button></div>
        </section>
      </div>
      <div class="onb-nav">
        <button class="btn ghost" data-onb="back">${icon('arrowL')} Назад</button>
        <span class="dots">${STEPS.map((_, i) => `<i data-dot="${i}"></i>`).join('')}</span>
        <button class="btn" data-onb="next">Далее ${icon('arrowR')}</button>
      </div>`;
    onbBuilt = true;
    onb.addEventListener('input', onInput);
    onb.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.win) { ax.send({ cmd: 'window', action: b.dataset.win }); return; }
      if (b.dataset.onb === 'next') { go(step + 1); return; }
      if (b.dataset.onb === 'back') { go(step - 1); return; }
      if (b.dataset.onb === 'finish') { finishOnb(); return; }
      if (b.dataset.pick) { onbPick = b.dataset.pick; syncOnbImport(); return; }
      if (b.dataset.mine) { showMine(b.dataset.mine); return; }
      if (b.dataset.ready) { ax.barReady.pick(b.dataset.ready); syncMine(); return; }
      if (b.id === 'onbMineUndo') { (mine === 'bar' ? ax.barReady : ax.guide).undo(); syncMine(); return; }
      // Список виджетов и фонов обслуживает ui/widgets.js.
      if (b.closest('.nte-side')) return;
      if (/^warp-(terms|privacy)$/.test(b.dataset.act || '')) ax.toast('Страница ждёт во вкладке — откроется после приветствия');
      onClick(e);
    });
  }

  // Приветствие у края окна, а рядом — сам браузер: видно, что меняется.
  function aside(on) {
    onb.classList.toggle('dock', on);
    document.documentElement.classList.toggle('onb-dock', on);
    // Панель браузера здесь — только показать, как она выглядит.
    for (const id of ['row1', 'row2', 'side', 'bmbar']) document.getElementById(id).inert = on;
  }
  function dock(on) {
    if (on === docked) return;
    docked = on;
    if (!on) { ax.needNewtab(null); ax.guide.start(null); return; }
    mine = 'widgets';
    startMine();
  }
  function startMine() {
    if (!docked) return;
    if (ax.guide.start($('#onbMine'), syncMine)) showMine(mine);
    else ax.needNewtab(startMine);
  }
  function showMine(what) {
    mine = what;
    const bar = $('#onbMineBar');
    bar.hidden = what !== 'bar';
    if (what === 'bar') bar.innerHTML = ax.barReady.html();
    ax.guide.show(what === 'bar' ? null : what);
    syncMine();
  }
  function syncMine() {
    if (!docked) return;
    $('#onbMineNote').textContent = MINE_NOTE[mine];
    $$('[data-mine]', onb).forEach((b) => { const on = b.dataset.mine === mine; b.classList.toggle('on', on); b.setAttribute('aria-selected', String(on)); });
    $('#onbMineUndo').disabled = !(mine === 'bar' ? ax.barReady : ax.guide).canUndo();
    if (mine !== 'bar') return;
    const now = ax.barReady.now();
    $$('[data-ready]', onb).forEach((b) => { const on = b.dataset.ready === now; b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
  }

  function go(i) {
    step = Math.max(0, Math.min(STEPS.length - 1, i));
    $$('.step', onb).forEach((s) => s.classList.toggle('on', s.dataset.step === STEPS[step]));
    $$('[data-dot]', onb).forEach((d) => d.classList.toggle('on', +d.dataset.dot === step));
    const nav = $('.onb-nav', onb);
    nav.classList.toggle('hide', step === 0 || step === STEPS.length - 1);
    $('[data-onb=back]', nav).style.visibility = step > 1 ? 'visible' : 'hidden';
    aside(['mine', 'funcs'].includes(STEPS[step]));
    dock(STEPS[step] === 'mine');
    if (STEPS[step] === 'funcs') feat.keep();
    $('.onb-card', onb).scrollTop = 0;
    syncScope(onb);
    feat.sync(onb);
    syncDone();
    syncOnbSystem();
    syncOnbImport();
  }

  function openOnboarding(at = 0) {
    if (!onbBuilt) buildOnb();
    onb.classList.add('on');
    ax.setOverlay('onb', true);
    go(at);
  }
  function finishOnb() {
    onb.classList.add('leaving');
    ax.B.onboarded = true;
    ax.saveSettings(true);
    ax.setOverlay('onb', false);
    setTimeout(() => { onb.classList.remove('on', 'leaving'); feat.finish(); }, ax.ms(450) + 30);
  }
  // Выбрали WARP или Tor — предупреждаем о перезапуске до последней кнопки.
  function syncDone() {
    const net = feat.net();
    $('#onbNet').hidden = !net;
    $('#onbNet').textContent = net === 'tor' ? 'Сейчас Bastion перезапустится и подключится к Tor.' : 'Сейчас Bastion подготовит WARP и один раз перезапустится.';
  }

  function syncOnbSystem() {
    if (!onbBuilt) return;
    const sys = ax.system();
    const win = sys.platform === 'windows';
    $('#onbInstRow').hidden = !sys.can_install;
    $('#onbUpdRow').hidden = !!sys.store;
    $('#onbInst').textContent = sys.installed ? 'Готово: Bastion в профиле и в меню «Пуск»' : 'Скопирует Bastion в профиль и добавит в меню «Пуск»';
    const btn = $('#onbInstBtn');
    btn.classList.remove('busy');
    btn.innerHTML = sys.installed ? `${icon('check')} Установлен` : 'Установить';
    btn.disabled = !!sys.installed;
    $('#onbDef').textContent = sys.default_browser
      ? 'Bastion уже браузер по умолчанию'
      : win ? 'Windows откроет параметры — выберите там Bastion' : sys.platform === 'macos' ? 'macOS спросит разрешения — подтвердите в её окошке' : 'Одна кнопка — и ссылки откроются в Bastion';
    $('#onbDefBtn').textContent = win ? 'Выбрать' : 'Сделать основным';
  }
  function syncOnbImport() {
    if (!onbBuilt) return;
    const list = browsers();
    if (!list.some((b) => b.id === onbPick)) onbPick = list[0]?.id || '';
    const one = list.length === 1 ? list[0] : null;
    $('#onbImpTitle').textContent = !list.length ? 'Других браузеров не нашлось'
      : one ? `Перенести из ${one.from}?` : 'Откуда перенести?';
    $('#onbImpLead').textContent = !list.length ? 'Начнём с чистого листа: закладки и история появятся сами, пока вы пользуетесь Bastion.'
      : one ? 'Закладки и история переедут за пару секунд. Браузер можно не закрывать.'
        : 'Нашли несколько браузеров — выберите, где ваши закладки. Браузер можно не закрывать.';
    const pick = $('#onbPick');
    pick.hidden = list.length < 2;
    pick.innerHTML = list.length < 2 ? '' : list.map((b) => {
      const done = importState.res[b.id]?.done ? ' done' : '';
      return `<button class="pick${b.id === onbPick ? ' on' : ''}${done}" data-pick="${esc(b.id)}">${mark(b)}<span>${esc(b.name)}</span><i class="ok">${icon('check')}</i></button>`;
    }).join('');
    $('#onbImpList').hidden = !list.length;
    const btn = $('#onbImpBtn');
    btn.hidden = !list.length;
    btn.classList.toggle('busy', !!importState.busy);
    $('#onbImpSkip').textContent = list.length ? 'Пропустить' : 'Далее';
    const res = importState.res[onbPick];
    // В настройках профиль подписан у браузера, здесь — в самом результате.
    $('#onbImport').textContent = res ? res.text + (res.profile ? ` (профиль «${res.profile}»)` : '') : '';
    $('#onbImport').classList.toggle('on', !!res);
    $('#onbImport').classList.toggle('bad', !!res && !res.ok);
  }

  // ---------- ответы из Rust ----------
  function onImported(m) {
    const from = browsers().find((b) => b.id === m.browser)?.from || m.name;
    importState.busy = '';
    importState.res[m.browser] = m.ok
      ? { ok: true, done: true, profile: m.profile, text: `Перенесено: ${m.bookmarks} ${plural(m.bookmarks, 'закладка', 'закладки', 'закладок')} и ${m.history} ${plural(m.history, 'страница', 'страницы', 'страниц')} истории` }
      : { ok: false, text: `Не получилось: ${m.error}` };
    ax.toast(m.ok ? `Данные из ${from} перенесены` : 'Импорт не удался');
    sync();
    syncOnbImport();
  }
  function onInstalled(m) {
    $$('[data-act=install]').forEach((b) => b.classList.remove('busy'));
    ax.toast(m.ok ? 'Bastion установлен' : `Не удалось установить: ${m.error}`);
  }
  // Только для разработки (#import:браузер): начать перенос, когда придёт список браузеров.
  let pendingImport = '';
  const importSoon = (id) => { pendingImport = id || ''; };
  function onSystem() {
    sync();
    syncOnbSystem();
    syncOnbImport();
    if (pendingImport && browsers().some((b) => b.id === pendingImport)) {
      startImport(pendingImport);
      pendingImport = '';
    }
  }

  function plural(n, one, few, many) {
    const a = n % 10, b = n % 100;
    if (a === 1 && b !== 11) return one;
    if (a >= 2 && a <= 4 && (b < 12 || b > 14)) return few;
    return many;
  }

  return { open, hide, leave, close, isOpen, sync, cookiesDone, onGame, helperPanel, quick, agentReply: (m) => helper.agentReply(m), onTasks: (m) => mem.onData(m), onGallery: (m) => gallery.onItems(m), onInstall: (busy) => gallery.onInstall(busy), onProxy, pickWallpaper, pickVideo, onExtensions, openOnboarding, onImported, onInstalled, onSystem, importSoon, onReportInfo, onReported, onReportFile, onWallpaper, onDiscord, bugSoon };
}
