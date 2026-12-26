'use strict';
// Виджеты новой вкладки и её настройка: что стоит на странице, где и на каком фоне.
//
// Пока человек ничего не менял, раскладки нет (A.ntLayout = null): часы, поиск и плитки
// стоят столбиком по центру, как всегда. Настроил — раскладка хранится во внешнем виде:
//   ntLayout = { w, h, items: [{ id, t, x, y, k, o }] }
// t — вид виджета, x и y — середина по ширине и верхний край в долях области новой вкладки,
// k — размер (1 — обычный), o — свои настройки и содержимое (текст заметки, список дел).
// w и h — область, в которой раскладку делали: в окне меньше виджеты сначала пропорционально
// уменьшаются, а если и так налезают друг на друга — встают столбиком.
//
// Часы, поиск и плитки — по одному (их разметка в index.html, плитками и поиском занят
// ui/newtab.js), остальных можно поставить несколько.
function createWidgets(ax) {
  const $ = (s) => document.querySelector(s);
  const page = $('#newtab');
  const main = $('#ntMain');
  const { esc, incognito } = ax;
  const MAX = 40;
  // Вся раскладка с заметками: настройки вида целиком Rust принимает до 96 КБ.
  const MAX_BYTES = 48 * 1024;
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const num = (v, d) => (Number.isFinite(v) ? v : d);
  const two = (v) => String(v).padStart(2, '0');
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const plural = (n, one, few, many) => (n % 10 === 1 && n % 100 !== 11 ? one : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? few : many);
  const ZONES = [['Europe/Kyiv', 'Киев'], ['Europe/Moscow', 'Москва'], ['Europe/London', 'Лондон'], ['Europe/Berlin', 'Берлин'], ['Europe/Warsaw', 'Варшава'], ['Europe/Istanbul', 'Стамбул'], ['Asia/Tbilisi', 'Тбилиси'], ['Asia/Yerevan', 'Ереван'], ['Asia/Dubai', 'Дубай'], ['Asia/Almaty', 'Алматы'], ['Asia/Tashkent', 'Ташкент'], ['Asia/Yekaterinburg', 'Екатеринбург'], ['Asia/Novosibirsk', 'Новосибирск'], ['Asia/Vladivostok', 'Владивосток'], ['Asia/Bangkok', 'Бангкок'], ['Asia/Shanghai', 'Шанхай'], ['Asia/Tokyo', 'Токио'], ['Australia/Sydney', 'Сидней'], ['America/New_York', 'Нью-Йорк'], ['America/Chicago', 'Чикаго'], ['America/Los_Angeles', 'Лос-Анджелес'], ['America/Sao_Paulo', 'Сан-Паулу'], ['UTC', 'UTC']];

  // ---------- состояние ----------
  let shown = false;
  // Раскладка на экране; null — столбик по умолчанию.
  let layout = null;
  let seen = 'null';
  // Правка содержимого (заметка, дела), которая ещё не ушла в настройки.
  let dirty = false;
  let saveTimer;
  // Масштаб, в котором раскладка сейчас стоит; 0 — столбик.
  let scale = 0;
  const els = new Map(); // id → { el, body, item, view }

  const builtin = (t) => $(`#ntMain > [data-w=${t}]`);
  const DEFAULT = ['clock', 'search', 'sites'];
  const itemsNow = () => (layout ? layout.items : DEFAULT.map((t) => ({ id: t, t, x: 0.5, y: 0, k: 1, o: {} })));

  // Раскладка из настроек: только знакомое и в разумных пределах.
  function read(v) {
    if (incognito || !v || typeof v !== 'object' || !Array.isArray(v.items)) return null;
    const ids = new Set();
    const items = [];
    for (const i of v.items) {
      if (!i || !Object.hasOwn(TYPES, i.t) || items.length >= MAX) continue;
      const id = TYPES[i.t].one ? i.t : String(i.id || '').replace(/[^\w-]/g, '').slice(0, 24);
      if (!id || ids.has(id)) continue;
      ids.add(id);
      items.push({ id, t: i.t, x: clamp(num(i.x, 0.5), 0, 1), y: clamp(num(i.y, 0.3), 0, 1), k: clamp(num(i.k, 1), 0.5, 2.5), o: i.o && typeof i.o === 'object' && !Array.isArray(i.o) ? clone(i.o) : {} });
    }
    return { w: clamp(num(v.w, 1200), 300, 8000), h: clamp(num(v.h, 700), 200, 8000), items };
  }

  // Записать раскладку в настройки. false — не влезла (слишком много текста), ничего не записано.
  function store(now) {
    const json = JSON.stringify(layout);
    if (new Blob([json]).size > MAX_BYTES) { ax.toast('Слишком много текста в виджетах: сократите заметки'); return false; }
    seen = json;
    ax.A.ntLayout = clone(layout);
    dirty = true;
    clearTimeout(saveTimer);
    const run = () => { dirty = false; ax.saveSettings(true); };
    if (now) run(); else saveTimer = setTimeout(run, 500);
    return true;
  }
  function flush() {
    if (!dirty) return;
    clearTimeout(saveTimer);
    dirty = false;
    ax.saveSettings(true);
  }
  // Содержимое виджета (не место): прежнее возвращается, если новое не влезло.
  function setData(item, patch) {
    const was = clone(item.o);
    Object.assign(item.o, patch);
    if (store()) return true;
    item.o = was;
    return false;
  }

  // ---------- виды виджетов ----------
  // make(body, item) строит содержимое и возвращает { tick, every, show, stop }: tick зовётся
  // раз в минуту, а с every: 1 — раз в секунду; show — когда новую вкладку открыли.
  // views — виды виджета (o.v): первый — обычный; в CSS вид — класс v-… на .nw-b.
  // Третье в записи вида — размер карточки: s — маленький квадрат (по умолчанию), m — два
  // таких в ширину, l — два на два, p — полоска, c — калькулятор. Размеры общие, как на
  // домашнем экране телефона: карточки встают ровными рядами.
  // hue — цвет значка в списке виджетов.
  // opts — остальные настройки в окошке виджета. demo — чем показать вид на миниатюре,
  // если сам виджет для неё не построить (поиск и плитки на странице одни).
  const zoneTime = (zone, now, opt) => { try { return now.toLocaleTimeString('ru-RU', { timeZone: zone, ...opt }); } catch { return '—'; } };
  // Коды погоды WMO: [коды, рисунок, подпись, рисунок ночью].
  const WEATHER = [[[0], 'sun', 'Ясно', 'moon'], [[1], 'part', 'Почти ясно', 'night'], [[2], 'part', 'Переменная облачность', 'night'], [[3], 'cloud', 'Пасмурно'], [[45, 48], 'fog', 'Туман'], [[51, 53, 55, 56, 57], 'drizzle', 'Морось'], [[61, 63, 65, 66, 67], 'rain', 'Дождь'], [[71, 73, 75, 77], 'snow', 'Снег'], [[80, 81, 82], 'rain', 'Ливень'], [[85, 86], 'snow', 'Снегопад'], [[95, 96, 99], 'storm', 'Гроза']];
  const CLOUD = 'M9.5 20a5 5 0 0 1-.6-9.96A7 7 0 0 1 22.4 9.2a5.4 5.4 0 0 1 .4 10.8Z';
  // Заливки рисунков лежат в одном месте страницы: повторять их в каждом значке нельзя,
  // номера у одинаковых заливок совпали бы.
  document.body.insertAdjacentHTML('beforeend', `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>${[
    ['wg-sun', 'r', '.38 .32 .75', '#fff3a0', '#ffd21f .45', '#ff9f0a'], ['wg-halo', 'r', '.5 .5 .5', '#ffd43b/.55 .45', '#ffc21a/0'],
    ['wg-c1', 'l', '', '#fff .35', '#dbe6f5 .8', '#b9cae2'], ['wg-c2', 'l', '', '#d5e0f0', '#93a8c6'], ['wg-c3', 'l', '', '#c3cddb', '#7a889e'], ['wg-puff', 'r', '.42 .28 .62', '#fff', '#fff/.7 .5', '#fff/0'],
    ['wg-mn', 'r', '.36 .3 .8', '#fffef8', '#f4ecd6 .55', '#d8c8a2'], ['wg-mgrey', 'r', '.36 .3 .8', '#fbfbfd', '#d3d6de .55', '#9da2b0'], ['wg-mgold', 'r', '.36 .3 .8', '#fff3bd', '#ffcf4d .55', '#e2951a'], ['wg-mblue', 'r', '.36 .3 .8', '#f4f9ff', '#b4d1ff .55', '#6794e6'], ['wg-mpink', 'r', '.36 .3 .8', '#fff4f8', '#ffb9d4 .55', '#e2719f'],
    ['wg-moon', 'r', '.3 .35 .8', '#fffbe8', '#f6e3a4 .6', '#cfae62'], ['wg-drop', 'l', '', '#9fe3ff', '#1f9dff'], ['wg-bolt', 'l', '', '#fff08a', '#ffb300'], ['wg-flake', 'r', '.4 .35 .7', '#fff', '#c5e4ff'],
    ['wg-die', 'l', '', '#fff/.75', '#fff/0 .4', '#000/.1'], ['wg-pip', 'l', '', '#000/.55', '#000/0 .6', '#fff/.3'],
  ].map(([id, kind, at, ...stops]) => {
    const [x, y, r] = at.split(' ');
    const body = stops.map((q, i) => { const [c, o] = q.split(' '); const [hex, op] = c.split('/'); return `<stop offset="${o || (i ? 1 : 0)}" stop-color="${hex}" stop-opacity="${op || 1}"/>`; }).join('');
    return kind === 'r' ? `<radialGradient id="${id}" cx="${x}" cy="${y}" r="${r}">${body}</radialGradient>` : `<linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1">${body}</linearGradient>`;
  }).join('')}<mask id="wg-ml"><path fill="#fff" d="M-9-9h50v50h-50z"/><path d="${CLOUD}" transform="translate(0 5)" stroke="#000" stroke-width="4.6"/></mask></defs></svg>`);
  // Плоские значки: c — облако, sun, moon, rain, snow — цвета остального, dim — видимость солнца за облаком.
  function wxFlat({ c, sun: sc, moon: mc, rain, snow, dim = 1 }) {
    const cloud = (y = 0) => `<path d="${CLOUD}" fill="${c}" transform="translate(0 ${y})"/>`;
    const sun = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${sc}"/><g stroke="${sc}" stroke-width="2" stroke-linecap="round">${Array.from({ length: 8 }, (_, i) => `<path d="M${x} ${y - r - 2.6}v-2" transform="rotate(${i * 45} ${x} ${y})"/>`).join('')}</g>`;
    const moon = (k) => `<path d="M23 18.6A9 9 0 1 1 13.4 6.2 7.2 7.2 0 0 0 23 18.6Z" fill="${mc}" transform="${k}"/>`;
    const back = (x) => (dim < 1 ? `<g mask="url(#wg-ml)" opacity="${dim}">${x}</g>` : x);
    const fall = (d) => `<g stroke="${rain}" stroke-width="2" stroke-linecap="round">${d.map((x) => `<path d="M${x} 23.5l-1.6 4"/>`).join('')}</g>`;
    return {
      sun: sun(16, 16, 6.4), moon: moon(''), part: back(sun(21, 11.5, 4.8)) + cloud(5), night: back(moon('translate(9 -2) scale(.7)')) + cloud(5), cloud: cloud(2.5),
      fog: `${cloud(-3)}<g stroke="${dim < 1 ? c : '#d1d1d6'}" stroke-width="2" stroke-linecap="round"><path d="M7 22h18M10 26.5h12"/></g>`,
      drizzle: cloud(-1) + fall([13, 20]), rain: cloud(-1) + fall([11, 16.5, 22]),
      snow: `${cloud(-1)}<g fill="${snow}"><circle cx="10.5" cy="24" r="1.5"/><circle cx="16" cy="27" r="1.5"/><circle cx="21.5" cy="24" r="1.5"/></g>`,
      storm: `${cloud(-1)}<path d="M17 20l-4.5 6h3.4l-1.4 4.6 5.3-6.6h-3.5l1.7-4Z" fill="${sc}"${dim < 1 ? ' stroke="#0008" stroke-width=".5"' : ''}/>`,
    };
  }
  // Тонкие линии; солнце и месяц за облаком обрезаны маской.
  function wxLine() {
    const g = (x) => `<g fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${x}</g>`;
    const cloud = (y = 0) => `<path d="${CLOUD}" transform="translate(0 ${y})"/>`;
    const sun = (x, y, r) => `<circle cx="${x}" cy="${y}" r="${r}"/>${Array.from({ length: 8 }, (_, i) => `<path d="M${x} ${y - r - 2.6}v-2" transform="rotate(${i * 45} ${x} ${y})"/>`).join('')}`;
    const moon = (k) => `<path d="M23 18.6A9 9 0 1 1 13.4 6.2 7.2 7.2 0 0 0 23 18.6Z" transform="${k}"/>`;
    const back = (x) => `<g mask="url(#wg-ml)">${x}</g>`;
    const all = {
      sun: sun(16, 16, 5.8), moon: moon(''), part: back(sun(21, 11.5, 4.6)) + cloud(5), night: back(moon('translate(9 -2) scale(.7)')) + cloud(5), cloud: cloud(2.5),
      fog: `${cloud(-3)}<path d="M7 21.5h18M10 26h12"/>`, drizzle: `${cloud(-1.5)}<path d="M13 23l-1.4 3.6M20 23l-1.4 3.6"/>`, rain: `${cloud(-1.5)}<path d="M11 23l-1.6 4M16.5 23l-1.6 4M22 23l-1.6 4"/>`,
      snow: `${cloud(-1.5)}<path d="M10.5 24v.01M16 27v.01M21.5 24v.01" stroke-width="3"/>`, storm: `${cloud(-3)}<path d="M16.8 20.4l-3.4 4.4h4.4l-3 4.4"/>`,
    };
    return Object.fromEntries(Object.entries(all).map(([k, x]) => [k, g(x)]));
  }
  // Объёмные; soft — без бликов и ореола.
  function wxDeep(soft) {
    const puff = 'M8.6 21.5a5.1 5.1 0 0 1-.5-10.17 4.3 4.3 0 0 1 4.9-3.1 6.7 6.7 0 0 1 12 3.35 5 5 0 0 1-.6 9.92Z';
    const cloud = (y = 0, c = 1, x = 0, k = 1) => `<g transform="translate(${x} ${y}) scale(${k})"><path d="${puff}" fill="url(#wg-c${c})"/>${soft ? '' : `<g fill="url(#wg-puff)" opacity="${c === 1 ? 0.95 : 0.4}"><circle cx="18.6" cy="11.4" r="6"/><circle cx="12.3" cy="12.4" r="4.2"/><circle cx="24" cy="16.6" r="4.4"/><circle cx="8.4" cy="16.4" r="4.4"/></g>`}</g>`;
    const sun = (x, y, r) => `${soft ? '' : `<circle cx="${x}" cy="${y}" r="${r * 1.9}" fill="url(#wg-halo)"/>`}<circle cx="${x}" cy="${y}" r="${r}" fill="url(#wg-sun)"/>`;
    const rays = `<g fill="#ffc82e">${Array.from({ length: 8 }, (_, i) => `<rect x="14.9" y="2" width="2.2" height="4.4" rx="1.1" transform="rotate(${i * 45} 16 16)"/>`).join('')}</g>`;
    const moon = (k) => `<path d="M25.5 19.6A10.6 10.6 0 1 1 13 5.7 8.7 8.7 0 0 0 25.5 19.6Z" fill="url(#wg-moon)" transform="${k}"/>`;
    const drops = (d, k = 1) => d.map(([x, y]) => `<path d="M0 -2.9C1.1 -1.1 1.7 -.1 1.7 1A1.7 1.7 0 0 1-1.7 1C-1.7-.1-1.1-1.1 0-2.9Z" fill="url(#wg-drop)" transform="translate(${x} ${y}) rotate(14) scale(${k})"/>`).join('');
    const flakes = [[10, 24.6, 1.7], [16.4, 27.6, 2], [22.4, 24.4, 1.6]].map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#wg-flake)"/>`).join('');
    return {
      sun: sun(16, 16, 7) + rays, moon: moon(''), part: sun(21.5, 10.5, 6.2) + cloud(6.2, 1, -.6, .94), night: moon('translate(10.5 -1.5) scale(.72)') + cloud(6.2, 1, -.6, .94),
      cloud: cloud(1.5, 2, 9.5, .72) + cloud(5, 1, -.8, .96),
      fog: `${cloud(-3)}<g stroke="#e4e9f2" stroke-width="2.2" stroke-linecap="round"><path d="M6.5 22.4h15M25 22.4h.6M10 27h14M6.4 27h.4" opacity=".85"/></g>`,
      drizzle: cloud(-2.5, 1) + drops([[12, 24], [20, 24.6]], .85), rain: cloud(-3, 2) + drops([[9.6, 23.4], [16, 27], [22.4, 23.4]], 1.1),
      snow: cloud(-3, 1) + flakes,
      storm: `${cloud(-3, 3)}<path d="M17.9 16.5l-6.2 8.1h4.1l-1.9 6 7-8.6h-4.3l2.4-5.5Z" fill="url(#wg-bolt)"/>`,
    };
  }
  const EMOJI = { sun: '☀️', moon: '🌙', part: '⛅', night: '☁️', cloud: '☁️', fog: '🌫️', drizzle: '🌦️', rain: '🌧️', snow: '🌨️', storm: '⛈️' };
  const WX = {
    '': wxFlat({ c: '#fff', sun: '#ffd60a', moon: '#ffe9a8', rain: '#64d2ff', snow: '#fff' }),
    soft: wxDeep(true), vol: wxDeep(false),
    pastel: wxFlat({ c: '#dfe3ff', sun: '#ffcf8a', moon: '#ffdfb8', rain: '#a5c8ff', snow: '#f6e6ff' }),
    mono: wxFlat({ c: 'currentColor', sun: 'currentColor', moon: 'currentColor', rain: 'currentColor', snow: 'currentColor', dim: 0.6 }),
    line: wxLine(),
    emoji: Object.fromEntries(Object.entries(EMOJI).map(([k, x]) => [k, `<text fill="#000" x="16" y="25" text-anchor="middle" font-size="25">${x}</text>`])),
  };
  const wx = (name, p) => { const set = Object.hasOwn(WX, p || '') ? WX[p || ''] : WX['']; return `<svg class="w-wx" viewBox="0 0 32 32" aria-hidden="true">${set[name] || set.cloud}</svg>`; };
  const sky = (code, day = true, p = '') => { const x = WEATHER.find(([codes]) => codes.includes(code)); return x ? [wx(day ? x[1] : x[3] || x[1], p), x[2]] : [wx('cloud', p), '']; };
  const deg = (v) => { const n = Math.round(v); return `${n < 0 ? '−' : ''}${Math.abs(n)}°`; };
  let lastForecast = null;
  // Для миниатюр, пока настоящего прогноза ещё нет.
  const DEMO_WEATHER = { place: 'Ваш город', temp: 21, feels: 20, code: 2, is_day: true, wind: 3, days: [0, 1, 2, 3].map((i) => { const d = new Date(Date.now() + i * 864e5); return { date: `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, code: [2, 0, 61, 3][i], min: 12 + i, max: 21 + i }; }) };
  function paintWeather(body, f, p) {
    const [ic, text] = sky(f.code, f.is_day, p);
    const [lo, hi] = [Math.min(...f.days.map((d) => d.min)), Math.max(...f.days.map((d) => d.max))];
    const pos = (v) => Math.round(((v - lo) / (hi - lo || 1)) * 100);
    const days = f.days.map((d, i) => `<span title="${esc(sky(d.code)[1])}"><small>${i ? esc(new Date(`${d.date}T12:00`).toLocaleDateString('ru-RU', { weekday: 'short' })) : 'Сегодня'}</small><i>${sky(d.code, true, p)[0]}</i><small class="lo">${deg(d.min)}</small><u><s style="left:${pos(d.min)}%;right:${100 - pos(d.max)}%"></s></u><b>${deg(d.max)}</b></span>`).join('');
    const today = f.days[0];
    // Небо на карточке: ночь, ясно, пасмурно, дождь, снег.
    body.dataset.sky = !f.is_day ? 'night' : f.code <= 2 ? 'clear' : [71, 73, 75, 77, 85, 86].includes(f.code) ? 'snow' : f.code >= 51 ? 'rain' : 'cloud';
    body.innerHTML = `<div class="w-now"><strong>${esc(f.place)}</strong><b>${deg(f.temp)}</b><i>${ic}</i><span>${text}</span><small>${today ? `Макс. ${deg(today.max)}, мин. ${deg(today.min)}` : ''}</small></div><div class="w-sub"><span>Ощущается как <b>${deg(f.feels)}</b></span><span>Ветер <b>${Math.round(f.wind)} м/с</b></span></div><div class="w-days">${days}</div><button class="w-src" title="Прогноз Open-Meteo, CC BY 4.0">Open-Meteo</button>`;
  }
  const weatherAsk = new Map(); // город → виджеты, которые ждут ответа

  const timers = new Map();

  // Время словами: «двадцать два часа пять минут».
  const NUM = ['ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять', 'десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать', 'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать'];
  const TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят'];
  // she — минута женского рода: «одна», «две».
  const say = (n, she) => { const one = (d) => (she && d === 1 ? 'одна' : she && d === 2 ? 'две' : NUM[d]); return n < 20 ? one(n) : TENS[Math.floor(n / 10)] + (n % 10 ? ` ${one(n % 10)}` : ''); };
  const sayTime = (h, m) => `${say(h)} ${plural(h, 'час', 'часа', 'часов')} ${m ? `${say(m, true)} ${plural(m, 'минута', 'минуты', 'минут')}` : 'ровно'}`;

  // Циферблат: часы и «Время в городе». bare — без делений и цифр.
  const dialSvg = (sec, bare) => `<svg class="w-dial" viewBox="-50 -50 100 100" aria-hidden="true"><circle r="50"/>${Array.from({ length: 60 }, (_, i) => (bare && i % 5 ? '' : `<path class="${i % 5 ? 't' : 't5'}" d="M0 -47.5V-${i % 5 ? 45.5 : 43.5}" transform="rotate(${i * 6})"/>`)).join('')}${bare ? '' : `<g>${Array.from({ length: 12 }, (_, i) => { const a = ((i + 1) * Math.PI) / 6; return `<text x="${(Math.sin(a) * 35.5).toFixed(1)}" y="${(4.2 - Math.cos(a) * 35.5).toFixed(1)}">${i + 1}</text>`; }).join('')}</g>`}<path class="h" d="M0 0V-23"/><path class="m" d="M0 0V-39"/>${sec ? '<path class="s" d="M0 9V-42"/>' : ''}<circle class="c" r="2.6"/></svg>`;
  function turnDial(el, h, m, s = 0) {
    const turn = (sel, a) => el.querySelector(sel)?.setAttribute('transform', `rotate(${a})`);
    turn('.h', ((h % 12) + m / 60) * 30);
    turn('.m', (m + s / 60) * 6);
    turn('.s', s * 6);
  }
  // Кольцо, заполненное на долю part.
  const ringSvg = (part) => `<svg class="w-ring" viewBox="-50 -50 100 100" aria-hidden="true"><circle r="45"/><circle class="on" r="45" pathLength="100" stroke-dasharray="${Math.round(clamp(part, 0, 1) * 1000) / 10} 100" transform="rotate(-90)"/></svg>`;

  const TYPES = {
    clock: {
      name: 'Часы', group: 'Время', icon: 'clock', hue: '#1c1c1e', note: 'Время и дата', one: true,
      views: [['', 'Обычные'], ['thin', 'Тонкие'], ['bold', 'Жирные'], ['dial', 'Циферблат'], ['card', 'На карточке'], ['bare', 'Без цифр'], ['stack', 'Столбиком'], ['flip', 'Табло'], ['serif', 'С засечками'], ['mono', 'Моноширинные'], ['line', 'Контуром'], ['neon', 'Неон'], ['words', 'Словами'], ['orbit', 'В кольце'], ['side', 'Дата сбоку']],
      opts: [
        { k: 'sec', type: 'check', label: 'Секунды' },
        { k: 'nodate', type: 'check', label: 'Показывать дату', not: true },
      ],
      make(body, item) {
        body.innerHTML = '<div class="clock"></div><div class="date"></div>';
        const [clock, date] = body.children;
        const { v, sec } = item.o;
        const dial = v === 'dial' || v === 'bare' || v === 'card';
        date.hidden = !!item.o.nodate;
        if (dial) clock.innerHTML = dialSvg(sec, v === 'bare');
        return {
          every: sec ? 1 : 60,
          tick(now) {
            const parts = [two(now.getHours()), two(now.getMinutes())];
            if (sec) parts.push(two(now.getSeconds()));
            if (dial) {
              turnDial(clock, now.getHours(), now.getMinutes(), sec ? now.getSeconds() : 0);
              clock.setAttribute('aria-label', parts.join(':'));
            } else if (v === 'stack' || v === 'flip') clock.innerHTML = parts.map((x) => `<span>${x}</span>`).join('');
            else if (v === 'words') clock.textContent = sayTime(now.getHours(), now.getMinutes());
            else if (v === 'orbit') clock.innerHTML = `${ringSvg((now.getMinutes() * 60 + (sec ? now.getSeconds() : 0)) / 3600)}<span>${parts.join(':')}</span>`;
            else clock.textContent = parts.join(':');
            date.textContent = now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
          },
        };
      },
    },
    search: {
      name: 'Поиск', group: 'Под рукой', icon: 'search', hue: '#8e8e93', note: 'Строка поиска и адреса', one: true,
      views: [['', 'Обычный'], ['wide', 'Широкий'], ['small', 'Компактный'], ['pill', 'Круглый'], ['line', 'Линия'], ['square', 'Строгий'], ['glass', 'Стекло'], ['frame', 'Контур'], ['white', 'Светлый'], ['tall', 'Высокий']],
      make: () => ({}),
      demo: (body) => { body.innerHTML = `<div class="nt-search">${icon('search')}<span>Поиск или адрес</span></div>`; },
    },
    sites: {
      name: 'Сайты', group: 'Под рукой', icon: 'grp', hue: '#0a84ff', note: 'Закреплённые и частые сайты', one: true,
      views: [['', 'Плитки'], ['round', 'Круглые'], ['row', 'В один ряд'], ['nolabel', 'Без подписей'], ['ghost', 'Без подложки'], ['big', 'Крупные'], ['list', 'Списком'], ['square', 'Квадратные'], ['col', 'Столбиком'], ['dock', 'На панели'], ['small', 'Мелкие']],
      make: () => ({}),
      demo: (body) => { body.innerHTML = `<div class="tiles">${['Y', 'G', 'T', 'V', 'M', 'D', 'R', 'S'].map((x, i) => `<div class="tile"><span class="tile-go"><span class="plate" style="--f:${ax.colors[i % ax.colors.length]}"><b>${x}</b></span><span class="tl">site.com</span></span></div>`).join('')}</div>`; },
    },
    hello: {
      name: 'Приветствие', group: 'Украшения', icon: 'heart', hue: '#ff375f', note: '«Добрый вечер» и ваше имя',
      views: [['', 'Обычное'], ['big', 'Крупное'], ['grad', 'Переливом'], ['serif', 'С засечками'], ['date', 'С датой'], ['wave', 'С рукой'], ['caps', 'Прописными'], ['small', 'Мелкое']],
      opts: [{ k: 'name', type: 'text', label: 'Как к вам обращаться', ph: 'Необязательно', max: 40 }],
      make(body, item) {
        body.classList.add('w-hello');
        return {
          tick(now) {
            const h = now.getHours();
            const hi = h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : 'Добрый вечер';
            const name = String(item.o.name || '').trim();
            const day = item.o.v === 'date' ? `<small>${now.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' })}</small>` : '';
            body.innerHTML = `<b>${esc(name ? `${hi}, ${name}` : hi)}</b>${item.o.v === 'wave' ? ' 👋' : ''}${day}`;
          },
        };
      },
    },
    note: {
      name: 'Заметка', group: 'Дела', icon: 'pen', hue: '#f5b800', note: 'Текст под рукой', card: true,
      views: [['', 'Обычная', 's'], ['wide', 'Широкая', 'm'], ['tall', 'Большая', 'l'], ['sticky', 'Стикер', 's'], ['tape', 'На скотче', 's'], ['lined', 'В линейку', 'm'], ['grid', 'В клетку', 'm'], ['mono', 'Моноширинная', 'm'], ['big', 'Крупный текст', 'm']],
      opts: [{ k: 'c', type: 'seg', label: 'Бумага', of: [['', 'Тема'], ['y', 'Жёлтый'], ['p', 'Розовый'], ['g', 'Зелёный'], ['b', 'Синий'], ['o', 'Рыжий'], ['v', 'Сиреневый'], ['w', 'Белый']] }],
      make(body, item) {
        body.classList.add('w-card', 'w-note');
        const c = String(item.o.c || (item.o.v === 'sticky' || item.o.v === 'tape' ? 'y' : ''));
        if (/^[ypgbovw]$/.test(c)) body.classList.add(`c-${c}`);
        body.innerHTML = '<div class="w-h"><b>Заметка</b></div><textarea maxlength="3000" placeholder="Запишите что-нибудь…" spellcheck="false" aria-label="Заметка"></textarea>';
        const area = body.lastChild;
        area.value = String(item.o.text || '');
        area.addEventListener('input', () => { if (!setData(item, { text: area.value })) area.value = String(item.o.text || ''); });
        return {};
      },
    },
    todo: {
      name: 'Список дел', group: 'Дела', icon: 'check', hue: '#ff7a00', note: 'Дела с галочками', card: true,
      views: [['', 'Обычный', 'm'], ['small', 'Маленький', 's'], ['tall', 'Большой', 'l'], ['bar', 'С полоской', 'l'], ['ring', 'С кольцом', 'l'], ['two', 'В два столбца', 'l'], ['big', 'Крупный текст', 'l'], ['lined', 'В линейку', 'l'], ['square', 'Квадратные галочки', 'l']],
      opts: [{ k: 'title', type: 'text', label: 'Заголовок', ph: 'Дела', max: 40 }],
      make(body, item) {
        body.classList.add('w-card', 'w-todo');
        const list = () => (Array.isArray(item.o.list) ? item.o.list.filter((x) => x && typeof x.s === 'string') : []);
        body.innerHTML = '<div class="w-h"><em></em><b></b><small></small></div><div class="w-prog"></div><div class="w-list"></div><input type="text" maxlength="160" placeholder="Новое дело" aria-label="Новое дело" spellcheck="false" autocomplete="off">';
        const box = body.querySelector('.w-list');
        const field = body.querySelector('input');
        const draw = () => {
          const all = list();
          body.querySelector('.w-h b').textContent = String(item.o.title || '').trim() || 'Дела';
          const left = all.filter((x) => !x.d).length;
          body.querySelector('.w-h em').textContent = left;
          body.querySelector('.w-h small').textContent = all.length ? (left ? `осталось ${left}` : 'всё готово') : '';
          const share = all.length ? (all.length - left) / all.length : 0;
          if (item.o.v === 'bar') body.querySelector('.w-prog').innerHTML = `<i style="width:${Math.round(share * 100)}%"></i>`;
          if (item.o.v === 'ring') body.querySelector('.w-prog').innerHTML = `${ringSvg(share)}<b>${Math.round(share * 100)}%</b>`;
          box.innerHTML = all.map((x, i) => `<div class="w-do${x.d ? ' done' : ''}"><button class="w-ck" data-i="${i}" role="checkbox" aria-checked="${!!x.d}" aria-label="${esc(x.s)}">${icon('check')}</button><span>${esc(x.s)}</span><button class="w-rm" data-rm="${i}" title="Убрать" aria-label="Убрать «${esc(x.s)}»">${icon('x')}</button></div>`).join('');
        };
        const put = (next) => { if (setData(item, { list: next })) { draw(); soon(); return true; } return false; };
        box.addEventListener('click', (e) => {
          const b = e.target.closest('button');
          if (!b) return;
          const all = list();
          if (b.dataset.rm) put(all.filter((_, i) => i !== +b.dataset.rm));
          else put(all.map((x, i) => (i === +b.dataset.i ? { s: x.s, d: !x.d } : x)));
        });
        field.addEventListener('keydown', (e) => {
          const s = field.value.trim();
          if (e.key !== 'Enter' || e.isComposing || !s) return;
          e.preventDefault();
          if (list().length >= 40) { ax.toast('В списке уже 40 дел: уберите готовые'); return; }
          if (put([...list(), { s, d: false }])) { field.value = ''; box.scrollTop = box.scrollHeight; }
        });
        draw();
        return {};
      },
    },
    weather: {
      name: 'Погода', group: 'Под рукой', icon: 'weather', hue: '#2f8fe8', note: 'Прогноз на 4 дня для вашего города', card: true,
      views: [['', 'Прогноз', 'm'], ['now', 'Сейчас', 's'], ['days', 'Дни списком', 'l'], ['big', 'Подробная', 'l'], ['line', 'Строкой', 'p'], ['mini', 'Только градусы', 'p']],
      pics: () => [['', 'Цветные'], ['soft', 'Мягкие'], ['vol', 'Объёмные'], ['pastel', 'Пастельные'], ['mono', 'Одним цветом'], ['line', 'Контуром'], ['emoji', 'Эмодзи']],
      pic: (p) => wx('part', p) + wx('rain', p),
      opts: [{ k: 'city', type: 'text', label: 'Город', ph: 'Например, Киев', max: 80, note: 'Название города уходит в сервис прогнозов Open-Meteo' }],
      make(body, item, preview) {
        body.classList.add('w-card', 'w-weather');
        if (preview) { paintWeather(body, lastForecast || DEMO_WEATHER, item.o.p); return {}; }
        const city = String(item.o.city || '').trim();
        let at = 0;
        const hint = (text) => { body.innerHTML = `<div class="w-hint"><span>${wx('part', item.o.p)}</span><p>${text}</p></div>`; };
        if (!city) {
          body.innerHTML = `<div class="w-hint"><span>${wx('part', item.o.p)}</span><p>Погода в каком городе?</p></div><input type="text" maxlength="80" placeholder="Например, Киев" aria-label="Город" spellcheck="false" autocomplete="off">`;
          body.querySelector('input').addEventListener('keydown', (e) => {
            const v = e.target.value.trim();
            if (e.key === 'Enter' && !e.isComposing && v && setData(item, { city: v })) rebuild(item.id);
          });
          return {};
        }
        hint('Смотрим прогноз…');
        const view = {
          show() {
            if (Date.now() - at < 20 * 60 * 1000) return;
            at = Date.now();
            const wait = weatherAsk.get(city) || new Set();
            wait.add(view);
            weatherAsk.set(city, wait);
            if (wait.size === 1) ax.send({ cmd: 'weather', city });
          },
          tick() { view.show(); },
          answer(m) {
            const f = m.forecast;
            if (f) lastForecast = f;
            if (!f) {
              // Нет сети: спросим снова через минуту. Прежний прогноз пусть стоит.
              if (m.error === 'net') at = Date.now() - 19 * 60 * 1000;
              if (m.error !== 'net' || !body.querySelector('.w-now')) hint(m.error === 'city' ? `Город «${esc(city)}» не нашёлся. Поправьте название: «Настроить» → щелчок по виджету` : 'Прогноз не загрузился: проверьте сеть');
              soon();
              return;
            }
            paintWeather(body, f, item.o.p);
            body.querySelector('.w-src')?.addEventListener('click', () => ax.send({ cmd: 'new_tab', input: 'https://open-meteo.com/' }));
            soon();
          },
          stop() { weatherAsk.get(city)?.delete(view); },
        };
        return view;
      },
    },
    calendar: {
      name: 'Календарь', group: 'Время', icon: 'layout', hue: '#ff453a', note: 'Месяц, листается', card: true,
      views: [['', 'Сегодня', 's'], ['month', 'Месяц', 's'], ['big', 'Большой месяц', 'l'], ['agenda', 'День и месяц', 'm'], ['two', 'Два месяца', 'm'], ['week', 'Неделя', 'm'], ['day', 'Отрывной', 's'], ['date', 'Дата строкой', 'p']],
      make(body, item) {
        body.classList.add('w-card', 'w-cal');
        let off = 0;
        let key = '';
        const { v } = item.o;
        const sheet = (now) => `<div class="w-sheet"><small>${now.toLocaleDateString('ru-RU', { month: 'long' })}</small><b>${now.getDate()}</b><span>${now.toLocaleDateString('ru-RU', { weekday: 'long' })}</span></div>`;
        const draw = (now) => {
          if (v === 'day') { body.innerHTML = sheet(now); return; }
          if (!v) { body.innerHTML = `<div class="w-today"><small>${now.toLocaleDateString('ru-RU', { weekday: 'long' })}</small><b>${now.getDate()}</b><span>${now.toLocaleDateString('ru-RU', { month: 'long' })} ${now.getFullYear()}</span></div>`; return; }
          if (v === 'week') {
            const mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
            body.innerHTML = `<div class="w-week">${Array.from({ length: 7 }, (_, i) => { const d = new Date(mon.getFullYear(), mon.getMonth(), mon.getDate() + i); return `<span class="${d.getDate() === now.getDate() ? 'now' : ''}"><small>${d.toLocaleDateString('ru-RU', { weekday: 'short' })}</small><b>${d.getDate()}</b></span>`; }).join('')}</div>`;
            return;
          }
          if (v === 'date') { body.innerHTML = `<b>${now.getDate()}</b><span>${now.toLocaleDateString('ru-RU', { weekday: 'long' })}<small>${now.toLocaleDateString('ru-RU', { month: 'long' })} ${now.getFullYear()}</small></span>`; return; }
          const first = new Date(now.getFullYear(), now.getMonth() + off, 1);
          const k = `${first.getTime()} ${now.toDateString()}`;
          if (k === key) return;
          key = k;
          const grid = (m, now0) => {
            const lead = (m.getDay() + 6) % 7;
            const count = new Date(m.getFullYear(), m.getMonth() + 1, 0).getDate();
            let cells = '';
            for (let i = 0; i < 42; i++) {
              const d = i - lead + 1;
              cells += d < 1 || d > count ? '<i></i>' : `<i class="${i % 7 > 4 ? 'we' : ''}${now0 && d === now.getDate() ? ' now' : ''}">${d}</i>`;
            }
            return `<div class="w-grid">${['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map((x) => `<small>${x}</small>`).join('')}${cells}</div>`;
          };
          const title = (m) => `${m.toLocaleDateString('ru-RU', { month: 'long' })} ${m.getFullYear()}`;
          const next = new Date(first.getFullYear(), first.getMonth() + 1, 1);
          body.innerHTML = `${v === 'agenda' ? `<div class="w-today"><small>${now.toLocaleDateString('ru-RU', { weekday: 'long' })}</small><b>${now.getDate()}</b></div>` : ''}<div class="w-month"><div class="w-h"><b>${title(first)}</b><button data-m="-1" title="Прошлый месяц" aria-label="Прошлый месяц">${icon('back')}</button><button data-m="1" title="Следующий месяц" aria-label="Следующий месяц">${icon('fwd')}</button></div>${grid(first, !off)}</div>${v === 'two' ? `<div class="w-month"><div class="w-h"><b>${title(next)}</b></div>${grid(next, off === -1)}</div>` : ''}`;
        };
        body.addEventListener('click', (e) => {
          const b = e.target.closest('[data-m]');
          if (b) off += +b.dataset.m; else if (e.target.closest('.w-h b')) off = 0; else return;
          draw(new Date());
        });
        return { tick: draw };
      },
    },
    timer: {
      name: 'Таймер', group: 'Время', icon: 'hourglass', hue: '#ff9f0a', note: 'Обратный отсчёт со звуком', card: true,
      views: [['', 'Кольцо', 's'], ['num', 'Цифры', 's'], ['pie', 'Сектор', 's'], ['bar', 'С полоской', 'm'], ['big', 'Крупный', 'm'], ['line', 'Строкой', 'p']],
      opts: [{ k: 'min', type: 'num', label: 'Сколько минут', min: 1, max: 600, d: 25 }],
      make(body, item) {
        body.classList.add('w-card', 'w-timer');
        const full = () => clamp(Math.round(num(+item.o.min, 25)) || 25, 1, 600) * 60;
        body.innerHTML = `${!item.o.v || item.o.v === 'pie' ? ringSvg(1) : ''}<b></b>${item.o.v === 'bar' ? '<div class="w-prog"><i></i></div>' : ''}<div class="w-acts"><button class="w-go"></button><button class="w-reset" title="Сначала" aria-label="Сначала">${icon('reload')}</button></div>`;
        const st = timers.get(item.id) || { left: full(), end: 0, of: full() };
        if (st.of !== full() && !st.end) Object.assign(st, { left: full(), of: full() });
        timers.set(item.id, st);
        const draw = () => {
          const s = st.end ? Math.max(0, Math.ceil((st.end - Date.now()) / 1000)) : st.left;
          body.querySelector('b').textContent = s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
          body.querySelector('.w-ring .on')?.setAttribute('stroke-dasharray', `${(s / st.of) * 100} 100`);
          const line = body.querySelector('.w-prog i');
          if (line) line.style.width = `${(s / st.of) * 100}%`;
          const go = body.querySelector('.w-go');
          const label = st.end ? 'Пауза' : 'Пуск';
          if (go.title !== label) { go.title = label; go.setAttribute('aria-label', label); go.innerHTML = icon(st.end ? 'pause' : 'play'); }
        };
        body.querySelector('.w-go').addEventListener('click', () => {
          clearTimeout(st.t);
          if (st.end) { st.left = Math.max(1, Math.ceil((st.end - Date.now()) / 1000)); st.end = 0; } else {
            if (!st.left) st.left = full();
            st.end = Date.now() + st.left * 1000;
            // Срабатывает и когда новая вкладка закрыта: отсчёт идёт сам по себе.
            st.t = setTimeout(() => { st.end = 0; st.left = full(); ring(); ax.toast('Таймер: время вышло'); els.get(item.id)?.view.tick?.(new Date()); }, st.left * 1000);
          }
          draw();
          pace();
        });
        body.querySelector('.w-reset').addEventListener('click', () => { clearTimeout(st.t); Object.assign(st, { end: 0, left: full(), of: full() }); draw(); });
        // Стоящему таймеру просыпаться незачем.
        return { get every() { return st.end ? 1 : 60; }, tick: draw };
      },
    },
    until: {
      name: 'Отсчёт до даты', group: 'Время', icon: 'star', hue: '#bf5af2', note: 'Сколько дней до события', card: true,
      views: [['', 'Число', 's'], ['ring', 'Кольцо', 's'], ['big', 'Крупно', 'm'], ['full', 'Дни и часы', 'm'], ['bar', 'С полоской', 'm'], ['line', 'Строкой', 'p']],
      opts: [
        { k: 'title', type: 'text', label: 'Событие', ph: 'Новый год', max: 40 },
        { k: 'date', type: 'date', label: 'Дата', note: 'Пусто — до ближайшего Нового года' },
      ],
      make(body, item) {
        body.classList.add('w-card', 'w-until');
        return {
          tick(now) {
            const own = /^\d{4}-\d{2}-\d{2}$/.test(item.o.date || '') ? new Date(`${item.o.date}T00:00`) : null;
            const to = own && !Number.isNaN(+own) ? own : new Date(now.getFullYear() + (now.getMonth() || now.getDate() > 1 ? 1 : 0), 0, 1);
            const days = Math.round((to - new Date(now.getFullYear(), now.getMonth(), now.getDate())) / 864e5);
            const n = Math.abs(days);
            const name = String(item.o.title || '').trim() || (own ? to.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' }) : 'Новый год');
            const { v } = item.o;
            if (v === 'full' && to > now) {
              const m = Math.floor((to - now) / 60000);
              body.innerHTML = `<div class="w-parts">${[[Math.floor(m / 1440), 'дн'], [Math.floor(m / 60) % 24, 'ч'], [m % 60, 'мин']].map(([x, l]) => `<span><b>${x}</b><small>${l}</small></span>`).join('')}</div><small>${esc(name)}</small>`;
              return;
            }
            body.innerHTML = (v === 'ring' ? ringSvg(days > 0 ? 1 - days / 365 : 1) : '') + (days ? `<b>${n}</b><span>${plural(n, 'день', 'дня', 'дней')} ${days < 0 ? 'прошло' : ''}</span><small>${esc(name)}</small>` : `<b>🎉</b><span>сегодня</span><small>${esc(name)}</small>`)
              + (v === 'bar' ? `<div class="w-prog"><i style="width:${days > 0 ? Math.max(0, 1 - days / 365) * 100 : 100}%"></i></div>` : '');
          },
        };
      },
    },
    world: {
      name: 'Время в городе', group: 'Время', icon: 'globe', hue: '#3a3a3c', note: 'Который час в другом поясе', card: true,
      views: [['', 'Стрелки', 's'], ['four', 'Четыре города', 'm'], ['num', 'Цифры', 's'], ['bold', 'Жирные', 's'], ['flip', 'Табло', 's'], ['day', 'День и ночь', 's'], ['line', 'Строкой', 'p']],
      opts: [{ k: 'zone', type: 'select', label: 'Город', of: ZONES, d: 'Europe/London' }],
      make(body, item) {
        body.classList.add('w-card', 'w-world');
        const [zone, name] = ZONES.find(([z]) => z === item.o.zone) || ZONES[2];
        const sun = (h) => (h < 5 || h >= 22 ? 'night' : h < 9 ? 'dawn' : h < 18 ? 'day' : 'dusk');
        // Свой город первым, остальные — чтобы было четыре.
        const four = [...new Set([zone, 'Europe/London', 'America/New_York', 'Asia/Tokyo', 'Europe/Berlin'])].slice(0, 4);
        if (item.o.v === 'four') {
          return {
            tick(now) {
              const at = four.map((z) => zoneTime(z, now, { hour: '2-digit', minute: '2-digit' }));
              body.innerHTML = four.map((z, i) => `<span data-sun="${sun(+at[i].slice(0, 2))}">${dialSvg()}<b>${ZONES.find(([x]) => x === z)[1]}</b><small>${at[i]}</small></span>`).join('');
              four.forEach((_, i) => turnDial(body.children[i], ...at[i].split(':').map(Number)));
            },
          };
        }
        return {
          tick(now) {
            const day = (o) => { try { return now.toLocaleDateString('ru-RU', o); } catch { return ''; } };
            const same = day({ timeZone: zone }) === day({});
            const time = zoneTime(zone, now, { hour: '2-digit', minute: '2-digit' });
            const dial = !item.o.v;
            body.innerHTML = `<small>${name}</small>${dial ? dialSvg() : ''}<b>${item.o.v === 'flip' ? time.split(':').map((x) => `<i>${x}</i>`).join('') : time}</b><span>${same ? 'сегодня' : day({ timeZone: zone, weekday: 'long' })}</span>`;
            const h = +time.slice(0, 2);
            body.dataset.sun = sun(h);
            if (dial) turnDial(body, ...time.split(':').map(Number));
          },
        };
      },
    },
  };

  Object.assign(TYPES, moreWidgets({ esc, clamp, two, plural, ringSvg, setData, pace, send: ax.send, toast: ax.toast }));
  const GROUPS = ['Время', 'Под рукой', 'Дела', 'Украшения'];

  function ring() {
    try {
      const ac = new AudioContext();
      for (let i = 0; i < 3; i++) {
        const o = ac.createOscillator();
        const g = ac.createGain();
        const t = ac.currentTime + i * 0.35;
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.25, t + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3);
        o.connect(g).connect(ac.destination);
        o.start(t);
        o.stop(t + 0.32);
      }
      setTimeout(() => ac.close(), 2000);
    } catch { /* звука нет — остаётся подпись */ }
  }

  // ---------- вид ----------
  // Подложка карточки и свой цвет — у всех виджетов одни и те же.
  const SKINS = [['', 'Обычная'], ['glass', 'Стекло'], ['clear', 'Прозрачная'], ['light', 'Светлая'], ['dark', 'Тёмная'], ['acc', 'Цветная'], ['grad', 'Градиент'], ['line', 'Контур'], ['none', 'Нет']];
  const COLORS = ['#ff453a', '#ff9f0a', '#ffd60a', '#30d158', '#63e6e2', '#40c8e0', '#64d2ff', '#0a84ff', '#5e5ce6', '#bf5af2', '#ff375f', '#ac8e68', '#8e8e93', '#ffffff', '#8b9cff', '#5eead4', '#ff8a4c', '#d7a6ff', '#c6e03a'];
  const COLOR = /^#[0-9a-f]{6}$/;
  function look(body, item) {
    const def = TYPES[item.t];
    const known = (list, x) => (x && list?.some(([id]) => id === x) ? x : '');
    item.o.v = known(def.views, item.o.v);
    const skin = def.card ? known(SKINS, item.o.s) : '';
    const pic = def.pics ? known(def.pics(item.o.v || ''), item.o.p) : '';
    body.className = `nw-b${item.o.v ? ` v-${item.o.v}` : ''}${pic ? ` p-${pic}` : ''}${skin ? ` s-${skin}` : ''}${def.card ? ` z-${def.views.find(([id]) => id === item.o.v)[2] || 's'}` : ''}`;
    const c = COLOR.test(item.o.ac) ? item.o.ac : '';
    for (const [k, x] of [['--acc', c], ['--acc-fg', c && ax.fgFor(c)]]) if (x) body.style.setProperty(k, x); else body.style.removeProperty(k);
    body.classList.toggle('tinted', !!c);
  }

  // ---------- построение ----------
  function mount(item) {
    const type = TYPES[item.t];
    let el;
    if (type.one) {
      el = builtin(item.t);
      el.hidden = false;
    } else {
      el = document.createElement('div');
      el.className = 'ntw';
      el.dataset.w = item.t;
      el.innerHTML = '<div class="nw-b"></div>';
      main.append(el);
    }
    el.dataset.id = item.id;
    const body = el.querySelector('.nw-b');
    look(body, item);
    const rec = { el, body, item, view: type.make(body, item) || {} };
    els.set(item.id, rec);
    if (editing) dress(rec);
    size.observe(el);
    rec.view.tick?.(new Date());
    if (shown) rec.view.show?.();
    return rec;
  }
  function unmount(id) {
    const rec = els.get(id);
    if (!rec) return;
    rec.view.stop?.();
    size.unobserve(rec.el);
    undress(rec);
    els.delete(id);
    if (TYPES[rec.item.t].one) rec.el.hidden = true; else rec.el.remove();
  }
  function rebuild(id) {
    const rec = els.get(id);
    if (!rec) return;
    const { item } = rec;
    unmount(id);
    mount(item);
    soon();
    pace();
  }
  function build() {
    for (const id of [...els.keys()]) unmount(id);
    for (const t of DEFAULT) builtin(t).hidden = true;
    for (const item of itemsNow()) mount(item);
    place();
    pace();
  }

  // ---------- часы страницы ----------
  // Просыпаемся раз в минуту, а раз в секунду — только если на странице есть, что показать.
  let paceTimer;
  function pace() {
    clearTimeout(paceTimer);
    if (!shown) return;
    const step = [...els.values()].some((r) => r.view.every === 1) ? 1000 : 60000;
    paceTimer = setTimeout(() => {
      const now = new Date();
      const whole = now.getSeconds() === 0 || step === 60000;
      for (const r of els.values()) if (whole || r.view.every === 1) r.view.tick?.(now);
      pace();
    }, step - (Date.now() % step) + 20);
  }

  // ---------- места ----------
  const natural = (rec) => ({ w: rec.el.offsetWidth, h: rec.el.offsetHeight });
  const area = () => ({ w: page.clientWidth, h: page.clientHeight });
  const GAP = 8;
  function boxes(W, H) {
    const out = [];
    for (const rec of els.values()) {
      const n = natural(rec);
      const { item } = rec;
      const w = n.w * item.k;
      const h = n.h * item.k;
      out.push({ rec, w, h, x: clamp(item.x * W - w / 2, GAP, Math.max(GAP, W - w - GAP)), y: clamp(item.y * H, GAP, Math.max(GAP, H - h - GAP)) });
    }
    return out;
  }
  const hit = (a, b, g = 0) => a.x < b.x + b.w + g && b.x < a.x + a.w + g && a.y < b.y + b.h + g && b.y < a.y + a.h + g;
  function hits(list, W, H) {
    const s = new Set();
    list.forEach((a, i) => {
      if (a.w > W - 2 * GAP + 1 || a.h > H - 2 * GAP + 1) s.add(a.rec.item.id);
      for (let k = i + 1; k < list.length; k++) if (hit(a, list[k])) s.add(`${a.rec.item.id} ${list[k].rec.item.id}`);
    });
    return s;
  }
  function place() {
    if (!shown) return;
    const { w, h } = area();
    if (!w || !h) return;
    // Замеряем виджеты такими, какие они в свободной раскладке.
    main.classList.toggle('free', !!layout);
    scale = 0;
    if (layout) {
      // Что налезало и в исходном окне — так и задумано, остальное — тесно.
      const meant = hits(boxes(layout.w, layout.h), layout.w, layout.h);
      for (let s = 1; s >= 0.5; s = Math.round((s - 0.05) * 100) / 100) {
        const now = hits(boxes(w / s, h / s), w / s, h / s);
        if ([...now].every((p) => meant.has(p))) { scale = s; break; }
      }
      if (!scale && editing) scale = 0.5;
    }
    main.classList.toggle('free', !!scale);
    if (!scale) {
      // Столбик: сверху вниз, как стояли.
      main.removeAttribute('style');
      const order = [...els.values()];
      if (layout) order.sort((a, b) => a.item.y - b.item.y || a.item.x - b.item.x);
      order.forEach((r, i) => { r.el.removeAttribute('style'); r.el.style.order = i; });
      return;
    }
    const [W, H] = [w / scale, h / scale];
    Object.assign(main.style, { width: `${W}px`, height: `${H}px`, transform: scale === 1 ? '' : `scale(${scale})` });
    for (const b of boxes(W, H)) put(b);
    if (popFor) placePop();
  }
  function put(b) {
    const { el, item } = b.rec;
    el.style.order = '';
    el.style.left = `${Math.round(b.x)}px`;
    el.style.top = `${Math.round(b.y)}px`;
    el.style.transform = item.k === 1 ? '' : `scale(${item.k})`;
    el.style.setProperty('--nw-u', 1 / (item.k * scale));
  }
  let placing = 0;
  function soon() {
    if (placing) return;
    placing = requestAnimationFrame(() => { placing = 0; if (!drag) place(); });
  }
  const size = new ResizeObserver(soon);
  size.observe(page);

  // Раскладка по умолчанию в долях: те же часы, поиск и плитки, что стояли столбиком.
  function fromDefault() {
    const { w, h } = area();
    layout = { w, h, items: itemsNow() };
    main.classList.add('free');
    main.style.width = `${w}px`;
    main.style.height = `${h}px`;
    const list = layout.items.map((item) => { const r = els.get(item.id); r.item = item; return { item, h: natural(r).h }; });
    const gap = clamp(h * 0.045, 14, 34);
    const total = list.reduce((s, x) => s + x.h, 0) + gap * (list.length - 1);
    // В низком окне столбик не влезает в полный рост: доли считаем для области, где влезает.
    const H = Math.max(h, total + 100);
    layout.h = H;
    layout.w = Math.max(w, 640);
    let y = Math.max(GAP, (H - total) / 2 - H * 0.03);
    for (const x of list) { x.item.y = y / H; y += x.h + gap; }
  }

  // ---------- правка ----------
  let editing = false;
  let drag = null;
  let popFor = null;
  let sel = null;
  let undo = [];
  let lastPush = '';
  const BG = ['bgKind', 'bgScene', 'bgPanels', 'bgNewtab', 'bgDim', 'bgImage', 'bgLive'];
  const wasDefault = { on: false };
  // Правка из приветствия (ui/settings.js, шаг «mine»): { host, changed }. Список виджетов и фонов
  // переезжает в host, а «Готово» на странице нет — правку заканчивает само приветствие.
  let guided = null;

  const bar = document.createElement('div');
  bar.className = 'nte-bar';
  bar.setAttribute('role', 'toolbar');
  bar.setAttribute('aria-label', 'Настройка страницы');
  bar.innerHTML = `<button class="btn ghost" data-e="widgets">${icon('plus')}<span>Виджеты</span></button><button class="btn ghost" data-e="bg">${icon('palette')}<span>Фон</span></button><i></i>`
    + `<button class="btn ghost" data-e="undo" title="Отменить (Ctrl+Z)" aria-label="Отменить">${icon('undo')}</button><button class="btn ghost" data-e="reset"><span>Сбросить</span></button><button class="btn primary" data-e="done">Готово</button>`;
  const side = document.createElement('aside');
  side.className = 'nte-side';
  const pop = document.createElement('div');
  pop.className = 'nte-pop';
  pop.setAttribute('role', 'dialog');
  const guideX = document.createElement('i');
  guideX.className = 'nte-gx';
  const guideY = document.createElement('i');
  guideY.className = 'nte-gy';
  const file = document.createElement('input');
  file.type = 'file';
  file.accept = 'image/png,image/jpeg,image/webp,image/gif,image/avif,image/bmp';
  file.hidden = true;
  const filmFile = document.createElement('input');
  filmFile.type = 'file';
  filmFile.accept = 'video/mp4,video/webm,video/quicktime,.mp4,.m4v,.mov,.webm';
  filmFile.hidden = true;
  const openBtn = document.createElement('button');
  openBtn.className = 'nt-hist nt-tune';
  openBtn.title = 'Настроить страницу: виджеты и фон';
  openBtn.innerHTML = `${icon('sliders')}<span>Настроить</span>`;
  openBtn.addEventListener('click', () => edit('widgets'));
  if (!incognito) page.append(openBtn, bar, side, pop, guideX, guideY, file, filmFile);

  // Запомнить, как было, перед правкой. Подряд идущие правки одного (tag) — один шаг.
  function push(tag = '') {
    if (tag && tag === lastPush) return;
    lastPush = tag;
    undo.push(JSON.stringify({ l: layout, bg: Object.fromEntries(BG.map((k) => [k, ax.A[k]])) }));
    if (undo.length > 60) undo.shift();
    sync();
  }
  function back() {
    const was = undo.pop();
    lastPush = '';
    if (!was) return;
    const s = JSON.parse(was);
    layout = s.l;
    Object.assign(ax.A, s.bg);
    closePop();
    build();
    ax.applyAppearance();
    store();
    sync();
  }
  // После правки: новая область отсчёта, запись, места.
  function changed() {
    const { w, h } = area();
    // Доли не меняются, а область — та, что на экране: в ней теперь и задумано.
    if (scale) { layout.w = w / scale; layout.h = h / scale; }
    store();
    place();
    sync();
  }

  function dress(rec) {
    const t = TYPES[rec.item.t];
    rec.body.inert = true;
    const h = document.createElement('div');
    h.className = 'nwe';
    h.tabIndex = 0;
    h.setAttribute('role', 'group');
    h.setAttribute('aria-label', `${t.name}. Стрелки двигают, плюс и минус меняют размер, Delete убирает`);
    h.innerHTML = `<button class="nwe-x" data-rm title="Убрать" aria-label="Убрать">${icon('minus')}</button><span class="nwe-t"><button data-o title="Вид и настройки" aria-label="Вид и настройки">${icon('palette')}</button></span><i class="nwe-s" title="Потяните, чтобы изменить размер. Двойной щелчок — обычный"></i>`;
    rec.el.append(h);
  }
  function undress(rec) {
    rec.body.inert = false;
    rec.el.querySelector('.nwe')?.remove();
  }

  function edit(what) {
    if (incognito || !shown) return;
    if (!editing) {
      flush();
      editing = true;
      undo = [];
      lastPush = '';
      wasDefault.on = !layout;
      wasDefault.bytes = '';
      page.scrollTop = 0;
      page.classList.add('edit');
      if (document.activeElement && page.contains(document.activeElement)) document.activeElement.blur();
      for (const r of els.values()) dress(r);
      if (!layout) fromDefault();
      wasDefault.bytes = JSON.stringify(layout);
      place();
    }
    openSide(what || null);
    sync();
  }
  function done() {
    if (!editing) return;
    closePop();
    openSide(null);
    editing = false;
    drag = null;
    page.classList.remove('edit');
    const byGuide = !!guided;
    if (guided) {
      guided = null;
      page.classList.remove('guided');
      page.append(side);
    }
    for (const r of els.values()) undress(r);
    // Ничего не двигали — страница остаётся столбиком по умолчанию.
    if (wasDefault.on && layout && JSON.stringify(layout) === wasDefault.bytes) {
      layout = null;
      seen = 'null';
      if (ax.A.ntLayout) { ax.A.ntLayout = null; dirty = true; }
      build();
    }
    flush();
    place();
    if (!byGuide) ax.done();
  }
  // host — начать правку из приветствия, null — закончить. false — новой вкладки на экране нет.
  function guide(host, onChange) {
    if (!host) { if (guided) done(); return true; }
    edit(null);
    if (!editing) return false;
    guided = { host, changed: onChange };
    page.classList.add('guided');
    host.append(side);
    return true;
  }
  function reset() {
    push();
    // Заметки и дела со страницы пропадают вместе с виджетами; «Отменить» их вернёт.
    layout = null;
    build();
    fromDefault();
    Object.assign(ax.A, { bgKind: 'theme', bgPanels: true, bgNewtab: true });
    ax.applyAppearance();
    changed();
    if (sideWhat === 'bg') drawBg();
  }

  function sync() {
    bar.querySelector('[data-e=undo]').disabled = !undo.length;
    guided?.changed();
    for (const b of bar.querySelectorAll('[data-e=widgets],[data-e=bg]')) b.classList.toggle('on', b.dataset.e === sideWhat);
    if (sideWhat === 'widgets') {
      for (const b of side.querySelectorAll('[data-add]')) {
        const t = b.dataset.add;
        const n = layout.items.filter((i) => i.t === t).length;
        b.classList.toggle('has', n > 0);
        b.querySelector('em').innerHTML = TYPES[t].one && n ? icon('check') : n ? String(n) : icon('plus');
        b.title = TYPES[t].one && n ? 'Уже на странице: щелчок уберёт' : 'Поставить на страницу';
      }
    }
  }

  // ---------- панель справа: виджеты и фон ----------
  let sideWhat = null;
  function openSide(what) {
    sideWhat = what;
    side.classList.toggle('on', !!what);
    side.inert = !what;
    // Закрытая панель не держит в памяти галерею: содержимое уходит, когда она уехала.
    if (!what) setTimeout(() => { if (!sideWhat) side.replaceChildren(); }, 600);
    if (what === 'widgets') drawWidgets();
    else if (what === 'bg') drawBg();
    sync();
  }
  const sideHead = (title, note) => `<div class="nte-h"><span><b>${title}</b><small>${note}</small></span><button class="ib sm" data-e="close" title="Закрыть" aria-label="Закрыть">${icon('x')}</button></div>`;
  function drawWidgets() {
    side.setAttribute('aria-label', 'Виджеты');
    side.innerHTML = sideHead('Виджеты', 'Щёлкните, чтобы поставить. На странице их можно таскать мышью и растягивать за угол')
      + `<div class="nte-list">${GROUPS.map((g) => `<h5>${g}</h5>${Object.entries(TYPES).filter(([, d]) => d.group === g).map(([t, d]) => `<button class="nte-w" data-add="${t}"><span class="nte-ic" style="--hue:${d.hue}">${icon(d.icon)}</span><span><b>${d.name}</b><small>${d.note}</small></span><em></em></button>`).join('')}`).join('')}</div>`;
  }
  // Что показано выбранным: перерисовываем панель, только когда поменялось именно это.
  let bgKey = '';
  const bgNow = () => ['bgKind', 'bgScene', 'bgImage', 'bgNewtab', 'bgLive', 'bgVideo'].map((k) => ax.A[k]).join() + Live.videoStill(ax.A.bgVideo);
  function drawBg() {
    const { A } = ax;
    bgKey = bgNow();
    const at = side.querySelector('.nte-list')?.scrollTop || 0;
    side.setAttribute('aria-label', 'Фон');
    const kind = A.bgNewtab === false ? 'theme' : A.bgKind;
    const thumb = (id, name, on, css) => `<button class="nte-bg${on ? ' on' : ''}" data-bg="${id}" aria-pressed="${on}"><i ${css}></i><span>${name}</span></button>`;
    const own = +A.bgImage > 0;
    const film = +A.bgVideo > 0;
    const moving = kind === 'live' || kind === 'video';
    side.innerHTML = sideHead('Фон', 'Все фоны нарисованы внутри Bastion и ничего не качают из сети')
      + `<div class="nte-list"><div class="nte-grid">${thumb('theme', 'Как в теме', kind === 'theme' || !kind, 'class="glow"')}${thumb('image', own ? 'Своя картинка' : 'Своя картинка…', kind === 'image' && own, own ? `style="background-image:url('wallpaper.jpg?v=${Math.round(+A.bgImage)}')"` : 'class="none"')}${thumb('video', film ? 'Своё видео' : 'Своё видео…', kind === 'video' && film, Live.videoStill(A.bgVideo) ? `style="background-image:url('${Live.videoStill(A.bgVideo)}')"` : 'class="none"')}</div>`
      + `<div class="nte-row"><button class="btn" data-e="pick">${own ? 'Другая картинка…' : 'Картинка…'}</button><button class="btn" data-e="film">${film ? 'Другое видео…' : 'Видео…'}</button><button class="btn ghost" data-e="luck" title="Поставить случайный фон">Случайный</button><button class="btn ghost" data-e="colors">Свой цвет</button></div>`
      + `<label class="nte-f"${kind === 'theme' ? ' hidden' : ''}><span>Затемнение</span><input type="range" min="0" max="0.8" step="0.05" data-bgk="bgDim" value="${num(+A.bgDim, 0.25)}"></label>`
      + `<label class="nte-f"${kind === 'theme' ? ' hidden' : ''}><span>И за вкладками с адресной строкой</span><input type="checkbox" class="tg" data-bgk="bgPanels"${A.bgPanels !== false ? ' checked' : ''}></label>`
      + `<label class="nte-f"${moving ? '' : ' hidden'}><span>Скорость</span><input type="range" min="0.25" max="2" step="0.25" data-bgk="liveSpeed" value="${num(+A.liveSpeed, 1)}"></label>`
      + Live.groups.map((g) => `<h5>${g.name}</h5><div class="nte-grid">${g.items.map((i) => thumb(`live:${i.id}`, i.name, kind === 'live' && A.bgLive === i.id, '')).join('')}</div>`).join('')
      + Backdrops.groups.map((g) => `<h5>${g.name}</h5><div class="nte-grid">${g.items.map((i) => thumb(i.id, i.name, kind === 'scene' && A.bgScene === i.id, '')).join('')}</div>`).join('') + '</div>';
    // Картинки рисуем по очереди, чтобы панель открылась сразу.
    const list = side.querySelector('.nte-list');
    list.scrollTop = at;
    Backdrops.paint([...side.querySelectorAll('[data-bg]')].filter((b) => Backdrops.has(b.dataset.bg)).map((b) => [b.firstChild, b.dataset.bg]));
    Live.paint([...side.querySelectorAll('[data-bg^="live:"]')].map((b) => [b.firstChild, b.dataset.bg.slice(5)]));
    for (const r of list.querySelectorAll('input[type=range]')) fill(r);
  }
  const fill = (r) => r.style.setProperty('--fill', `${((r.value - r.min) / (r.max - r.min)) * 100}%`);
  // Фон, выбранный здесь, — фон этой страницы: за панели окна он сам не заходит,
  // если раньше у окна своего фона не было.
  function pageOnly() {
    if (ax.A.bgKind === 'theme' || ax.A.bgNewtab === false) ax.A.bgPanels = false;
    ax.A.bgNewtab = true;
  }
  function pickBg(id) {
    if (id === 'image' && !(+ax.A.bgImage > 0)) { file.click(); return; }
    if (id === 'video' && !(+ax.A.bgVideo > 0)) { filmFile.click(); return; }
    const live = id.startsWith('live:');
    push();
    if (id === 'theme') Object.assign(ax.A, { bgKind: 'theme' });
    else {
      pageOnly();
      ax.A.bgKind = live ? 'live' : id === 'image' || id === 'video' ? id : 'scene';
      if (live) ax.A.bgLive = id.slice(5);
      else if (ax.A.bgKind === 'scene') ax.A.bgScene = id;
    }
    ax.applyAppearance();
    ax.saveSettings();
    drawBg();
  }
  file.addEventListener('change', () => {
    const f = file.files?.[0];
    file.value = '';
    if (!f) return;
    push();
    // Настройки фона поменяются, когда картинка ляжет в профиль (settings.js, onWallpaper).
    ax.pickWallpaper(f, pageOnly);
  });
  filmFile.addEventListener('change', () => {
    const f = filmFile.files?.[0];
    filmFile.value = '';
    if (!f) return;
    push();
    ax.pickVideo(f, pageOnly);
  });

  // ---------- добавить и убрать ----------
  function add(t) {
    const def = TYPES[t];
    if (def.one && els.has(t)) { remove(t); return; }
    if (layout.items.length >= MAX) { ax.toast(`На странице уже ${MAX} виджетов: уберите лишние`); return; }
    push();
    const item = { id: def.one ? t : `${t}-${Date.now().toString(36)}`, t, x: 0.5, y: 0.5, k: 1, o: {} };
    layout.items.push(item);
    const rec = mount(item);
    const { w, h } = area();
    const [W, H] = [w / scale, h / scale];
    const list = boxes(W, H);
    const me = list.find((b) => b.rec === rec);
    // Свободное место поближе к середине; панель справа и полоса снизу его закрывают.
    // Не нашлось — под панелью тоже место: её закроют.
    let best = null;
    const look = (right) => {
      for (let y = 24; y + me.h < H - 80; y += 16) for (let x = 24; x + me.w < right - 16; x += 16) {
        const at = { x, y, w: me.w, h: me.h };
        if (list.some((b) => b !== me && hit(at, b, 20))) continue;
        const d = Math.hypot(x + me.w / 2 - W / 2, y + me.h / 2 - H * 0.45);
        if (!best || d < best.d) best = { x, y, d };
      }
    };
    look(guided ? W : W - 350 / scale);
    if (!best) look(W);
    if (best) { item.x = (best.x + me.w / 2) / W; item.y = best.y / H; }
    changed();
    pace();
    rec.el.classList.add('in');
    rec.el.addEventListener('animationend', () => rec.el.classList.remove('in'), { once: true });
    select(rec);
    if (t === 'weather') openPop(rec);
  }
  function remove(id) {
    if (!els.has(id)) return;
    push();
    if (popFor?.item.id === id) closePop();
    unmount(id);
    layout.items = layout.items.filter((i) => i.id !== id);
    changed();
    pace();
  }
  function select(rec) {
    sel?.el.classList.remove('sel');
    sel = rec;
    rec?.el.classList.add('sel');
  }

  // ---------- мышь: двигать и растягивать ----------
  const recOf = (target) => { const el = target.closest?.('.ntw'); return el ? els.get(el.dataset.id) : null; };
  function lines(rec, W, H) {
    const xs = [W / 2];
    const ys = [H / 2];
    for (const b of boxes(W, H)) {
      if (b.rec === rec) continue;
      xs.push(b.x, b.x + b.w / 2, b.x + b.w);
      ys.push(b.y, b.y + b.h / 2, b.y + b.h);
    }
    return { xs, ys };
  }
  // Ближайшая линия к одному из краёв или к середине: [сдвиг, линия].
  function snap(list, at) {
    let best = null;
    for (const l of list) for (const a of at) if (Math.abs(l - a) < 7 && (!best || Math.abs(l - a) < Math.abs(best[0]))) best = [l - a, l];
    return best;
  }
  function guides(x, y) {
    guideX.style.cssText = x == null ? '' : `display:block;left:${x * scale}px`;
    guideY.style.cssText = y == null ? '' : `display:block;top:${y * scale}px`;
  }
  main.addEventListener('pointerdown', (e) => {
    if (!editing || e.button !== 0 || e.target.closest('button')) return;
    const rec = recOf(e.target);
    if (!rec) { select(null); closePop(); return; }
    e.preventDefault();
    rec.el.querySelector('.nwe').focus({ preventScroll: true });
    select(rec);
    const { w, h } = area();
    const [W, H] = [w / scale, h / scale];
    const b = boxes(W, H).find((x) => x.rec === rec);
    drag = { rec, b, W, H, id: e.pointerId, x0: e.clientX, y0: e.clientY, k0: rec.item.k, n: natural(rec), size: !!e.target.closest('.nwe-s'), moved: false, ...lines(rec, W, H) };
    rec.el.setPointerCapture(e.pointerId);
  });
  main.addEventListener('pointermove', (e) => {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    const dx = (e.clientX - d.x0) / scale;
    const dy = (e.clientY - d.y0) / scale;
    if (!d.moved) {
      if (Math.hypot(dx, dy) < 4) return;
      push();
      d.moved = true;
      closePop();
      page.classList.add('dragging');
      d.rec.el.classList.add('lift');
    }
    const { item } = d.rec;
    if (d.size) {
      // Верхний край и середина на месте, угол идёт за мышью.
      const from = d.b.w / 2 + d.b.h;
      let k = d.k0 * Math.max(0.1, (from + dx + dy) / from);
      if (Math.abs(k - 1) < 0.05) k = 1;
      const most = Math.min(2.5, (d.W - 2 * GAP) / d.n.w, (d.H - 2 * GAP) / d.n.h);
      item.k = Math.round(clamp(k, 0.5, Math.max(0.5, most)) * 100) / 100;
      put(boxes(d.W, d.H).find((b) => b.rec === d.rec));
      return;
    }
    let x = clamp(d.b.x + dx, GAP, Math.max(GAP, d.W - d.b.w - GAP));
    let y = clamp(d.b.y + dy, GAP, Math.max(GAP, d.H - d.b.h - GAP));
    let sx = null;
    let sy = null;
    // Alt — без прилипания.
    if (!e.altKey) {
      sx = snap(d.xs, [x, x + d.b.w / 2, x + d.b.w]);
      sy = snap(d.ys, [y, y + d.b.h / 2, y + d.b.h]);
      if (sx) x += sx[0];
      if (sy) y += sy[0];
    }
    guides(sx?.[1], sy?.[1]);
    item.x = (x + d.b.w / 2) / d.W;
    item.y = y / d.H;
    put({ rec: d.rec, x, y });
  });
  function drop(e) {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    drag = null;
    guides();
    page.classList.remove('dragging');
    d.rec.el.classList.remove('lift');
    if (d.moved) changed();
    // Щелчок без движения — настройки виджета.
    else if (e.type === 'pointerup' && !d.size) { if (popFor === d.rec) closePop(); else openPop(d.rec); }
  }
  main.addEventListener('pointerup', drop);
  main.addEventListener('pointercancel', drop);
  main.addEventListener('dblclick', (e) => {
    const rec = editing && e.target.closest('.nwe-s') ? recOf(e.target) : null;
    if (!rec || rec.item.k === 1) return;
    push();
    rec.item.k = 1;
    changed();
  });
  main.addEventListener('click', (e) => {
    if (!editing) return;
    const rec = recOf(e.target);
    if (rec && e.target.closest('[data-rm]')) remove(rec.item.id);
    else if (rec && e.target.closest('[data-o]')) { if (popFor === rec) closePop(); else openPop(rec); }
  });

  // ---------- окошко настроек виджета ----------
  function openPop(rec) {
    closePop();
    popFor = rec;
    select(rec);
    const { item } = rec;
    const def = TYPES[item.t];
    pop.setAttribute('aria-label', def.name);
    const field = (o) => {
      const v = item.o[o.k];
      const note = o.note ? `<small>${o.note}</small>` : '';
      if (o.type === 'check') return `<label class="nte-f"><span>${o.label}</span><input type="checkbox" class="tg" data-k="${o.k}"${!!v !== !!o.not ? ' checked' : ''}></label>`;
      if (o.type === 'seg') return `<div class="ntp-f"><span>${o.label}</span><span class="seg" data-k="${o.k}">${o.of.map(([id, name]) => `<button data-v="${id}" class="${(v || '') === id ? 'on' : ''}">${name}</button>`).join('')}</span></div>`;
      if (o.type === 'select') return `<label class="ntp-f"><span>${o.label}</span><select data-k="${o.k}">${o.of.map(([id, name]) => `<option value="${id}"${(v || o.d) === id ? ' selected' : ''}>${name}</option>`).join('')}</select></label>`;
      const type = { num: `type="number" min="${o.min}" max="${o.max}"`, date: 'type="date"' }[o.type] || `type="text" maxlength="${o.max}" placeholder="${esc(o.ph || '')}" spellcheck="false" autocomplete="off"`;
      return `<label class="ntp-f"><span>${o.label}</span><input ${type} data-k="${o.k}" value="${esc(v ?? o.d ?? '')}">${note}</label>`;
    };
    pop.innerHTML = `<b>${def.name}</b>${(def.opts || []).map(field).join('')}`
      + (def.pics ? `<div class="nte-pics"></div>` : '')
      + `<h5>Вид</h5><div class="nte-views">${def.views.map(([id, name]) => `<button class="nte-v${(item.o.v || '') === id ? ' on' : ''}" data-view="${id}" aria-pressed="${(item.o.v || '') === id}"><span class="nte-pv" inert></span><em>${name}</em></button>`).join('')}</div>`
      + (def.card ? `${field({ k: 's', type: 'seg', label: 'Подложка', of: SKINS })}<button class="btn nte-all" data-all>Такую подложку всем виджетам</button>` : '')
      + `<div class="ntp-f"><span>Цвет</span><span class="nte-cols"><button data-col="" class="auto${item.o.ac ? '' : ' on'}" title="Как в теме" aria-label="Как в теме"></button>${COLORS.map((c) => `<button data-col="${c}" class="${item.o.ac === c ? 'on' : ''}" style="--sw:${c}" title="${c}" aria-label="Цвет ${c}"></button>`).join('')}<label class="own${item.o.ac && !COLORS.includes(item.o.ac) ? ' on' : ''}" title="Свой цвет"><input type="color" data-own value="${COLOR.test(item.o.ac) ? item.o.ac : '#8b9cff'}" aria-label="Свой цвет"></label></span></div>`;
    pop.classList.add('on');
    pop.scrollTop = 0;
    drawPics();
    drawViews();
    placePop();
    pop.querySelector('input:not([type=checkbox],[type=color])')?.focus({ preventScroll: true });
  }
  function placePop() {
    const r = popFor.el.getBoundingClientRect();
    const p = page.getBoundingClientRect();
    const [w, h] = [pop.offsetWidth, pop.offsetHeight];
    const right = r.right - p.left + 12;
    const left = right + w < p.width - 8 ? right : r.left - p.left - 12 - w >= 8 ? r.left - p.left - 12 - w : clamp(r.left - p.left + r.width / 2 - w / 2, 8, Math.max(8, p.width - w - 8));
    const top = left === right || left < r.left - p.left - w ? r.top - p.top : r.bottom - p.top + 10;
    Object.assign(pop.style, { left: `${Math.round(left)}px`, top: `${Math.round(clamp(top, 8, Math.max(8, p.height - h - 80)))}px` });
  }
  // Рисунки на выбор: у кубика и монеты наборы разные, поэтому зависят от вида.
  function drawPics() {
    const { item } = popFor;
    const def = TYPES[item.t];
    const box = pop.querySelector('.nte-pics');
    if (!box) return;
    const v = item.o.v || '';
    const list = def.pics(v);
    const on = list.some(([id]) => id === item.o.p) ? item.o.p : '';
    box.innerHTML = list.length ? `<h5>Рисунок</h5><div>${list.map(([id, name]) => `<button data-pic="${id}" class="${id === on ? 'on' : ''}" aria-pressed="${id === on}"><span class="p-${id || 'first'}" inert>${def.pic(id, v)}</span><em>${name}</em></button>`).join('')}</div>` : '';
    def.painted?.(box);
  }
  // Миниатюры видов: тот же виджет с тем же содержимым, уменьшенный до карточки.
  function drawViews() {
    const { item } = popFor;
    const def = TYPES[item.t];
    for (const b of pop.querySelectorAll('.nte-v')) {
      const box = b.firstChild;
      box.innerHTML = `<div class="ntw" data-w="${item.t}"><div class="nw-b"></div></div>`;
      const el = box.firstChild;
      const body = el.firstChild;
      // Своё содержимое копией: миниатюра ничего не меняет и не хранит.
      const copy = { id: '~', t: item.t, o: { ...clone(item.o), v: b.dataset.view } };
      if (item.t === 'todo' && !copy.o.list?.length) copy.o.list = [{ s: 'Купить хлеб', d: true }, { s: 'Позвонить', d: false }];
      if (item.t === 'note' && !copy.o.text) copy.o.text = 'Текст заметки';
      look(body, copy);
      const view = (def.demo ? def.demo(body) : def.make(body, copy, true)) || {};
      view.tick?.(new Date());
      timers.delete('~');
      const [w, h] = [el.offsetWidth, el.offsetHeight];
      const k = Math.min(1, (box.clientWidth - 12) / w, (box.clientHeight - 12) / h);
      el.style.transform = `translate(-50%,-50%) scale(${k})`;
    }
  }
  function closePop() {
    if (!popFor) return;
    popFor = null;
    if (pop.contains(document.activeElement)) document.activeElement.blur();
    pop.classList.remove('on');
    // Миниатюры видов — целые виджеты: закрытому окошку они не нужны.
    setTimeout(() => { if (!popFor) pop.replaceChildren(); }, 600);
  }
  // Текст применяется, когда допечатали: погода не спрашивает прогноз на каждую букву.
  let optTimer;
  let optRun = null;
  function setOpt(k, v, later) {
    const rec = popFor;
    if (!rec) return;
    push(`${rec.item.id} ${k}`);
    clearTimeout(optTimer);
    optRun = () => {
      optRun = null;
      if (!els.has(rec.item.id)) return;
      const { item } = els.get(rec.item.id);
      if (!setData(item, { [k]: v })) return;
      const open = popFor?.item.id === item.id;
      const id = item.id;
      rebuild(id);
      if (open) { popFor = els.get(id); select(popFor); place(); }
    };
    if (later) optTimer = setTimeout(() => optRun?.(), later); else optRun();
  }
  pop.addEventListener('input', (e) => {
    if (e.target.matches('[data-own]')) {
      for (const x of e.target.closest('.nte-cols').children) x.classList.toggle('on', x.contains(e.target));
      setOpt('ac', e.target.value, 120);
      return;
    }
    const { k } = e.target.dataset;
    const o = popFor && TYPES[popFor.item.t].opts?.find((x) => x.k === k);
    if (!o) return;
    if (o.type === 'check') setOpt(k, e.target.checked !== !!o.not);
    else if (o.type === 'num') setOpt(k, clamp(Math.round(+e.target.value) || o.d, o.min, o.max), 300);
    else if (o.type === 'select' || o.type === 'date') setOpt(k, e.target.value);
    else setOpt(k, e.target.value, k === 'city' ? 900 : 200);
  });
  pop.addEventListener('click', (e) => {
    if (e.target.closest('[data-all]') && popFor) {
      const { id, o } = popFor.item;
      const s = o.s || '';
      push();
      for (const i of layout.items) if (TYPES[i.t].card) i.o.s = s;
      build();
      popFor = els.get(id);
      select(popFor);
      changed();
      return;
    }
    const b = e.target.closest('.seg button,[data-view],[data-col],[data-pic]');
    if (!b) return;
    for (const x of b.parentElement.children) x.classList.toggle('on', x === b);
    if (b.dataset.view != null) { setOpt('v', b.dataset.view); if (popFor) drawPics(); }
    else if (b.dataset.pic != null) setOpt('p', b.dataset.pic);
    else if (b.dataset.col != null) setOpt('ac', b.dataset.col);
    else setOpt(b.parentElement.dataset.k, b.dataset.v);
    // Подложка и цвет меняются и на миниатюрах.
    if (popFor && b.dataset.view == null) drawViews();
  });
  pop.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('input')) return;
    e.preventDefault();
    clearTimeout(optTimer);
    optRun?.();
    closePop();
  });

  // ---------- кнопки и клавиши правки ----------
  function press(e) {
    if (!editing) return;
    const a = e.target.closest('[data-e]')?.dataset.e;
    const t = e.target.closest('[data-add]')?.dataset.add;
    const bg = e.target.closest('[data-bg]')?.dataset.bg;
    if (t) add(t);
    else if (bg) pickBg(bg);
    else if (a === 'widgets' || a === 'bg') openSide(sideWhat === a ? null : a);
    else if (a === 'close') openSide(null);
    else if (a === 'undo') undoLast();
    else if (a === 'reset') reset();
    else if (a === 'done') done();
    else if (a === 'luck') pickBg(Backdrops.any(ax.A.bgScene));
    else if (a === 'pick') file.click();
    else if (a === 'film') filmFile.click();
    else if (a === 'colors') { done(); ax.openSettings('look'); }
  }
  page.addEventListener('click', press);
  // В приветствии панель стоит вне страницы, и её щелчки до страницы не доходят.
  side.addEventListener('click', (e) => { if (guided) press(e); });
  function undoLast() { back(); if (sideWhat === 'bg') drawBg(); }
  side.addEventListener('input', (e) => {
    const k = e.target.dataset.bgk;
    if (!k) return;
    push(k);
    ax.A[k] = e.target.type === 'checkbox' ? e.target.checked : +e.target.value;
    if (e.target.type === 'range') fill(e.target);
    ax.applyAppearance();
    ax.saveSettings();
  });
  document.addEventListener('keydown', (e) => {
    // Приветствие само лежит поверх страницы, но правку под собой не закрывает.
    if (!editing || (ax.blocked() && !guided)) return;
    const typing = e.target.matches?.('input:not([type=checkbox],[type=range]),textarea,select');
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (e.key === 'Escape') { stop(); if (popFor) closePop(); else if (guided) return; else if (sideWhat) openSide(null); else done(); return; }
    if (typing) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ') { stop(); undoLast(); return; }
    const rec = e.target.classList?.contains('nwe') ? recOf(e.target) : null;
    if (!rec || e.ctrlKey || e.metaKey || e.altKey) return;
    const { item } = rec;
    const step = e.shiftKey ? 32 : 8;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (move) {
      stop();
      push(`move ${item.id}`);
      const { w, h } = area();
      const [W, H] = [w / scale, h / scale];
      const b = boxes(W, H).find((x) => x.rec === rec);
      item.x = (clamp(b.x + move[0], GAP, Math.max(GAP, W - b.w - GAP)) + b.w / 2) / W;
      item.y = clamp(b.y + move[1], GAP, Math.max(GAP, H - b.h - GAP)) / H;
      changed();
    } else if (['+', '=', '-'].includes(e.key)) {
      stop();
      push(`size ${item.id}`);
      item.k = Math.round(clamp(item.k + (e.key === '-' ? -0.1 : 0.1), 0.5, 2.5) * 100) / 100;
      changed();
    } else if (e.key === 'Delete' || e.key === 'Backspace') { stop(); remove(item.id); }
    else if (e.key === 'Enter') { stop(); openPop(rec); }
  }, true);
  // Уходим из окна или закрываем его: недописанное — в настройки сразу.
  addEventListener('blur', flush);
  main.addEventListener('focusout', (e) => { if (e.target.closest?.('.ntw')) flush(); });

  // ---------- снаружи ----------
  // Настройки пришли (или поменялись в другом окне).
  function apply() {
    if (incognito) return;
    // Своё ещё не ушло в Rust: пришедшее старше.
    if (dirty || editing) { ax.A.ntLayout = clone(layout); return; }
    const next = read(ax.A.ntLayout);
    const json = JSON.stringify(next);
    if (json === seen) return;
    seen = json;
    layout = next;
    build();
  }
  function render(on) {
    if (on === shown) return;
    if (!on) { done(); flush(); }
    shown = on;
    if (on) {
      const now = new Date();
      for (const r of els.values()) { r.view.tick?.(now); r.view.show?.(); }
      place();
    }
    pace();
  }
  function onWeather(m) {
    const wait = weatherAsk.get(m.city);
    weatherAsk.delete(m.city);
    if (wait) for (const v of wait) v.answer(m);
  }

  build();
  return {
    apply, render, edit, onWeather, guide, openSide,
    undo: undoLast,
    canUndo: () => undo.length > 0,
    editing: () => editing,
    has: (t) => els.has(t),
    // Картинка легла в профиль или настройки фона поменялись не здесь.
    onLook() { if (editing && sideWhat === 'bg' && bgKey !== bgNow()) drawBg(); },
  };
}
