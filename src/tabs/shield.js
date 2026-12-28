// Защита от слежки в странице (все фреймы, до скриптов сайта; см. src/tabs/shield.rs).
// Замечает, что сайт выспрашивает о компьютере и кто слушает мышь с клавиатурой, и
// по настройкам отвечает подменёнными значениями. `C` — настройки, их страница не видит.
((C) => {
  'use strict';
  const http = /^https?:$/;
  const here = location;
  // Сайт вкладки: у фрейма другого сайта он виден только в ancestorOrigins.
  let top = here.hostname;
  let web = http.test(here.protocol);
  const up = here.ancestorOrigins;
  if (up && up.length) {
    try { const u = new URL(up[up.length - 1]); top = u.hostname; web = web || http.test(u.protocol); } catch { return; }
  }
  if (!web || !top) return;
  const under = (host, list) => list.some((d) => host === d || host.endsWith('.' + d));
  if (under(top.replace(/^www\./, ''), C.sites)) return;
  // Проверки «вы не робот» и вход Google сами сверяют браузер: подмена их ломает.
  if (under(here.hostname, C.skip) || (/(^|\.)google\.[a-z.]+$|recaptcha\.net$/.test(here.hostname) && here.pathname.startsWith('/recaptcha/'))
    || /^accounts\.google\./.test(top)) return;

  // ---------- свои ссылки до скриптов сайта ----------
  const { apply, construct, getOwnPropertyDescriptor: descOf, defineProperty: define } = Reflect;
  const NDate = Date;
  const NProxy = Proxy;
  const doc = document;
  const win = window;
  const later = setTimeout.bind(win);
  const NError = Error;
  // Обращение к chrome.webview в каждом новом фрейме стоит миллисекунды, а пустых фреймов
  // (about:blank) сайты создают сотни: в них берём его, только когда есть что сказать.
  const chr = win.chrome;
  const link = () => {
    const wv = chr && chr.webview;
    return wv && typeof wv.postMessage === 'function' ? wv.postMessage.bind(wv) : null;
  };
  let wvPost = http.test(here.protocol) ? link() : undefined;
  const NEvent = CustomEvent;
  const fire = EventTarget.prototype.dispatchEvent;
  const say = JSON.stringify;
  // Linux: сообщение забирает скрипт изолированного мира по секретному имени события.
  const post = (msg) => {
    try {
      if (wvPost === undefined) wvPost = link();
      if (wvPost) wvPost(msg);
      else if (C.channel) apply(fire, doc, [new NEvent(C.channel, { detail: say(msg) })]);
    } catch { /* документ уходит */ }
  };

  // ---------- подменённое выглядит родным ----------
  const shown = new WeakMap();
  const natText = Function.prototype.toString;
  const disguise = (fn, native) => { shown.set(fn, native); return fn; };
  const seen = WeakMap.prototype.get;
  define(Function.prototype, 'toString', {
    ...descOf(Function.prototype, 'toString'),
    value: disguise({ toString() { return apply(natText, apply(seen, shown, [this]) || this, []); } }.toString, natText),
  });
  const named = (fn, native) => {
    define(fn, 'name', { value: native.name, configurable: true });
    define(fn, 'length', { value: native.length, configurable: true });
    return disguise(fn, native);
  };
  // Метод: make(родной) → функция (self, args).
  const method = (obj, name, make) => {
    const d = obj && descOf(obj, name);
    if (!d || typeof d.value !== 'function') return;
    const native = d.value;
    const body = make(native);
    define(obj, name, { ...d, value: named({ m(...a) { return body(this, a); } }.m, native) });
  };
  // Свойство: read(настоящее значение, self) → что увидит сайт. Родной геттер зовём
  // всегда: чужому `this` он, как и положено, ответит ошибкой.
  const getter = (obj, name, read) => {
    const d = obj && descOf(obj, name);
    if (!d || typeof d.get !== 'function') return;
    const native = d.get;
    define(obj, name, { ...d, get: named({ g() { return read(apply(native, this, []), this); } }.g, native) });
  };
  const proto = (name) => win[name] && win[name].prototype;

  // ---------- что замечено ----------
  // Каждый вид — один раз на документ: кто спросил (сайт скрипта) и подменён ли ответ.
  const noted = new Set();
  let queue = [];
  const send = () => { const k = queue; queue = []; post({ axsh: 1, k }); };
  // Отпечаток часто снимают во фрейме, который тут же убирают вместе с его таймерами:
  // из фреймов сообщаем сразу.
  const framed = win !== win.top;
  const push = (kind, by, hid) => {
    const key = `${kind}|${by}|${hid ? 1 : 0}`;
    if (noted.has(key) || noted.size > 60) return;
    noted.add(key);
    if (!queue.length && !framed) later(send, 200);
    queue.push([kind, by, hid ? 1 : 0]);
    if (framed) send();
  };
  // Адреса скриптов в стеке, от того, кто нас позвал.
  const stack = () => {
    const old = NError.stackTraceLimit;
    try {
      NError.stackTraceLimit = 25;
      return (new NError().stack || '').match(/https?:\/\/[^\s)]+/g) || [];
    } catch { return []; } finally { NError.stackTraceLimit = old; }
  };
  const hostIn = (url) => { const m = /^https?:\/\/([^\s/:)?#]+)/.exec(url || ''); return m ? m[1].toLowerCase() : here.hostname || top; };
  const asked = new Set();
  const note = (kind, hid) => {
    const key = hid ? kind : `${kind}!`;
    if (asked.has(key)) return;
    asked.add(key);
    push(kind, hostIn(stack()[0]), hid);
  };
  // Сайт без поддомена: a.b.example.co.uk → example.co.uk.
  const base = (host) => {
    const p = host.split('.');
    const n = p.length > 2 && p[p.length - 1].length === 2 && p[p.length - 2].length <= 3 ? 3 : 2;
    return p.slice(-n).join('.');
  };
  const own = base(top);
  // Свой ли это скрипт: того же сайта, с похожим именем (chase.com и chasecdn.com) или с
  // адреса, откуда сайт грузит почти всё (github.githubassets.com). Счётчиков и рекламы с
  // одного адреса — от силы пять-шесть.
  const MANY = 8;
  const alike = (a, b) => a.length > 3 && b.startsWith(a);
  const isOwn = (host) => {
    const b = base(host);
    const name = b.split('.')[0];
    for (const mine of [own, base(here.hostname)]) {
      const short = mine.split('.')[0];
      if (b === mine || alike(short, name) || alike(name, short)) return true;
    }
    if (C.recorders.some((r) => under(host, r[1]))) return false;
    let n = 0;
    try {
      for (const e of performance.getEntriesByType('resource')) if (e.initiatorType === 'script' && base(new URL(e.name).hostname) === b && ++n >= MANY) return true;
    } catch { /* адрес без сайта */ }
    return false;
  };

  // Число от имени сайта: на одном сайте подмена всегда та же, на разных — разная,
  // а после перезапуска Bastion — новая.
  const hash = (text) => {
    let h = 2166136261 ^ C.seed;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return (h ^ (h >>> 16)) >>> 0;
  };
  const seed = hash(own);
  const pick = (list, salt) => list[hash(own + salt) % list.length];

  // ---------- запись действий ----------
  const recorder = (url) => {
    let host;
    try { host = new URL(url, here.href).hostname; } catch { return; }
    for (const [name, domains] of C.recorders) if (under(host, domains)) return name;
  };
  // Скрипт записи загрузился ('load') или его не пустил блокировщик ('error').
  const watchScript = (e) => {
    const el = e.target;
    if (!el || el.tagName !== 'SCRIPT' || !el.src) return;
    const name = recorder(el.src);
    if (name && !under(here.hostname, C.recorders.find((r) => r[0] === name)[1])) push('record', name, e.type === 'error');
  };
  const listen = EventTarget.prototype.addEventListener;
  // На документ, а не на окно: `load` элементов до окна не доходит.
  apply(listen, doc, ['load', watchScript, true]);
  apply(listen, doc, ['error', watchScript, true]);

  const GROUP = {
    mousemove: 1, pointermove: 1, touchmove: 1,
    keydown: 2, keyup: 2, keypress: 2, input: 2,
    click: 4, mousedown: 4, pointerdown: 4, touchstart: 4,
    scroll: 8, wheel: 8, copy: 8, visibilitychange: 8,
  };
  // Защита от роботов и отчёты об ошибках заменяют addEventListener своим: верхний в
  // стеке тогда всегда их скрипт. Зовём замену сами и считаем её строки в стеке.
  let ours;
  let depth = -1;
  const wraps = new WeakMap();
  const wrapped = (self) => {
    const now = (self || win).addEventListener;
    if (now === ours || typeof now !== 'function') return 0;
    let n = wraps.get(now);
    if (n === undefined) {
      wraps.set(now, 0);
      depth = 0;
      const outer = stack().length;
      try { apply(now, new EventTarget(), ['message', () => {}]); } catch { /* замена ждёт окно */ }
      n = Math.max(0, depth - outer);
      depth = -1;
      wraps.set(now, n);
    }
    return n;
  };
  // Мышь, клавиши и ещё что-то на всей странице от одного чужого скрипта — это он следит.
  // Свои скрипты сайта слушают то же ради меню и горячих клавиш, о них молчим.
  const heard = new Map();
  let looked = 0;
  method(EventTarget.prototype, 'addEventListener', (native) => (self, a) => {
    if (depth === 0) { depth = stack().length; return undefined; }
    const group = GROUP[a[0]];
    if (group && (self == null || self === win || self === doc || self === doc.documentElement || self === doc.body)
      && (C.deaf || looked < 400)) {
      looked++;
      const url = (stack()[wrapped(self)] || '').replace(/[?#].*|(:\d+){1,2}$/g, '');
      const by = hostIn(url);
      const drop = C.deaf && group < 4 && !isOwn(by);
      const before = heard.get(url) || 0;
      const all = before | group;
      heard.set(url, all);
      // Что адрес «свой», видно, когда страница загрузилась.
      const full = (v) => (v & 3) === 3 && v > 3;
      if (full(all) && !full(before)) {
        if (drop) push('actions', by, true);
        else later(() => { if (!isOwn(by)) push('actions', by, false); }, 2500);
      }
      if (drop) return undefined;
    }
    return apply(native, self, a);
  });
  ours = EventTarget.prototype.addEventListener;

  // Незнакомая программа записи: следит за каждым изменением страницы и хочет знать, что
  // было до него. На проверенных сайтах (.github/site-check) это почти всегда запись:
  // Sentry, Amplitude, Glassbox, Datadog; изредка — замена блоков страницы на лету.
  method(proto('MutationObserver'), 'observe', (native) => (self, a) => {
    const [t, o] = a;
    if (o && o.characterDataOldValue && o.childList && o.subtree && o.attributes !== false && !o.attributeFilter
      && (o.attributes || o.attributeOldValue) && (t === doc || t === doc.documentElement || t === doc.body)) {
      const by = hostIn(stack()[0]);
      if (!C.recorders.some((x) => under(by, x[1]))) {
        push('replay', by, C.replay);
        if (C.replay) return undefined;
      }
    }
    return apply(native, self, a);
  });

  // ---------- «ушёл со вкладки» ----------
  if (C.stay) {
    const D = Document.prototype;
    getter(D, 'hidden', () => false);
    getter(D, 'visibilityState', () => 'visible');
    getter(D, 'webkitHidden', () => false);
    getter(D, 'webkitVisibilityState', () => 'visible');
    method(D, 'hasFocus', (native) => (self, a) => { apply(native, self, a); return true; });
    // Наш обработчик первый: дальше событие не идёт.
    const stop = Event.prototype.stopImmediatePropagation;
    const quiet = (e) => { if (e.target === doc || e.target === win) apply(stop, e, []); };
    for (const type of ['visibilitychange', 'webkitvisibilitychange', 'blur']) apply(listen, win, [type, quiet, true]);
  }

  // ---------- часовой пояс ----------
  const NFormat = Intl.DateTimeFormat;
  let zone = C.tz === 'random' ? pick(C.zones, 'tz') : C.tz;
  if (zone) { try { new NFormat('en-US', { timeZone: zone }); } catch { zone = ''; } }
  const lang = C.lang;
  // Параметры с нашим поясом, если сайт не назвал свой. `null` и числа родной метод
  // отвергнет сам.
  const zoned = (o) => {
    if (!zone || o === null || (o !== undefined && typeof o !== 'object') || (o && o.timeZone !== undefined)) return o;
    const n = Object.create(o || null);
    define(n, 'timeZone', { value: zone, enumerable: true, configurable: true, writable: true });
    return n;
  };
  const localed = (l) => (l === undefined && lang ? lang : l);
  const wrapIntl = (name, prep) => {
    const Native = Intl[name];
    if (typeof Native !== 'function') return;
    const P = new NProxy(Native, {
      apply: (t, self, a) => apply(t, self, prep(a)),
      construct: (t, a, target) => construct(t, prep(a), target === P ? t : target),
    });
    define(Native.prototype, 'constructor', { ...descOf(Native.prototype, 'constructor'), value: P });
    define(Intl, name, { ...descOf(Intl, name), value: disguise(P, Native) });
  };
  if (zone || lang) wrapIntl('DateTimeFormat', (a) => [localed(a[0]), zoned(a[1])]);
  if (lang) for (const n of ['NumberFormat', 'Collator', 'PluralRules', 'RelativeTimeFormat', 'ListFormat']) wrapIntl(n, (a) => [localed(a[0]), a[1]]);
  method(NFormat.prototype, 'resolvedOptions', (native) => (self, a) => { note('timezone', !!zone); return apply(native, self, a); });

  const P = NDate.prototype;
  if (zone || lang) {
    for (const n of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) {
      method(P, n, (native) => (self, a) => apply(native, self, [localed(a[0]), zoned(a[1])]));
    }
  }
  if (lang) method(Number.prototype, 'toLocaleString', (native) => (self, a) => apply(native, self, [localed(a[0]), a[1]]));

  if (!zone) {
    method(P, 'getTimezoneOffset', (native) => (self, a) => { note('timezone', false); return apply(native, self, a); });
  } else {
    const N = {};
    for (const n of Object.getOwnPropertyNames(P)) if (typeof P[n] === 'function') N[n] = P[n];
    const UTC = NDate.UTC;
    const time = (d) => apply(N.getTime, d, []);
    const set = (d, t) => apply(N.setTime, d, [t]);
    const parts = new NFormat('en-US', {
      timeZone: zone, hourCycle: 'h23', era: 'short', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
    });
    const toParts = NFormat.prototype.formatToParts;
    // Date.UTC от частей: годы 0–99 он читает как 19xx, поэтому через setUTCFullYear.
    const utc = (y, mo, d, h, mi, s, ms) => {
      const x = new NDate(UTC(2000, 0, 1, h, mi, s, ms));
      const shift = time(x) - UTC(2000, 0, 1);
      const day = new NDate(0);
      apply(N.setUTCFullYear, day, [y, mo, d]);
      return time(day) + shift;
    };
    // Сдвиг пояса в мс. Меняется только на границе четверти часа — их и помним.
    const known = new Map();
    const shiftAt = (t) => {
      const q = Math.floor(t / 900000);
      let v = known.get(q);
      if (v === undefined) {
        const f = {};
        for (const p of apply(toParts, parts, [q * 900000])) f[p.type] = p.value;
        const y = f.era === 'BC' || f.era === 'B' ? 1 - f.year : +f.year;
        v = utc(y, f.month - 1, +f.day, +f.hour, +f.minute, +f.second, 0) - q * 900000;
        if (known.size > 5000) known.clear();
        known.set(q, v);
      }
      return v;
    };
    // Время «на часах» пояса → настоящее. Час, который бывает дважды или пропущен
    // (перевод часов), — по сдвигу до перевода, как велит стандарт.
    const fromLocal = (l) => {
      if (l !== l) return l;
      const before = shiftAt(l - 864e5);
      const after = shiftAt(l + 864e5);
      return before === after || shiftAt(l - before) === before || shiftAt(l - after) !== after ? l - before : l - after;
    };
    // Дата, у которой UTC-поля — это местные поля нашего пояса.
    const local = (t) => new NDate(t === t ? t + shiftAt(t) : t);

    for (const f of ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds']) {
      method(P, `get${f}`, () => (self) => apply(N[`getUTC${f}`], local(time(self)), []));
    }
    method(P, 'getYear', () => (self) => apply(N.getUTCFullYear, local(time(self)), []) - 1900);
    method(P, 'getTimezoneOffset', () => (self) => {
      const t = time(self);
      note('timezone', true);
      return t === t ? -shiftAt(t) / 60000 || 0 : t;
    });
    for (const f of ['FullYear', 'Month', 'Date', 'Hours', 'Minutes', 'Seconds', 'Milliseconds']) {
      method(P, `set${f}`, () => (self, a) => {
        const t = time(self);
        // Год чинит и негодную дату, остальное — нет (как в стандарте).
        const x = t !== t && f === 'FullYear' ? new NDate(0) : local(t);
        apply(N[`setUTC${f}`], x, a);
        return set(self, fromLocal(time(x)));
      });
    }
    method(P, 'setYear', () => (self, a) => {
      const y = Math.trunc(+a[0]);
      return apply(P.setFullYear, self, [y >= 0 && y <= 99 ? 1900 + y : +a[0]]);
    });

    const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const two = (n) => String(n).padStart(2, '0');
    const longName = new NFormat(lang || undefined, { timeZone: zone, timeZoneName: 'long' });
    const dateText = (t) => {
      const d = local(t);
      const y = apply(N.getUTCFullYear, d, []);
      return `${DAYS[apply(N.getUTCDay, d, [])]} ${MONTHS[apply(N.getUTCMonth, d, [])]} ${two(apply(N.getUTCDate, d, []))} ${y < 0 ? '-' : ''}${String(Math.abs(y)).padStart(4, '0')}`;
    };
    const timeText = (t) => {
      const d = local(t);
      const m = Math.trunc(shiftAt(t) / 60000);
      const a = Math.abs(m);
      const name = (apply(toParts, longName, [t]).find((p) => p.type === 'timeZoneName') || {}).value;
      return `${two(apply(N.getUTCHours, d, []))}:${two(apply(N.getUTCMinutes, d, []))}:${two(apply(N.getUTCSeconds, d, []))} GMT${m < 0 ? '-' : '+'}${two(Math.floor(a / 60))}${two(a % 60)}${name ? ` (${name})` : ''}`;
    };
    const texts = { toString: (t) => `${dateText(t)} ${timeText(t)}`, toDateString: dateText, toTimeString: timeText };
    for (const n of Object.keys(texts)) {
      method(P, n, () => (self) => { const t = time(self); return t === t ? texts[n](t) : 'Invalid Date'; });
    }

    // Строка без пояса — местное время: родной разбор взял бы пояс компьютера.
    const nparse = NDate.parse;
    const parse = (s) => {
      const t = nparse(s);
      if (t !== t || /^\s*[+-]?\d{4,6}(-\d\d(-\d\d)?)?\s*$/.test(s)
        || /(\b(GMT|UTC?|[ECMP][SD]T)\b|\dZ|:\d\d(\.\d+)?\s*(GMT|UTC)?\s*[+-]\d\d(:?\d\d)?)\s*([+-]\d{2,4})?\s*(\([^)]*\))?\s*$/i.test(s)) return t;
      const d = new NDate(t);
      const g = (f) => apply(N[`get${f}`], d, []);
      return fromLocal(utc(g('FullYear'), g('Month'), g('Date'), g('Hours'), g('Minutes'), g('Seconds'), g('Milliseconds')));
    };
    method(NDate, 'parse', () => (_, a) => parse(String(a[0])));
    const FakeDate = new NProxy(NDate, {
      apply: () => texts.toString(NDate.now()),
      construct: (t, a, target) => {
        const to = target === FakeDate ? t : target;
        if (a.length === 1 && typeof a[0] === 'object' && a[0] !== null && !(a[0] instanceof t)) {
          const p = a[0][Symbol.toPrimitive] ? a[0][Symbol.toPrimitive]('default') : (() => { const v = a[0].valueOf(); return typeof v === 'object' ? a[0].toString() : v; })();
          return construct(t, [typeof p === 'string' ? parse(p) : p], to);
        }
        if (a.length === 1 && typeof a[0] === 'string') return construct(t, [parse(a[0])], to);
        if (a.length < 2) return construct(t, a, to);
        const n = a.slice(0, 7).map(Number);
        const v = [n[0], n[1], n[2] ?? 1, n[3] ?? 0, n[4] ?? 0, n[5] ?? 0, n[6] ?? 0].map(Math.trunc);
        const y = v[0] >= 0 && v[0] <= 99 ? 1900 + v[0] : v[0];
        return construct(t, [v.some((x) => x !== x) ? NaN : fromLocal(utc(y, ...v.slice(1)))], to);
      },
    });
    define(P, 'constructor', { ...descOf(P, 'constructor'), value: FakeDate });
    define(win, 'Date', { ...descOf(win, 'Date'), value: disguise(FakeDate, NDate) });

    const now = win.Temporal && win.Temporal.Now;
    if (now) {
      method(now, 'timeZoneId', () => () => { note('timezone', true); return zone; });
      for (const n of ['zonedDateTimeISO', 'plainDateTimeISO', 'plainDateISO', 'plainTimeISO']) {
        method(now, n, (native) => (self, a) => apply(native, self, [a[0] === undefined ? zone : a[0]]));
      }
    }
  }

  // ---------- языки ----------
  const NAV = Navigator.prototype;
  const langs = lang && Object.freeze(lang.includes('-') ? [lang, lang.split('-')[0]] : [lang]);
  getter(NAV, 'languages', (v) => { note('lang', !!lang); return langs || v; });
  if (lang) getter(NAV, 'language', () => lang);

  // ---------- картинка (canvas) ----------
  const noisy = C.canvas === 'noise';
  const blank = C.canvas === 'blank';
  // Меняет на единицу один цвет у каждой ~97-й точки: глазу не видно, а отпечаток
  // другой. Место точки зависит только от её координат, поэтому повторное чтение,
  // чтение по частям и toDataURL согласны между собой.
  const STEP = 97;
  const stir = (data, w, x0, y0) => {
    if (!(data instanceof Uint8ClampedArray) && !(data instanceof Uint8Array)) return;
    const h = Math.floor(data.length / 4 / w);
    for (let y = 0; y < h; y++) {
      const r = Math.imul(seed ^ (y0 + y), 2654435761) >>> 0;
      for (let x = (((r % STEP) - x0) % STEP + STEP) % STEP; x < w; x += STEP) {
        const i = (y * w + x) * 4;
        if (data[i + 3] === 255) data[i + ((r >>> 8) % 3)] ^= 1;
      }
    }
  };
  const C2D = proto('CanvasRenderingContext2D');
  const O2D = proto('OffscreenCanvasRenderingContext2D');
  const HC = proto('HTMLCanvasElement');
  const OC = proto('OffscreenCanvas');
  const written = new WeakSet();
  // Столько разных семейств страница для себя не меряет: это перебор установленных.
  const FONTS = 20;
  const fonts = new Set();
  let lastFont = '';
  const tried = (family) => {
    if (fonts.size >= FONTS) return;
    fonts.add(family);
    if (fonts.size === FONTS) note('fonts', false);
  };
  // То же по размерам элементов. Размеры читают часто, поэтому смотрим первые чтения,
  // а потом возвращаем родное свойство.
  for (const n of ['offsetWidth', 'offsetHeight']) {
    const E = HTMLElement.prototype;
    const native = descOf(E, n);
    let left = 20000;
    let mine;
    getter(E, n, (v, self) => {
      if (left-- > 0 && fonts.size < FONTS) { const f = self.style.fontFamily; if (f) tried(f); }
      else if (descOf(E, n).get === mine) define(E, n, native);
      return v;
    });
    mine = descOf(E, n).get;
  }
  const readData = new Map();
  for (const X of [C2D, O2D]) {
    if (!X) continue;
    // Текст на холсте, который никто не показывает, — так и снимают отпечаток.
    for (const n of ['fillText', 'strokeText']) {
      method(X, n, (native) => (self, a) => { const r = apply(native, self, a); written.add(self.canvas); return r; });
    }
    method(X, 'measureText', (native) => (self, a) => {
      const r = apply(native, self, a);
      if (fonts.size < FONTS) {
        const f = self.font;
        if (f !== lastFont) {
          lastFont = f;
          tried(f.replace(/^.*?\d[\d.]*px\S*\s*/, ''));
        }
      }
      return r;
    });
    readData.set(X, X.getImageData);
    method(X, 'getImageData', (native) => (self, a) => {
      const r = apply(native, self, a);
      const c = self.canvas;
      if (written.has(c) && !c.isConnected && c.width >= 16 && c.height >= 16) note('canvas', noisy || blank);
      if (blank) r.data.fill(0);
      // Отрицательные размеры — область влево и вверх от точки.
      else if (noisy) stir(r.data, r.width, Math.trunc(Math.min(a[0], a[0] + a[2])), Math.trunc(Math.min(a[1], a[1] + a[3])));
      return r;
    });
  }
  const natContext = HC && HC.getContext;
  const natCreate = Document.prototype.createElement;
  const natDraw = C2D && C2D.drawImage;
  const natPut = C2D && C2D.putImageData;
  const natWidth = HC && descOf(HC, 'width');
  const natHeight = HC && descOf(HC, 'height');
  // Копия холста с подменой; `null` — отдать сам холст (пуст или чужой — родной метод
  // ответит как обычно).
  const altered = (c) => {
    try {
      const w = c.width;
      const h = c.height;
      if (!w || !h) return null;
      const copy = apply(natCreate, doc, ['canvas']);
      apply(natWidth.set, copy, [w]);
      apply(natHeight.set, copy, [h]);
      const x = apply(natContext, copy, ['2d', { willReadFrequently: true }]);
      apply(natDraw, x, [c, 0, 0]);
      // Чужая картинка на холсте: здесь ошибка, и сайт получит её же от самого холста.
      const d = apply(readData.get(C2D), x, [0, 0, w, h]);
      if (blank) d.data.fill(0); else stir(d.data, w, 0, 0);
      apply(natPut, x, [d, 0, 0]);
      return copy;
    } catch { return null; }
  };
  const print = (self) => {
    if (written.has(self) && !self.isConnected && self.width >= 16 && self.height >= 16) note('canvas', noisy || blank);
  };
  if (HC && C2D) {
    for (const n of ['toDataURL', 'toBlob']) {
      method(HC, n, (native) => (self, a) => {
        if (!(self instanceof HTMLCanvasElement)) return apply(native, self, a);
        print(self);
        return apply(native, ((noisy || blank) && altered(self)) || self, a);
      });
    }
  }
  if (OC && O2D) {
    method(OC, 'convertToBlob', (native) => (self, a) => {
      if (!(self instanceof OffscreenCanvas)) return apply(native, self, a);
      print(self);
      const c = (noisy || blank) && altered(self);
      if (!c) return apply(native, self, a);
      const o = new OffscreenCanvas(self.width, self.height);
      apply(O2D.drawImage, o.getContext('2d'), [c, 0, 0]);
      return apply(native, o, a);
    });
  }

  // ---------- видеокарта (WebGL, WebGPU) ----------
  const fixed = C.device !== 'default';
  const GPUS = C.gpus;
  const mine = C.device === 'custom' ? C.machine : { gpu: 0, cores: 8, memory: 8, screen: '1920x1080' };
  const gpu = C.device === 'random' ? pick(GPUS, 'gpu') : GPUS[mine.gpu];
  const armGL = (G) => {
    if (!G) return;
    method(G, 'getParameter', (native) => (self, a) => {
      const r = apply(native, self, a);
      if (a[0] !== 37445 && a[0] !== 37446) return r;
      // WebKit и сам всем говорит «Apple GPU».
      const own = /^Apple (GPU|Inc\.)$/.test(r);
      note('gpu', fixed || own);
      return fixed && !own && typeof r === 'string' ? gpu[a[0] - 37445] : r;
    });
    if (noisy || blank) {
      method(G, 'readPixels', (native) => (self, a) => {
        const r = apply(native, self, a);
        const out = a[6];
        // Только обычные RGBA-байты; строки readPixels идут снизу вверх, это не важно.
        if (a[4] === 6408 && a[5] === 5121 && out instanceof Uint8Array && a[2] > 0) {
          if (blank) out.fill(0); else stir(out, a[2], a[0], a[1]);
        }
        return r;
      });
    }
  };
  if (fixed || noisy || blank) {
    armGL(proto('WebGLRenderingContext'));
    armGL(proto('WebGL2RenderingContext'));
  } else {
    // Только замечаем, ничего не подменяя: ждём первого контекста. Одно обращение к
    // `WebGL…RenderingContext` создаёт сотни его констант, и это больше половины времени
    // всего скрипта — в каждом фрейме, хотя WebGL почти нигде нет.
    const { getPrototypeOf } = Reflect;
    const native = /\[native code\]\s*\}\s*$/;
    for (const X of [HC, OC]) {
      if (!X) continue;
      method(X, 'getContext', (get) => (self, a) => {
        const r = apply(get, self, a);
        if (r && /webgl/i.test(a[0])) {
          const G = getPrototypeOf(r);
          const d = descOf(G, 'getParameter');
          // Прототип уже наш или заменён самим сайтом — второй раз не трогаем.
          if (d && typeof d.value === 'function' && native.test(apply(natText, d.value, []))) armGL(G);
        }
        return r;
      });
    }
  }

  method(proto('GPU'), 'requestAdapter', (native) => (self, a) => { note('gpu', fixed); return apply(native, self, a); });
  if (fixed) {
    const I = proto('GPUAdapterInfo');
    getter(I, 'vendor', (v) => v && (/NVIDIA|AMD/.exec(gpu[0]) || ['intel'])[0].toLowerCase());
    for (const n of ['architecture', 'device', 'description']) getter(I, n, () => '');
  }

  // ---------- звук (OfflineAudioContext) ----------
  const hum = C.audio === 'noise';
  const mute = C.audio === 'blank';
  const AB = proto('AudioBuffer');
  const natChannel = AB && AB.getChannelData;
  const mixed = new WeakSet();
  const soften = (buffer) => {
    if (!buffer || mixed.has(buffer) || !(hum || mute)) return buffer;
    mixed.add(buffer);
    for (let c = 0; c < buffer.numberOfChannels; c++) {
      const d = apply(natChannel, buffer, [c]);
      if (mute) d.fill(0);
      else for (let i = seed % STEP; i < d.length; i += STEP) d[i] *= 1 + ((seed >>> 8) % 1000 + 1) * 1e-8;
    }
    return buffer;
  };
  for (const n of ['OfflineAudioContext', 'webkitOfflineAudioContext']) {
    method(proto(n), 'startRendering', (native) => (self, a) => {
      note('audio', hum || mute);
      const r = apply(native, self, a);
      return r && typeof r.then === 'function' ? r.then(soften) : r;
    });
  }
  getter(proto('OfflineAudioCompletionEvent'), 'renderedBuffer', soften);

  // ---------- процессор, память, батарея, экран ----------
  const cores = C.device === 'random' ? pick([4, 6, 8, 12, 16], 'cpu') : mine.cores;
  getter(NAV, 'hardwareConcurrency', (v) => { note('device', fixed); return fixed ? cores : v; });
  getter(NAV, 'deviceMemory', (v) => { note('device', fixed); return fixed ? (C.device === 'random' ? pick([4, 8], 'mem') : mine.memory) : v; });
  method(NAV, 'getBattery', (native) => (self, a) => { note('battery', fixed); return apply(native, self, a); });
  if (fixed) {
    const B = proto('BatteryManager');
    getter(B, 'charging', () => true);
    getter(B, 'chargingTime', () => 0);
    getter(B, 'dischargingTime', () => Infinity);
    getter(B, 'level', () => 1);
  }
  const S = proto('Screen');
  // Экран не может быть меньше окна: большому окну — настоящий.
  const size = C.device === 'random' ? pick([[1920, 1080], [2560, 1440], [1536, 864]], 'scr') : mine.screen.split('x').map(Number);
  const fits = () => win.outerWidth <= size[0] && win.outerHeight <= size[1];
  const sides = new Set();
  const screenOf = (n, value) => getter(S, n, (v) => {
    if (sides.size < 4) { sides.add(n); if (sides.size === 4) note('screen', fixed && fits()); }
    return fixed && fits() ? value : v;
  });
  screenOf('width', size[0]);
  screenOf('height', size[1]);
  screenOf('availWidth', size[0]);
  screenOf('availHeight', size[1] - 48);
  screenOf('colorDepth', 24);
  screenOf('pixelDepth', 24);

  // ---------- голоса, камеры, точная версия браузера ----------
  method(proto('SpeechSynthesis'), 'getVoices', (native) => (self, a) => { note('voices', C.voices); const r = apply(native, self, a); return C.voices ? [] : r; });
  method(proto('MediaDevices'), 'enumerateDevices', (native) => (self, a) => { note('media', false); return apply(native, self, a); });
  method(proto('NavigatorUAData'), 'getHighEntropyValues', (native) => (self, a) => { note('browser', false); return apply(native, self, a); });

  // ---------- WebRTC ----------
  if (C.rtc) {
    for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCIceTransport']) { try { delete win[k]; } catch { /* нет — и не надо */ } }
  } else {
    const R = win.RTCPeerConnection;
    if (typeof R === 'function') {
      const F = new NProxy(R, { construct: (t, a, target) => { note('rtc', false); return construct(t, a, target === F ? t : target); } });
      define(R.prototype, 'constructor', { ...descOf(R.prototype, 'constructor'), value: F });
      disguise(F, R);
      for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection']) if (win[k] === R) define(win, k, { ...descOf(win, k), value: F });
    }
  }
})(__CONFIG__);
