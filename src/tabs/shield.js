// Защита от слежки в странице (все фреймы, до скриптов сайта; см. src/tabs/shield.rs).
// Замечает, что сайт выспрашивает о компьютере и кто слушает мышь с клавиатурой, и
// по настройкам отвечает подменёнными значениями. `C` — настройки, их страница не видит.
// `B` — сама эта функция: её же текст с готовыми ответами (`C.worker`) идёт в воркеры
// страницы, собранные из `blob:`.
((B, C) => B(B, C))((B, C) => {
  'use strict';
  const http = /^https?:$/;
  const here = location;
  // Сайт вкладки: у фрейма другого сайта он виден только в ancestorOrigins.
  let top = here.hostname;
  const under = (host, list) => list.some((d) => host === d || host.endsWith('.' + d));
  if (!C.worker) {
    let web = http.test(here.protocol);
    const up = here.ancestorOrigins;
    if (up && up.length) {
      try { const u = new URL(up[up.length - 1]); top = u.hostname; web = web || http.test(u.protocol); } catch { return; }
    }
    if (!web || !top) return;
    if (under(top.replace(/^www\./, ''), C.sites)) return;
    // Проверки «вы не робот» и вход Google сами сверяют браузер: подмена их ломает.
    if (under(here.hostname, C.skip) || (/(^|\.)google\.[a-z.]+$|recaptcha\.net$/.test(here.hostname) && here.pathname.startsWith('/recaptcha/'))
      || /^accounts\.google\./.test(top)) return;
  }

  // ---------- свои ссылки до скриптов сайта ----------
  const { apply, construct, getOwnPropertyDescriptor: descOf, defineProperty: define } = Reflect;
  const NDate = Date;
  const NProxy = Proxy;
  const win = globalThis;
  // В воркере документа нет.
  const doc = win.document;
  const later = setTimeout.bind(win);
  const NError = Error;
  const listen = EventTarget.prototype.addEventListener;
  const NEvent = win.CustomEvent;
  const fire = EventTarget.prototype.dispatchEvent;
  const say = JSON.stringify;
  // Windows: `chrome.webview` есть только у программ на WebView2, у браузера Edge его нет.
  // Берём нужное и убираем: остальные скрипты Bastion своё взяли раньше. В пустом фрейме
  // (about:blank, сайты создают их сотнями) одно обращение к нему стоит миллисекунды:
  // такой фрейм говорит через окно, где он создан, по секретному имени события.
  const chr = win.chrome;
  const paged = http.test(here.protocol);
  const wv = paged && chr && chr.webview;
  const wvPost = wv && typeof wv.postMessage === 'function' ? wv.postMessage.bind(wv) : null;
  if (C.edge && chr) try { delete chr.webview; } catch { /* движок не отдал */ }
  // Рекламные API (темы по истории, учёт показов, торги за показ), которых в Edge нет, а в
  // WebView2 остались: и лишняя примета, и помощь рекламным сетям.
  if (C.edge && doc) {
    for (const [name, ...keys] of [
      ['Document', 'browsingTopics'], ['HTMLIFrameElement', 'browsingTopics', 'adAuctionHeaders'], ['HTMLImageElement', 'browsingTopics', 'attributionSrc'],
      ['HTMLScriptElement', 'attributionSrc'], ['HTMLAnchorElement', 'attributionSrc'], ['HTMLAreaElement', 'attributionSrc'], ['XMLHttpRequest', 'setAttributionReporting'],
    ]) for (const key of keys) try { delete win[name].prototype[key]; } catch { /* нет такого */ }
    try { delete win.ProtectedAudience; } catch { /* нет такого */ }
  }
  if (wvPost) apply(listen, win, [C.relay, (e) => { if (e.detail && e.detail.axsh) wvPost(e.detail); }, true]);
  // Linux и Mac: сообщение забирает скрипт изолированного мира по секретному имени события.
  const post = (msg) => {
    try {
      if (wvPost) wvPost(msg);
      else if (C.channel) apply(fire, doc, [new NEvent(C.channel, { detail: say(msg) })]);
      else if (!paged) apply(fire, win.parent, [new NEvent(C.relay, { detail: msg })]);
    } catch { /* документ уходит */ }
  };

  // ---------- подменённое выглядит родным ----------
  // Каждая замена — Proxy над родной функцией: имя, длина, ключи и ошибки у неё родные, а
  // toString из любого другого окна (хоть из пустого фрейма) не покажет наш текст.
  const NTypeError = TypeError;
  const { getPrototypeOf: protoOf, setPrototypeOf: setProto } = Reflect;
  // Замена → текст родной функции. То же по имени: замену из соседнего фрейма (там стоит
  // такой же скрипт) по ссылке не узнать, а движок покажет её без имени.
  const shown = new WeakMap();
  const labels = new Map();
  const NAMELESS = /^function \(\) \{ \[native code\] \}$/;
  const natText = Function.prototype.toString;
  const seen = WeakMap.prototype.get;
  const has = WeakMap.prototype.has;
  const split = String.prototype.split;
  // Наши строки из стека ошибки — вон: они всегда вверху и без адреса. Первую оставляем,
  // если это сама родная функция («at Object.getTime (<anonymous>)»).
  // Среди прототипов есть наша замена, то есть для движка это потомок функции.
  const heir = (self) => { for (let i = 0, p = self; p && i < 100; i++, p = protoOf(p)) if (apply(has, shown, [p])) return true; return false; };
  // `self` — чей метод звали: движок пишет в стеке имя его вида, а сквозь Proxy в цепочке
  // прототипов не смотрит. «at Object.toString» у `Object.create(toString)` вместо
  // «at Function.toString» — первое, что ищут проверки «вы не робот» (otto.de, Qrator).
  const tidy = (e, self) => {
    try {
      const old = e.stack;
      if (typeof old !== 'string') return e;
      const lines = apply(split, old, ['\n']);
      // У Chromium сначала имя и текст ошибки, у WebKit сразу вызовы.
      let from = 0;
      while (from < lines.length && !/^\s*at |@/.test(lines[from])) from++;
      let to = from;
      while (to < lines.length && !/:\/\//.test(lines[to])) to++;
      if (to < lines.length && to > from) {
        const own = /\(<anonymous>\)$|@\[native code\]$/.test(lines[from]) && !/\bapply\b/.test(lines[from]);
        if (own && typeof self === 'object' && /^\s*at Object\./.test(lines[from]) && heir(self)) lines[from] = lines[from].replace('Object.', 'Function.');
        lines.splice(own ? from + 1 : from, to - from - (own ? 1 : 0));
        e.stack = lines.join('\n');
      }
    } catch { /* чужая ошибка */ }
    return e;
  };
  // Прототип по кругу: родная функция отвечает ошибкой, а Proxy без этого — бесконечным поиском.
  const loops = (p, fn) => { for (let i = 0; p && i < 100; i++) { if (p === fn) return true; p = protoOf(p); } return false; };
  const guise = (native, traps, as) => {
    const fn = new NProxy(native, {
      ...traps,
      setPrototypeOf: (t, p) => {
        if (!loops(p, fn)) return setProto(t, p);
        // Reflect.setPrototypeOf на круг отвечает `false`, остальные — ошибкой от своего имени.
        const e = new NTypeError('Cyclic __proto__ value');
        const lines = apply(split, e.stack || '', ['\n']);
        const by = lines.findIndex((line) => /^\s*at .*\(<anonymous>\)$/.test(line));
        if (by > 0 && /\bReflect\./.test(lines[by])) return false;
        if (by > 0) { lines.splice(1, by - 1); e.stack = lines.join('\n'); throw e; }
        throw tidy(e);
      },
    });
    const text = typeof as === 'string' ? as : apply(natText, native, []);
    shown.set(fn, text);
    labels.set(native.name, text);
    return fn;
  };
  // Вызов родного метода через нас: body(self, args).
  const calls = (body) => ({ apply: (t, self, a) => { try { return body(self, a); } catch (e) { throw tidy(e, self); } } });
  // Конструктор: наследники (`target`) собираются от родного класса, а не от нашей замены.
  const builder = (Native, build, call) => {
    const F = guise(Native, {
      ...(call ? calls(call) : {}),
      construct: (t, a, target) => { try { return build(t, a, target === F ? t : target); } catch (e) { throw tidy(e); } },
    });
    define(Native.prototype, 'constructor', { ...descOf(Native.prototype, 'constructor'), value: F });
    return F;
  };
  const FP = Function.prototype;
  define(FP, 'toString', {
    ...descOf(FP, 'toString'),
    value: guise(natText, calls((self) => {
      if (typeof self === 'function' && apply(has, shown, [self])) return apply(seen, shown, [self]);
      const text = apply(natText, self, []);
      // Своя замена из соседнего окна — потомок его же Function. Proxy, который сделал сам
      // сайт, движок и без нас показал бы без имени.
      return NAMELESS.test(text) && protoOf(self) !== FP && labels.get(self.name) || text;
    })),
  });
  // Метод: make(родной) → функция (self, args).
  const method = (obj, name, make) => {
    const d = obj && descOf(obj, name);
    if (!d || typeof d.value !== 'function') return;
    define(obj, name, { ...d, value: guise(d.value, calls(make(d.value))) });
  };
  // Свойство: read(настоящее значение, self) → что увидит сайт. Родной геттер зовём
  // всегда: чужому `this` он, как и положено, ответит ошибкой.
  const getter = (obj, name, read) => {
    const d = obj && descOf(obj, name);
    if (!d || typeof d.get !== 'function') return;
    const native = d.get;
    define(obj, name, { ...d, get: guise(native, calls((self) => read(apply(native, self, []), self))) });
  };
  const proto = (name) => win[name] && win[name].prototype;
  // Остальные замены Bastion (громкость вкладки, кнопки медиа, свой браузер в настройках)
  // стоят раньше этого скрипта и видны по тексту: даём им родной. `name` — как у движка:
  // `play`, `get volume`.
  const nameText = apply(natText, natText, []);
  const cloak = (obj, key) => {
    const d = obj && descOf(obj, key);
    if (!d || !d.configurable) return;
    let changed = false;
    for (const part of ['value', 'get', 'set']) {
      const native = d[part];
      if (typeof native !== 'function') continue;
      const text = nameText.replace('toString', part === 'value' ? key : `${part} ${key}`);
      if (apply(natText, native, []) === text) continue;
      if (native.name === part) define(native, 'name', { value: `${part} ${key}`, configurable: true });
      d[part] = guise(native, calls((self, a) => apply(native, self, a)), text);
      changed = true;
    }
    if (changed) define(obj, key, d);
  };
  if (doc) {
    const media = proto('HTMLMediaElement');
    cloak(media, 'volume');
    cloak(media, 'play');
    for (const n of ['connect', 'disconnect']) cloak(proto('AudioNode'), n);
    cloak(proto('AudioContext'), 'createMediaElementSource');
    cloak(proto('MediaSession'), 'setActionHandler');
    cloak(Document.prototype, 'referrer');
    for (const n of ['platform', 'vendor']) cloak(proto('Navigator'), n);
    const Source = win.MediaElementAudioSourceNode;
    if (Source && NAMELESS.test(apply(natText, Source, []))) {
      const F = builder(Source, (t, a, to) => construct(t, a, to));
      const text = nameText.replace('toString', 'MediaElementAudioSourceNode');
      shown.set(F, text);
      labels.set('MediaElementAudioSourceNode', text);
      define(win, 'MediaElementAudioSourceNode', { ...descOf(win, 'MediaElementAudioSourceNode'), value: F });
    }
  }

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
  // «Что сайт видит обо мне» (face.js) спрашивает то же, что и сайты: это не слежка.
  let hushed = false;
  if (doc) apply(listen, win, [C.relay, (e) => { const d = e.detail; if (d && d.n === 'hush') hushed = !!d.a[0]; }, true]);
  const note = (kind, hid) => {
    if (!doc || hushed) return;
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
  const seed = C.worker ? C.seed : hash(own);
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
  // На документ, а не на окно: `load` элементов до окна не доходит.
  if (doc) for (const type of ['load', 'error']) apply(listen, doc, [type, watchScript, true]);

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
  method(doc && EventTarget.prototype, 'addEventListener', (native) => (self, a) => {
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
    const P = builder(Native, (t, a, to) => construct(t, prep(a), to), (self, a) => apply(Native, self, prep(a)));
    define(Intl, name, { ...descOf(Intl, name), value: P });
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
    // Не дата: ошибкой отвечает сам родной метод, которого позвали.
    const time = (d, native) => { try { return apply(N.getTime, d, []); } catch (e) { if (native) apply(native, d, []); throw e; } };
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
      method(P, `get${f}`, (native) => (self) => apply(N[`getUTC${f}`], local(time(self, native)), []));
    }
    method(P, 'getYear', (native) => (self) => apply(N.getUTCFullYear, local(time(self, native)), []) - 1900);
    method(P, 'getTimezoneOffset', (native) => (self) => {
      const t = time(self, native);
      note('timezone', true);
      return t === t ? -shiftAt(t) / 60000 || 0 : t;
    });
    for (const f of ['FullYear', 'Month', 'Date', 'Hours', 'Minutes', 'Seconds', 'Milliseconds']) {
      method(P, `set${f}`, (native) => (self, a) => {
        const t = time(self, native);
        // Год чинит и негодную дату, остальное — нет (как в стандарте).
        const x = t !== t && f === 'FullYear' ? new NDate(0) : local(t);
        apply(N[`setUTC${f}`], x, a);
        return set(self, fromLocal(time(x)));
      });
    }
    method(P, 'setYear', (native) => (self, a) => {
      time(self, native);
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
      method(P, n, (native) => (self) => { const t = time(self, native); return t === t ? texts[n](t) : 'Invalid Date'; });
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
    const FakeDate = builder(NDate, (t, a, to) => {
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
    }, () => texts.toString(NDate.now()));
    define(win, 'Date', { ...descOf(win, 'Date'), value: FakeDate });

    const now = win.Temporal && win.Temporal.Now;
    if (now) {
      method(now, 'timeZoneId', () => () => { note('timezone', true); return zone; });
      for (const n of ['zonedDateTimeISO', 'plainDateTimeISO', 'plainDateISO', 'plainTimeISO']) {
        method(now, n, (native) => (self, a) => apply(native, self, [a[0] === undefined ? zone : a[0]]));
      }
    }
  }

  // ---------- языки ----------
  const NAV = proto('Navigator') || proto('WorkerNavigator');
  const langs = lang && Object.freeze(lang.includes('-') ? [lang, lang.split('-')[0]] : [lang]);
  getter(NAV, 'languages', (v) => { note('lang', !!lang); return langs || v; });
  if (lang) getter(NAV, 'language', () => lang);

  // ---------- картинка (canvas) ----------
  const noisy = C.canvas === 'noise';
  const blank = C.canvas === 'blank';
  // Меняет на единицу один цвет у точек на краях букв и линий: глазу не видно, а отпечаток
  // другой. Ровную заливку не трогаем: по ней сайты проверяют, не примешано ли что. Место
  // точки зависит только от её координат и соседей, поэтому повторное чтение, чтение по
  // частям и toDataURL согласны между собой. `data` — область с полями в точку слева и справа.
  const STEP = 97;
  const EDGE = 7;
  const stir = (data, w, x0, y0) => {
    if (!(data instanceof Uint8ClampedArray) && !(data instanceof Uint8Array)) return;
    const h = Math.floor(data.length / 4 / w);
    const from = new Uint8ClampedArray(data);
    const same = (i, j) => from[i] === from[j] && from[i + 1] === from[j + 1] && from[i + 2] === from[j + 2] && from[i + 3] === from[j + 3];
    for (let y = 0; y < h; y++) {
      const r = Math.imul(seed ^ (y0 + y), 2654435761) >>> 0;
      for (let x = (((r % EDGE) - x0) % EDGE + EDGE) % EDGE; x < w - 1; x += EDGE) {
        const i = (y * w + x) * 4;
        if (x > 0 && data[i + 3] === 255 && (!same(i, i - 4) || !same(i, i + 4))) data[i + ((r >>> 8) % 3)] ^= 1;
      }
    }
  };
  const C2D = proto('CanvasRenderingContext2D');
  const O2D = proto('OffscreenCanvasRenderingContext2D');
  const HC = proto('HTMLCanvasElement');
  const OC = proto('OffscreenCanvas');
  const written = new WeakSet();
  // Холсты, где есть чему отличаться от компьютера к компьютеру: буквы, кривые, WebGL и
  // копии таких холстов. На остальных (фото, правка картинок) подмены нет: там она только
  // портила бы точные цвета.
  const drawn = new WeakSet();
  // Столько разных семейств страница для себя не меряет: это перебор установленных.
  const FONTS = 20;
  const fonts = new Set();
  let lastFont = '';
  const tried = (family) => {
    if (fonts.size >= FONTS) return;
    fonts.add(family);
    if (fonts.size === FONTS) note('fonts', C.fonts);
  };
  // Установлен ли редкий шрифт, узнают по ширине текста: `Редкий, monospace` против просто
  // `monospace`. Такой текст меряем без редкого имени: обычные шрифты Windows, общие имена
  // и веб-шрифты самой страницы остаются.
  const COMMON = new Set(C.common);
  const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|math|emoji|fangsong|system-ui|ui-[a-z-]+|-apple-system|blinkmacsystemfont|inherit|initial|unset|revert|revert-layer)$/;
  const NAME = /"[^"]*"|'[^']*'|[^,]+/g;
  const faces = doc && doc.fonts;
  const web = new Set();
  let webSize = -1;
  const bare = (name) => name.trim().replace(/^(["'])(.*)\1$/, '$2').trim().toLowerCase();
  const rare = (name) => {
    if (GENERIC.test(name) || COMMON.has(name)) return false;
    if (faces && faces.size !== webSize) {
      webSize = faces.size;
      web.clear();
      faces.forEach((f) => web.add(bare(f.family)));
    }
    return !web.has(name);
  };
  // Список шрифтов без редких; `null` — редких нет.
  const usual = (list) => {
    const names = list.match(NAME) || [];
    const kept = names.filter((n) => !rare(bare(n)));
    return kept.length === names.length ? null : kept.join(',') || 'serif';
  };
  const SIZED = /^(.*?\d[\d.]*(?:px|pt|em|rem|%)\S*\s+)(.*)$/;
  // Страница, которая следит за своими стилями, увидит и нашу замену: чтобы она не мерила
  // без конца, замен на документ — не больше этого (перебор шрифтов меньше).
  let swaps = C.fonts ? 6000 : 0;
  const swapped = (self, read) => {
    const style = self && self.style;
    const f = style && style.fontFamily;
    const plain = f && swaps > 0 ? usual(f) : null;
    if (plain === null) return read();
    swaps--;
    const priority = style.getPropertyPriority('font-family');
    style.setProperty('font-family', plain, priority);
    try { return read(); } finally { style.setProperty('font-family', f, priority); }
  };
  // То же по размерам элементов. Размеры читают часто, поэтому, если шрифты не прячем,
  // смотрим первые чтения, а потом возвращаем родное свойство.
  for (const n of doc ? ['offsetWidth', 'offsetHeight'] : []) {
    const E = HTMLElement.prototype;
    const native = descOf(E, n);
    let left = 20000;
    let mine;
    getter(E, n, (v, self) => {
      if (left-- > 0 && fonts.size < FONTS) { const f = self.style.fontFamily; if (f) tried(f); }
      else if (!C.fonts && descOf(E, n).get === mine) define(E, n, native);
      return C.fonts ? swapped(self, () => apply(native.get, self, [])) : v;
    });
    mine = descOf(E, n).get;
  }
  if (C.fonts) {
    for (const n of ['getBoundingClientRect', 'getClientRects']) {
      method(proto('Element'), n, (native) => (self, a) => swapped(self, () => apply(native, self, a)));
    }
    for (const n of ['clientWidth', 'clientHeight', 'scrollWidth', 'scrollHeight']) {
      const E = proto('Element');
      const native = E && descOf(E, n);
      if (native) getter(E, n, (v, self) => swapped(self, () => apply(native.get, self, [])));
    }
    // «Есть ли такой шрифт» — прямым вопросом.
    const without = (font) => {
      const m = SIZED.exec(font);
      return m ? m[1] + (m[2].match(NAME) || []).map((n) => (rare(bare(n)) ? '"-"' : n)).join(',') : font;
    };
    method(proto('FontFaceSet'), 'check', (native) => (self, a) => apply(native, self, a.length ? [without(String(a[0])), ...a.slice(1)] : a));
    const Face = win.FontFace;
    if (typeof Face === 'function') {
      const local = (src) => src.replace(/local\(\s*("[^"]*"|'[^']*'|[^)]*)\s*\)/gi, (all, name) => (COMMON.has(bare(name)) ? all : 'local("-")'));
      const F = builder(Face, (t, a, to) => construct(t, typeof a[1] === 'string' ? [a[0], local(a[1]), ...a.slice(2)] : a, to));
      define(win, 'FontFace', { ...descOf(win, 'FontFace'), value: F });
    }
  }
  const readData = new Map();
  const natDraw = new Map();
  const natPut = new Map();
  for (const X of [C2D, O2D]) {
    if (!X) continue;
    // Текст на холсте, который никто не показывает, — так и снимают отпечаток.
    for (const n of ['fillText', 'strokeText']) {
      method(X, n, (native) => (self, a) => { const r = apply(native, self, a); written.add(self.canvas); drawn.add(self.canvas); return r; });
    }
    natDraw.set(X, X.drawImage);
    natPut.set(X, X.putImageData);
    if (noisy || blank) {
      for (const n of ['arc', 'arcTo', 'ellipse', 'bezierCurveTo', 'quadraticCurveTo']) method(X, n, (native) => (self, a) => { const r = apply(native, self, a); drawn.add(self.canvas); return r; });
      method(X, 'drawImage', (native) => (self, a) => { const r = apply(native, self, a); if (drawn.has(a[0])) drawn.add(self.canvas); return r; });
    }
    method(X, 'measureText', (native) => (self, a) => {
      const font = C.fonts && self && self.font;
      const m = font && SIZED.exec(font);
      const plain = m ? usual(m[2]) : null;
      if (plain !== null) self.font = m[1] + plain;
      let r;
      try { r = apply(native, self, a); } finally { if (plain !== null) self.font = font; }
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
      if (!drawn.has(c)) return r;
      if (blank) r.data.fill(0);
      else if (noisy) {
        // Отрицательные размеры — область влево и вверх от точки. Читаем с полями: от
        // соседних точек зависит, менять ли крайние.
        const [w, h] = [r.width, r.height];
        const x = Math.trunc(Math.min(a[0], a[0] + a[2])) - 1;
        const y = Math.trunc(Math.min(a[1], a[1] + a[3]));
        const wide = apply(native, self, [x, y, w + 2, h, ...a.slice(4)]).data;
        if (wide.length !== (w + 2) * h * 4) return r;
        stir(wide, w + 2, x, y);
        for (let i = 0; i < h; i++) r.data.set(wide.subarray((i * (w + 2) + 1) * 4, (i * (w + 2) + 1 + w) * 4), i * w * 4);
      }
      return r;
    });
  }
  const natContext = HC && HC.getContext;
  const natCreate = doc && doc.createElement;
  const natWidth = HC && descOf(HC, 'width');
  const natHeight = HC && descOf(HC, 'height');
  const NOff = win.OffscreenCanvas;
  const offContext = OC && OC.getContext;
  // Копия холста с подменой; `null` — отдать сам холст (пуст или чужой — родной метод
  // ответит как обычно).
  const altered = (c) => {
    try {
      const w = c.width;
      const h = c.height;
      if (!w || !h || !drawn.has(c)) return null;
      const off = !!NOff && c instanceof NOff;
      const X = off ? O2D : C2D;
      const copy = off ? new NOff(w, h) : apply(natCreate, doc, ['canvas']);
      if (!off) {
        apply(natWidth.set, copy, [w]);
        apply(natHeight.set, copy, [h]);
      }
      const x = apply(off ? offContext : natContext, copy, ['2d', { willReadFrequently: true }]);
      apply(natDraw.get(X), x, [c, 0, 0]);
      // Чужая картинка на холсте: здесь ошибка, и сайт получит её же от самого холста.
      const d = apply(readData.get(X), x, blank ? [0, 0, w, h] : [-1, 0, w + 2, h]);
      if (blank) d.data.fill(0); else stir(d.data, w + 2, -1, 0);
      apply(natPut.get(X), x, [d, blank ? 0 : -1, 0]);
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
      if (!(self instanceof NOff)) return apply(native, self, a);
      print(self);
      return apply(native, ((noisy || blank) && altered(self)) || self, a);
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
    if (noisy || blank) for (const X of [HC, OC]) method(X, 'getContext', (native) => (self, a) => { const r = apply(native, self, a); if (r && /webgl|webgpu/i.test(a[0])) drawn.add(self); return r; });
  } else {
    // Только замечаем, ничего не подменяя: ждём первого контекста. Одно обращение к
    // `WebGL…RenderingContext` создаёт сотни его констант, и это больше половины времени
    // всего скрипта — в каждом фрейме, хотя WebGL почти нигде нет.
    const native = /\[native code\]\s*\}\s*$/;
    const untouched = (fn) => { const text = apply(natText, fn, []); return native.test(text) && !NAMELESS.test(text); };
    for (const X of [HC, OC]) {
      if (!X) continue;
      method(X, 'getContext', (get) => (self, a) => {
        const r = apply(get, self, a);
        if (r && /webgl/i.test(a[0])) {
          const G = protoOf(r);
          const d = descOf(G, 'getParameter');
          // Прототип уже наш или заменён самим сайтом — второй раз не трогаем.
          if (d && typeof d.value === 'function' && untouched(d.value)) armGL(G);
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
  // У «случайного» память — как у большинства: её же называют заголовки запросов.
  const memory = C.device === 'random' ? 8 : mine.memory;
  getter(NAV, 'deviceMemory', (v) => { note('device', fixed); return fixed ? memory : v; });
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
  const side = (n) => { const d = descOf(win, n); return d && d.get ? () => apply(d.get, win, []) : () => d && d.value; };
  const [outerWide, outerHigh] = [side('outerWidth'), side('outerHeight')];
  const fits = () => outerWide() <= size[0] && outerHigh() <= size[1];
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

  // ---------- окно ----------
  // Где стоит окно и какого оно размера, у каждого своё. Сайт видит окно, развёрнутое на
  // весь экран: оно в углу, а внешний размер — весь экран без панели задач.
  if (C.window && doc) {
    const natScreen = descOf(win, 'screen');
    const wide = descOf(S, 'availWidth').get;
    const high = descOf(S, 'availHeight').get;
    const own = natScreen && natScreen.get ? apply(natScreen.get, win, []) : win.screen;
    const [innerWide, innerHigh] = [side('innerWidth'), side('innerHeight')];
    // Страница больше экрана (несколько мониторов): отвечаем её размером.
    const outer = { outerWidth: () => Math.max(apply(wide, own, []), innerWide()), outerHeight: () => Math.max(apply(high, own, []), innerHigh()) };
    for (const n of ['screenX', 'screenY', 'screenLeft', 'screenTop']) getter(win, n, () => 0);
    for (const n of Object.keys(outer)) getter(win, n, () => { note('window', true); return outer[n](); });
    for (const n of ['availLeft', 'availTop']) getter(S, n, () => 0);
    getter(S, 'isExtended', () => false);
    // Место окна видно и по мыши: экранные координаты — как у страницы под шапкой окна.
    const M = proto('MouseEvent');
    const [cx, cy] = M ? ['clientX', 'clientY'].map((n) => descOf(M, n).get) : [];
    getter(M, 'screenX', (v, self) => (self.isTrusted ? apply(cx, self, []) : v));
    getter(M, 'screenY', (v, self) => (self.isTrusted ? apply(cy, self, []) + Math.max(0, outer.outerHeight() - innerHigh()) : v));
  } else if (doc) {
    for (const n of ['outerWidth', 'outerHeight']) getter(win, n, (v) => { note('window', false); return v; });
  }

  // ---------- вопросы стилей (matchMedia) ----------
  // Ими узнают то же самое в обход `screen`: подменённый экран и редкие мониторы.
  // Настройки удобства (без анимаций, контраст, тема) не трогаем: они нужны самому человеку.
  const screened = fixed || C.window;
  if (doc && (screened || C.traits)) {
    const px = (t) => { const m = /^\s*([\d.]+)(px|em|rem)?\s*$/.exec(t); return m && (m[2] || m[1] === '0') ? m[1] * (m[2] === 'px' || !m[2] ? 1 : 16) : NaN; };
    const ratio = (t) => { const m = /^\s*([\d.]+)\s*(?:\/\s*([\d.]+))?\s*$/.exec(t); return m ? m[1] / (m[2] || 1) : NaN; };
    const sizeOf = (n) => apply(descOf(S, n).get, win.screen, []);
    const DEVICE = {
      'device-width': [px, () => sizeOf('width')],
      'device-height': [px, () => sizeOf('height')],
      'device-aspect-ratio': [ratio, () => sizeOf('width') / sizeOf('height')],
    };
    const PLAIN = { 'color-gamut': 'srgb', 'dynamic-range': 'standard', 'video-dynamic-range': 'standard', 'inverted-colors': 'none' };
    const near = (a, b) => Math.abs(a - b) < 1e-3;
    const OPS = { '<': (a, b) => a < b && !near(a, b), '<=': (a, b) => a < b || near(a, b), '>': (a, b) => a > b && !near(a, b), '>=': (a, b) => a > b || near(a, b), '=': near };
    // Ответ на одно условие в скобках; `null` — не наше.
    const answer = (text) => {
      let m = /^\s*(?:(min|max)-)?([a-z-]+)\s*(?::\s*(.+?))?\s*$/i.exec(text);
      if (m) {
        const name = m[2].toLowerCase();
        if (C.traits && !m[1] && PLAIN[name]) return m[3] === undefined ? name === 'color-gamut' : m[3].toLowerCase() === PLAIN[name];
        const [read, real] = (screened && DEVICE[name]) || [];
        if (!read) return null;
        if (m[3] === undefined) return true;
        const want = read(m[3]);
        return want !== want ? null : OPS[{ min: '>=', max: '<=' }[(m[1] || '').toLowerCase()] || '='](real(), want);
      }
      // «600px <= device-width < 1200px».
      m = /^\s*(?:([^<>=]+?)\s*(<=?|>=?|=)\s*)?(device-width|device-height|device-aspect-ratio)\s*(?:(<=?|>=?|=)\s*([^<>=]+?))?\s*$/i.exec(text);
      if (!m || !screened) return null;
      const [read, real] = DEVICE[m[3].toLowerCase()];
      const [low, high] = [m[1] && read(m[1]), m[5] && read(m[5])];
      if (low !== low || high !== high) return null;
      return (!m[2] || OPS[m[2]](low, real())) && (!m[4] || OPS[m[4]](real(), high));
    };
    const ASKED = /device-(width|height|aspect-ratio)|color-gamut|dynamic-range|inverted-colors/i;
    // Вопрос с нашими ответами: они становятся условием, которое верно всегда или никогда.
    const names = new Map();
    method(win, 'matchMedia', (native) => (self, a) => {
      if (!a.length || !ASKED.test(a[0])) return apply(native, self, a);
      const query = String(a[0]);
      const ours = query.replace(/\(([^()]*)\)/g, (all, text) => { const v = answer(text); return v === null ? all : v ? '(min-width:0px)' : '(max-width:-1px)'; });
      if (ours === query) return apply(native, self, a);
      const seen = apply(native, self, [query]).media;
      const list = apply(native, self, [ours]);
      if (names.size > 500) names.clear();
      names.set(list.media, seen);
      return list;
    });
    for (const n of ['MediaQueryList', 'MediaQueryListEvent']) getter(proto(n), 'media', (v) => names.get(v) || v);
  }

  // ---------- голоса, камеры, точная версия браузера ----------
  method(proto('SpeechSynthesis'), 'getVoices', (native) => (self, a) => { note('voices', C.voices); const r = apply(native, self, a); return C.voices ? [] : r; });
  method(proto('MediaDevices'), 'enumerateDevices', (native) => (self, a) => { note('media', false); return apply(native, self, a); });

  // ---------- мелкие приметы ----------
  // Каждая сама по себе говорит мало, а вместе они отличают компьютер от других.
  const hide = C.traits;
  // Ответ-обещание с заменой.
  const then = (r, change) => (hide && r && typeof r.then === 'function' ? r.then(change) : r);
  const major = (v) => `${String(v).split('.')[0]}.0.0.0`;
  // WebView2 называет себя сайтам: четвёртая строка в списке, которой у браузера Edge нет.
  // Убираем её и ставим остальные три в том порядке, в каком их даёт Edge этой версии
  // (Chromium переставляет их по номеру версии).
  const ORDER = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  const lists = new WeakMap();
  const edged = (list) => {
    if (!C.edge || !list || !list.some((b) => /WebView2/.test(b.brand))) return list;
    let out = lists.get(list);
    if (!out) {
      const find = (test) => list.find((b) => test(b.brand));
      const edge = find((n) => n === 'Microsoft Edge');
      const chromium = find((n) => n === 'Chromium');
      const grease = find((n) => !/^(Microsoft Edge( WebView2)?|Chromium)$/.test(n));
      if (!edge || !chromium || !grease) return list;
      out = [];
      ORDER[parseInt(chromium.version, 10) % 6].forEach((at, i) => { out[at] = [grease, chromium, edge][i]; });
      if (Object.isFrozen(list)) Object.freeze(out);
      lists.set(list, out);
    }
    return out;
  };
  const UA = proto('NavigatorUAData');
  getter(UA, 'brands', edged);
  method(UA, 'toJSON', (native) => (self, a) => { const o = apply(native, self, a); return o && o.brands ? { ...o, brands: edged(o.brands) } : o; });
  method(UA, 'getHighEntropyValues', (native) => (self, a) => {
    note('browser', hide);
    const r = apply(native, self, a);
    return (hide || C.edge) && r && typeof r.then === 'function' ? r.then((v) => {
      const o = { ...v };
      if (o.brands) o.brands = edged(o.brands);
      if (o.fullVersionList) o.fullVersionList = edged(o.fullVersionList);
      if (!hide) return o;
      if (o.uaFullVersion) o.uaFullVersion = major(o.uaFullVersion);
      if (o.fullVersionList) o.fullVersionList = o.fullVersionList.map((x) => ({ ...x, version: major(x.version) }));
      // Windows 10 или 11 — оставляем: от этого зависит, что сайт предложит скачать.
      if (o.platformVersion && o.platform === 'Windows') o.platformVersion = parseInt(o.platformVersion, 10) >= 13 ? '19.0.0' : '10.0.0';
      return o;
    }) : r;
  });
  const LINK = { effectiveType: '4g', rtt: 50, downlink: 10 };
  for (const n of Object.keys(LINK)) getter(proto('NetworkInformation'), n, (v) => { note('net', hide); return hide ? LINK[n] : v; });
  method(proto('Keyboard'), 'getLayoutMap', (native) => (self, a) => { note('keys', hide); return apply(native, self, a); });
  const K = hide && proto('KeyboardLayoutMap');
  if (K) {
    // Раскладка США — как у большинства. Порядок клавиш у каждого движка свой, он остаётся.
    const us = new Map([...'abcdefghijklmnopqrstuvwxyz'].map((c) => [`Key${c.toUpperCase()}`, c]).concat([...'0123456789'].map((c) => [`Digit${c}`, c]),
      [['Backquote', '`'], ['Minus', '-'], ['Equal', '='], ['BracketLeft', '['], ['BracketRight', ']'], ['Backslash', '\\'], ['IntlBackslash', '\\'], ['Semicolon', ';'], ['Quote', "'"], ['Comma', ','], ['Period', '.'], ['Slash', '/']]));
    const natEntries = K.entries;
    const plain = new WeakMap();
    const usual = (self) => {
      let m = plain.get(self);
      if (!m) { m = new Map([...apply(natEntries, self, [])].map(([k, v]) => [k, us.get(k) || v])); plain.set(self, m); }
      return m;
    };
    for (const n of ['get', 'has', 'entries', 'keys', 'values', 'forEach', Symbol.iterator]) method(K, n, (native) => (self, a) => { if (n !== 'forEach' || !(self instanceof win.KeyboardLayoutMap)) apply(native, self, a); return usual(self)[n](...(n === 'forEach' && typeof a[0] === 'function' ? [(v, k) => apply(a[0], a[1], [v, k, self])] : a)); });
  }
  // Сколько места отдаст диск: Chrome и сам отвечает так всем, у кого его много.
  const ROOM = 10 * 2 ** 30;
  method(proto('StorageManager'), 'estimate', (native) => (self, a) => {
    note('disk', hide);
    return then(apply(native, self, a), (v) => ({ ...v, quota: (v.usage || 0) + ROOM }));
  });
  for (const n of ['webkitTemporaryStorage', 'webkitPersistentStorage']) {
    let armed = false;
    getter(NAV, n, (v) => {
      if (armed || !v) return v;
      armed = true;
      const Q = Reflect.getPrototypeOf(v);
      if (!shown.has(Q.queryUsageAndQuota)) {
        method(Q, 'queryUsageAndQuota', (native) => (self, a) => {
          note('disk', hide);
          const answer = a[0];
          return apply(native, self, hide && typeof answer === 'function' ? [(used) => answer(used, used + ROOM), ...a.slice(1)] : a);
        });
      }
      return v;
    });
  }
  method(NAV, 'getInstalledRelatedApps', (native) => (self, a) => { note('apps', hide); return then(apply(native, self, a), () => []); });
  // Сколько страниц открыто в этой вкладке до неё; «есть куда вернуться» сайту по-прежнему видно.
  // Открытое самой страницей считаем как есть: по разнице сайты возвращаются на несколько
  // шагов сразу (`history.go(было - history.length)`), и без неё страница перезагружалась бы.
  const H = hide && proto('History');
  const length = H && descOf(H, 'length');
  if (length && length.get) {
    const had = apply(length.get, win.history, []);
    getter(H, 'length', (v) => Math.max(Math.min(v, 2), v - had + Math.min(had, 2)));
  }

  // ---------- откуда пришёл человек ----------
  // Чужому сайту — только адрес сайта, без страницы и того, что на ней искали.
  if (C.origin && doc) {
    getter(Document.prototype, 'referrer', (v) => {
      const m = /^(https?:\/\/([^\/?#:]+)[^\/?#]*)[\/?#]?./.exec(v);
      return m && base(m[2]) !== base(here.hostname) ? `${m[1]}/` : v;
    });
  }

  // ---------- окошки «Войти через…», которые выскакивают сами ----------
  // Браузер спрашивает чужой сайт, кто вошёл, и показывает это поверх страницы (FedCM).
  // Без щелчка по кнопке входа отвечаем, как когда человек никуда не вошёл.
  if (C.prompts && doc) {
    method(proto('CredentialsContainer'), 'get', (native) => (self, a) => {
      const ask = a[0] && a[0].identity;
      if (!ask || ask.mode === 'active' || ask.mode === 'button') return apply(native, self, a);
      return new Promise((_, no) => { later(() => no(new DOMException('Error retrieving a token.', 'NetworkError')), 300); });
    });
  }

  // ---------- вкладка без связи со страницей ----------
  // Windows: метки слежки в её адресе убирает Bastion, и знать о ней он должен заранее
  // (см. src/tabs/links.rs).
  if (wvPost && doc) {
    const NURL = URL;
    method(win, 'open', (native) => (self, a) => {
      if (/\bno(opener|referrer)\b/i.test(typeof a[2] === 'string' ? a[2] : '') && typeof a[0] === 'string') {
        try { wvPost({ axln: 1, u: new NURL(a[0], doc.baseURI).href }); } catch { /* не адрес: ответит сам движок */ }
      }
      return apply(native, self, a);
    });
  }

  // ---------- метки, по которым сайт узнаёт человека снова ----------
  // Скрипт может положить cookie на год. Метки счётчиков и рекламы живут до закрытия
  // Bastion. Прочие похожие на номер — тоже недолго, если так выбрано (Safari с 2019 года
  // даёт им семь дней). Выбор темы, языка и согласия не трогаем: номера в них нет.
  // `trail`: 0 — как просит сайт, меньше нуля — недолго живут только метки слежки, иначе
  // срок остальных в днях.
  if (C.trail && doc) {
    const LIMIT = C.trail > 0 ? C.trail * 86400 : Infinity;
    const TAG = /^(_ga($|_)|_gid$|_gat|_gcl_|__utm|_gac_|__ga|__gpi|__gads|__eoi|_fb[pc]$|_ym_|_ymab|tmr_|top100_|t3_sid|_hj|_clck$|_clsk$|_uet|muid$|_tt_|_ttp$|_pin_|_scid|_rdt_|_li_|li_sugr|li_fat|_pubcid|_sharedid|_cc_|_lr_|cto_|_vwo_|optimizely|ajs_|amp_|amplitude|mp_|ab\.storage|_vis_opt|_pk_|_dy|_dcid|_gu|_parsely|_cb$|_chartbeat|_sp_id|_sp_ses|s_(nr|vi|fid|ecid)|amcv_|mbox$|_mkto_|__hs|hubspotutk|_kla_|_br_|_conv_|_tq_id|_cq|panoramaid|33across|permutive|id5|_awl$|_pcid$|__tbc$|_vfa$|_vfb$|_vfz$|__browsi|_bti|bcookie|lidc)/i;
    const KEEP = /consent|optanon|cmp|gdpr|ccpa|euconsent|notice|banner|lang|locale|theme|currency|region|country/i;
    const NUMBER = /[0-9a-f]{12}|\d{9}|(?=[\w-]*\d)(?=[\w-]*[a-z])[\w-]{16}/i;
    const parse = Date.parse;
    const now = Date.now;
    // Сколько меткам жить: `null` — как просит сайт, 0 — до закрытия браузера.
    const lifeOf = (name, value, left) => (!(left > 0) ? null : TAG.test(name) ? 0 : left > LIMIT && !KEEP.test(name) && NUMBER.test(value) ? LIMIT : null);
    const shorter = (text) => {
      const parts = text.split(';');
      const eq = parts[0].indexOf('=');
      const [name, value] = [parts[0].slice(0, Math.max(eq, 0)).trim(), parts[0].slice(eq + 1)];
      let left = NaN;
      let age = false;
      for (const part of parts.slice(1)) {
        const m = /^\s*(max-age|expires)\s*=\s*(.*?)\s*$/i.exec(part);
        if (!m) continue;
        if (m[1].toLowerCase() === 'max-age') { left = +m[2]; age = true; } else if (!age) left = (parse(m[2]) - now()) / 1000;
      }
      const life = lifeOf(name, value, left);
      if (life === null) return text;
      const rest = parts.filter((part, i) => !i || !/^\s*(max-age|expires)\s*=/i.test(part));
      return rest.join(';') + (life ? `; max-age=${life}` : '');
    };
    const D = Document.prototype;
    const jar = descOf(D, 'cookie');
    if (jar && jar.set) define(D, 'cookie', { ...jar, set: guise(jar.set, calls((self, a) => apply(jar.set, self, a.length ? [shorter(String(a[0])), ...a.slice(1)] : a))) });
    method(proto('CookieStore'), 'set', (native) => (self, a) => {
      const o = a[0];
      if (!o || typeof o !== 'object' || o.expires == null) return apply(native, self, a);
      const life = lifeOf(String(o.name), String(o.value), (o.expires - now()) / 1000);
      return apply(native, self, life === null ? a : [{ ...o, expires: life ? now() + life * 1000 : null }]);
    });
  }

  // ---------- просьба не продавать данные (Global Privacy Control) ----------
  if (C.gpc) {
    const native = descOf(NAV, 'globalPrivacyControl');
    if (native) getter(NAV, 'globalPrivacyControl', () => true);
    else {
      const like = descOf(NAV, 'language');
      // Основа — безымянная родная функция (bind), имя ей даём сами.
      const base = apply(Function.prototype.bind, like.get, []);
      define(base, 'name', { value: 'get globalPrivacyControl', configurable: true });
      const get = guise(base, calls((self) => { apply(like.get, self, []); return true; }), apply(Function.prototype.toString, like.get, []).replace(/\blanguage\b/, 'globalPrivacyControl'));
      define(NAV, 'globalPrivacyControl', { get, set: undefined, enumerable: true, configurable: true });
    }
  }

  // ---------- воркеры ----------
  // Скрипты документа в воркеры не попадают, и там всё было бы настоящим. Воркеру из
  // `blob:` (так их заводят скрипты отпечатков) подкладываем вперёд эту же функцию с уже
  // готовыми ответами: ни зерна, ни списков настроек он не узнает. Остальные воркеры
  // грузятся по адресу, их не трогаем.
  const NWorker = win.Worker;
  if ((zone || lang || noisy || blank || fixed || C.edge) && typeof NWorker === 'function') {
    const blobs = new Map();
    const { createObjectURL, revokeObjectURL } = URL;
    const NURL = URL;
    const NBlob = Blob;
    // Адрес из `blob:` → наш адрес того же кода. Живёт, пока сайт не отозвал свой: воркер
    // по `location.href` заводит такие же (потоки WebAssembly), и не сразу, а когда надо.
    const ours = new Map();
    method(URL, 'createObjectURL', (native) => (self, a) => { const url = apply(native, self, a); if (a[0] instanceof NBlob) blobs.set(url, a[0]); return url; });
    method(URL, 'revokeObjectURL', (native) => (self, a) => {
      const r = apply(native, self, a);
      const url = String(a[0]);
      const own = ours.get(url);
      blobs.delete(url);
      ours.delete(url);
      if (own) later(() => apply(revokeObjectURL, NURL, [own]), 30000);
      return r;
    });
    let first;
    const F = builder(NWorker, (t, a, to) => {
      // Адрес от Trusted Types заменить нечем: такой воркер запускаем как есть.
      const blob = typeof a[0] === 'string' || a[0] instanceof NURL ? blobs.get(String(a[0])) : null;
      if (!blob) return construct(t, a, to);
      first = first || `((B, C) => B(B, C))(${apply(natText, B, [])}, ${say({
        worker: true, seed, tz: zone, zones: [], lang, canvas: C.canvas, audio: 'default', device: fixed ? 'custom' : 'default',
        machine: { gpu: 0, cores, memory, screen: size.join('x') }, gpus: [gpu], sites: [], skip: [], recorders: [], common: C.common,
        fonts: C.fonts, traits: hide, gpc: C.gpc, edge: C.edge,
      })});`;
      const from = String(a[0]);
      const url = ours.get(from) || apply(createObjectURL, NURL, [new NBlob([first, blob], { type: blob.type })]);
      ours.set(from, url);
      return construct(t, [url, ...a.slice(1)], to);
    });
    define(win, 'Worker', { ...descOf(win, 'Worker'), value: F });
  }

  // ---------- WebRTC ----------
  {
    // Выключен — остаётся на месте (браузер без него бросается в глаза), но адресов не ищет.
    const quiet = C.ip || C.rtc;
    const R = doc && win.RTCPeerConnection;
    if (typeof R === 'function') {
      // Прокси включён, а WebRTC шлёт UDP мимо него: так сайт узнаёт настоящий адрес. Оставляем
      // только серверы-посредники самого сайта и только по TCP — он идёт через прокси.
      const tcp = (url) => {
        const m = /^(turns?):([^?]+)/i.exec(String(url));
        return m ? `${m[1]}:${m[2]}?transport=tcp` : '';
      };
      const covert = (config) => {
        const c = { ...config, iceTransportPolicy: 'relay' };
        if (C.rtc) return { ...c, iceServers: [] };
        c.iceServers = [...(c.iceServers || [])].map((s) => {
          const { url, ...rest } = s;
          return { ...rest, urls: [].concat(s.urls || url || []).map(tcp).filter(Boolean) };
        }).filter((s) => s.urls.length);
        return c;
      };
      const F = builder(R, (t, a, to) => { note('rtc', quiet); return construct(t, quiet ? [covert(a[0]), ...a.slice(1)] : a, to); });
      if (quiet) method(R.prototype, 'setConfiguration', (native) => (self, a) => apply(native, self, [covert(a[0])]));
      for (const k of ['RTCPeerConnection', 'webkitRTCPeerConnection']) if (win[k] === R) define(win, k, { ...descOf(win, k), value: F });
    }
  }
}, __CONFIG__);
