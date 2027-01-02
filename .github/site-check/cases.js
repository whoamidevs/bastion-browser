// Щит на придуманных страницах: случаи, найденные на настоящих сайтах (crawl.js).
// node cases.js; нужен playwright-core и Chrome (или CHROME=путь).
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const code = fs.readFileSync(path.join(__dirname, '../../src/tabs/shield.js'), 'utf8');
const config = {
  seed: 1, channel: 's-event', tz: '', zones: [], lang: '', canvas: 'default', audio: 'default', device: 'common', gpus: [['Google Inc. (Intel)', 'ANGLE (Intel, x)']],
  rtc: false, ip: false, stay: false, deaf: false, gpc: false, traits: false, fonts: false, common: [], sites: [], skip: [], recorders: [['Clarity', ['clarity.test']]],
};
const watch = "for (const t of ['mousemove', 'keydown', 'scroll']) document.addEventListener(t, () => {});";
const files = {
  'http://site.test/': `<body><div id="a">x</div>${['wrap', 'track', 'clarity', 'fonts', 'replay', 'site', 'sitecdn', 'bulk'].map((n) => `<script src="http://${n}.test/s.js"></script>`).join('')}
    ${Array.from({ length: 9 }, (_, i) => `<script src="http://bulk.test/${i}.js"></script>`).join('')}`,
  // Как Sentry и защита от роботов: свой addEventListener, в стеке он всегда первый.
  'http://wrap.test/s.js': 'const n = EventTarget.prototype.addEventListener; function go(s, a) { return n.apply(s, a); } EventTarget.prototype.addEventListener = function (...a) { return go(this, a); };',
  // Отпечаток во фрейме, который сразу убирают.
  'http://track.test/s.js': `${watch} const f = document.createElement('iframe'); document.body.append(f); const x = f.contentDocument.createElement('canvas'); x.width = 200; x.height = 60; x.getContext('2d').fillText('hi', 9, 9); x.toDataURL(); f.remove();`,
  'http://clarity.test/s.js': 'window.z = 1;',
  'http://fonts.test/s.js': "const s = document.getElementById('a'); for (let i = 0; i < 25; i++) { s.style.fontFamily = 'F' + i; s.offsetWidth; }",
  'http://replay.test/s.js': 'new MutationObserver(() => {}).observe(document, { attributes: true, characterData: true, characterDataOldValue: true, childList: true, subtree: true });',
  // Со своими настройками: незнакомой записи мешаем, голосов нет, компьютер — собранный человеком.
  'https://own.test/': '<body><script src="https://replay.test/own.js"></script>',
  'https://replay.test/own.js': `let n = 0; new MutationObserver(() => { n++; }).observe(document, { attributes: true, characterData: true, characterDataOldValue: true, childList: true, subtree: true });
    document.body.append('x'); window.seen = () => [n, speechSynthesis.getVoices().length, navigator.hardwareConcurrency, navigator.deviceMemory, screen.width].join();`,
  'https://gl.test/': '<body><script src="https://card.test/gl.js"></script>',
  'https://card.test/gl.js': `window.gl = () => {
    const get = (c, kind) => { const g = c.getContext(kind); g.getExtension('WEBGL_debug_renderer_info'); return g.getParameter(37446); };
    const a = get(document.createElement('canvas'), 'webgl');
    const b = get(document.createElement('canvas'), 'webgl2');
    const f = document.createElement('iframe'); document.body.append(f);
    const c = f.contentWindow.HTMLCanvasElement.prototype.getContext.call(document.createElement('canvas'), 'webgl'); c.getExtension('WEBGL_debug_renderer_info'); const d = c.getParameter(37446);
    const same = WebGLRenderingContext.prototype.getParameter;
    return [typeof a === 'string' && a.length > 0, a === b, a === d, /^function getParameter\\(\\) \\{ \\[native code\\] \\}$/.test(String(same)) && same.name === 'getParameter' && same.length === 1].join();
  };`,
  // Скрытые приметы: сеть, раскладка, диск, точная версия, шрифты, просьба не продавать
  // данные, и то же самое в воркере из blob:.
  'https://hide.test/': '<body><span id="t" style="position:absolute;font-size:72px">mmmmmmmmmmlli</span><script src="https://print.test/p.js"></script>',
  'https://print.test/p.js': `window.look = async () => {
    const t = document.getElementById('t');
    const width = (f) => { t.style.fontFamily = f; return t.offsetWidth; };
    const x = document.createElement('canvas').getContext('2d');
    const text = (f) => { x.font = '72px ' + f; return x.measureText('mmmmmmmmmmlli').width; };
    const local = (n) => new FontFace('probe', 'local("' + n + '")').load().then(() => true, () => false);
    const inside = (code) => new Promise((done) => { const url = URL.createObjectURL(new Blob([code])); const w = new Worker(url); URL.revokeObjectURL(url); w.onmessage = (e) => { done(e.data); w.terminate(); }; });
    const had = history.length;
    const page = Array.from({ length: 5 }, () => history.pushState(0, '')) && had < 3 && history.length - had;
    const ask = "(async () => { const c = new OffscreenCanvas(200, 60); const x = c.getContext('2d'); x.font = '20px serif'; x.fillText('Cwm', 5, 30); const d = x.getImageData(0, 0, 200, 60).data; let h = 0; for (const v of d) h = Math.imul(h, 31) + v | 0;" +
      "const g = new OffscreenCanvas(9, 9).getContext('webgl'); g && g.getExtension('WEBGL_debug_renderer_info');" +
      "postMessage([Intl.DateTimeFormat().resolvedOptions().timeZone, new Date(1782000000000).getTimezoneOffset(), navigator.hardwareConcurrency, navigator.deviceMemory, navigator.languages.join(), navigator.globalPrivacyControl, navigator.connection && navigator.connection.rtt, g ? g.getParameter(37446) : '', String(Date).includes('[native code]'), h]); })()";
    const c = document.createElement('canvas'); c.width = 200; c.height = 60; const y = c.getContext('2d'); y.font = '20px serif'; y.fillText('Cwm', 5, 30);
    let h = 0; for (const v of y.getImageData(0, 0, 200, 60).data) h = Math.imul(h, 31) + v | 0;
    const worker = await inside(ask);
    const ua = await navigator.userAgentData.getHighEntropyValues(['fullVersionList', 'uaFullVersion']);
    return {
      gpc: navigator.globalPrivacyControl, gpcText: String(Object.getOwnPropertyDescriptor(Navigator.prototype, 'globalPrivacyControl').get),
      net: [navigator.connection.rtt, navigator.connection.downlink, navigator.connection.effectiveType].join(), history: page,
      disk: await navigator.storage.estimate().then((e) => e.quota - e.usage), old: await new Promise((d) => navigator.webkitTemporaryStorage.queryUsageAndQuota((u, q) => d(q - u))),
      version: ua.uaFullVersion.replace(/^\\d+/, 'N') + ua.fullVersionList.every((v) => /^\\d+\\.0\\.0\\.0$/.test(v.version)),
      fonts: ['__FONT__', 'Georgia'].map((f) => [width("'" + f + "', monospace") === width('monospace'), text("'" + f + "', monospace") === text('monospace')].join()).join('|'), kept: t.style.fontFamily,
      local: await local('__FONT__'), worker: worker.slice(0, -1).join('|'), same: worker[9] === h && h !== 0,
    };
  };`,
  // Сайт узнаёт настоящий адрес через STUN: ответ приходит по UDP, мимо прокси.
  'https://call.test/': '<body><script src="https://call.test/s.js"></script>',
  'https://call.test/s.js': `window.call = async (host, port) => {
    const servers = [{ urls: 'stun:' + host + ':' + port }, { urls: ['turn:' + host + ':' + port, 'turn:' + host + ':' + port + '?transport=udp'], username: 'u', credential: 'p' }];
    const pc = new RTCPeerConnection({ iceServers: servers });
    const found = [];
    pc.onicecandidate = (e) => { if (e.candidate && e.candidate.candidate) found.push(e.candidate.type); };
    pc.createDataChannel('x');
    await pc.setLocalDescription(await pc.createOffer());
    await new Promise((d) => setTimeout(d, 1500));
    pc.setConfiguration({ iceServers: servers });
    const c = pc.getConfiguration();
    const bare = new RTCPeerConnection().getConfiguration().iceTransportPolicy;
    pc.close();
    return [found.length > 0, c.iceTransportPolicy, bare, c.iceServers.flatMap((v) => v.urls).map((u) => u.replace(host + ':' + port, 'h')).join(' ')].join('|');
  };`,
  // Сайт проверяет, не подменены ли функции браузера: спрашивает их текст из чистого фрейма,
  // наследует от них класс, портит им прототип, смотрит стек ошибки и ровность заливки.
  'https://lie.test/': '<meta charset="utf-8"><body><script src="https://lie.test/s.js"></script>',
  'https://lie.test/s.js': `window.lies = () => {
    const f = document.createElement('iframe'); document.body.append(f);
    const text = f.contentWindow.Function.prototype.toString;
    const got = [];
    const get = (o, k) => Object.getOwnPropertyDescriptor(o, k).get;
    const list = { width: get(Screen.prototype, 'width'), cores: get(Navigator.prototype, 'hardwareConcurrency'), canvas: HTMLCanvasElement.prototype.toDataURL, zone: Date.prototype.getTimezoneOffset, text: CanvasRenderingContext2D.prototype.measureText };
    for (const [k, fn] of Object.entries(list)) {
      if (!/^function [\\w ]+\\(\\) \\{ \\[native code\\] \\}$/.test(text.call(fn))) got.push(k + ': текст');
      if (Object.getOwnPropertyNames(fn).join() !== 'length,name' || 'prototype' in fn) got.push(k + ': свойства');
      const say = (go) => { try { go(); return 'без ошибки'; } catch (e) { return e.constructor.name + ' ' + e.message; } };
      if (/=>|apply|Proxy|Reflect/.test(say(() => class extends fn {}) + say(() => new fn()))) got.push(k + ': ошибка');
      if (!/^TypeError Cyclic/.test(say(() => Object.setPrototypeOf(fn, Object.create(fn))))) got.push(k + ': прототип');
      try { fn.call(null); got.push(k + ': без ошибки'); } catch (e) { if (/Proxy|Reflect|Object\\.apply/.test(e.stack)) got.push(k + ': стек'); }
    }
    // По этим трём мелочам Bastion не пускали otto.de и магазины за Qrator.
    const own = Function.prototype.toString;
    for (const [k, fn] of Object.entries({ ...list, own, listen: EventTarget.prototype.addEventListener })) {
      try { Object.create(fn).toString(); got.push(k + ': потомок без ошибки'); } catch (e) { if (!/^\\s*at Function\\.toString \\(<anonymous>\\)$/.test(e.stack.split('\\n')[1])) got.push(k + ': потомок'); }
      if (Reflect.setPrototypeOf(fn, Object.create(fn)) !== false) got.push(k + ': круг');
      if (own.call(new Proxy(fn, {})) !== 'function () { [native code] }') got.push(k + ': чужой Proxy');
    }
    const x = Object.assign(document.createElement('canvas'), { width: 40, height: 40 }).getContext('2d');
    x.fillStyle = 'rgb(120, 60, 200)'; x.fillRect(0, 0, 40, 40);
    const d = x.getImageData(0, 0, 40, 40).data;
    if (d.some((v, i) => v !== [120, 60, 200, 255][i % 4])) got.push('заливка');
    return got.join('; ');
  };`,
  // Обычный Edge в окне на весь экран, метки живут недолго, чужая страница — без адреса.
  'https://ask.test/search?q=secret': '<meta charset="utf-8"><body><a id="a" href="https://mask.test/">x</a>',
  'https://mask.test/': '<meta charset="utf-8"><body><script src="https://mask.test/s.js"></script>',
  'https://mask.test/s.js': `addEventListener('click', (e) => { window.at = e.screenX === e.clientX; }); window.mask = async () => {
    const days = async (name) => { const c = (await cookieStore.getAll()).find((v) => v.name === name); return !c ? 'нет' : c.expires === null || c.expires === undefined ? 'сеанс' : Math.round((c.expires - Date.now()) / 864e5); };
    const year = '; max-age=31536000; path=/';
    document.cookie = '_ga=GA1.1.1234567890.1234567890' + year;
    document.cookie = 'visitor=a1b2c3d4e5f6a7b8c9d0' + year;
    document.cookie = 'theme=dark' + year;
    document.cookie = 'consent=a1b2c3d4e5f6a7b8c9d0' + '; expires=' + new Date(Date.now() + 200 * 864e5).toUTCString() + '; path=/';
    await cookieStore.set({ name: 'store', value: 'a1b2c3d4e5f6a7b8c9d0', expires: Date.now() + 300 * 864e5 });
    document.cookie = 'gone=1' + year; document.cookie = 'gone=; max-age=0; path=/';
    const life = [];
    for (const n of ['_ga', 'visitor', 'theme', 'consent', 'store', 'gone']) life.push(await days(n));
    const m = (q) => matchMedia(q).matches;
    const e = new MouseEvent('click', { clientX: 5, clientY: 6, screenX: 700, screenY: 900 });
    const ua = navigator.userAgentData;
    const high = await ua.getHighEntropyValues(['fullVersionList']);
    const prompt = await navigator.credentials.get({ identity: { providers: [{ configURL: 'https://mask.test/fedcm.json', clientId: '1' }] } }).then(() => 'пустил', (x) => x.name);
    return {
      life: life.join(), referrer: document.referrer, prompt,
      window: [screenX, screenY, screenLeft, outerWidth === screen.availWidth, outerHeight === screen.availHeight, e.screenX, window.at, screen.width].join(),
      media: [m('(device-width: 1920px)'), m('(device-width: ' + (1280) + 'px)'), m('(min-device-width: 1900px) and (max-device-width: 1930px)'), m('(min-width: 1px)')].join(),
      brands: ua.brands.map((b) => b.brand).sort().join('|'), full: high.fullVersionList.map((b) => b.brand).sort().join('|'), json: ua.toJSON().brands.length,
      ads: ['browsingTopics' in document, 'attributionSrc' in HTMLImageElement.prototype, 'setAttributionReporting' in XMLHttpRequest.prototype, 'adAuctionHeaders' in HTMLIFrameElement.prototype, 'ProtectedAudience' in window].filter(Boolean).length,
      webview: [typeof chrome === 'object' && 'webview' in chrome, typeof window.taken].join(),
    };
  };`,
  // Свои скрипты сайта: тот же адрес, похожее имя, адрес с кучей скриптов.
  'http://site.test/s.js': `${watch} new MutationObserver(() => {}).observe(document.body, { childList: true, subtree: true });`,
  'http://sitecdn.test/s.js': watch,
  'http://bulk.test/s.js': watch,
};
const want = ['actions|track.test|0', 'canvas|track.test|0', 'fonts|fonts.test|0', 'record|Clarity|0', 'replay|replay.test|0'];

(async () => {
  const browser = await chromium.launch({ channel: process.env.CHROME ? undefined : 'chrome', executablePath: process.env.CHROME || undefined, args: ['--enable-unsafe-swiftshader'] });
  const ctx = await browser.newContext();
  const got = [];
  await ctx.exposeBinding('__shield', (_, text) => got.push(...JSON.parse(text).k.map((k) => k.join('|'))));
  await ctx.addInitScript(`document.addEventListener('s-event', (e) => __shield(e.detail));${code.replace('__CONFIG__', () => JSON.stringify(config))}`);
  await ctx.route('**/*', (r) => {
    const url = r.request().url();
    const js = url.endsWith('.js');
    return files[url] || js ? r.fulfill({ body: files[url] || '', contentType: js ? 'text/javascript' : 'text/html' }) : r.fulfill({ status: 404 });
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('http://site.test/');
  await page.waitForTimeout(3500);
  got.sort();
  const own = await browser.newContext();
  await own.addInitScript(code.replace('__CONFIG__', () => JSON.stringify({ ...config, device: 'custom', machine: { gpu: 0, cores: 12, memory: 16, screen: '2560x1440' }, replay: true, voices: true })));
  await own.route('**/*', (r) => r.fulfill({ body: files[r.request().url()] || '', contentType: r.request().url().endsWith('.js') ? 'text/javascript' : 'text/html' }));
  const second = await own.newPage();
  await second.goto('https://own.test/');
  const seen = await second.evaluate(() => window.seen());
  if (seen !== '0,0,12,16,2560') errors.push(`свои настройки: ${seen}`);
  // Компьютер как есть: видеокарту щит только замечает и потому встаёт в WebGL с первым
  // контекстом, — в том числе когда холст отдан контексту другого фрейма.
  const real = await browser.newContext();
  const saw = [];
  await real.exposeBinding('__shield', (_, text) => saw.push(...JSON.parse(text).k.map((k) => k.join('|'))));
  await real.addInitScript(`document.addEventListener('s-event', (e) => __shield(e.detail));${code.replace('__CONFIG__', () => JSON.stringify({ ...config, device: 'default' }))}`);
  await real.route('**/*', (r) => r.fulfill({ body: files[r.request().url()] || '', contentType: r.request().url().endsWith('.js') ? 'text/javascript' : 'text/html' }));
  const third = await real.newPage();
  await third.goto('https://gl.test/');
  const gl = await third.evaluate(() => window.gl());
  if (gl !== 'true,true,true,true') errors.push(`WebGL: ${gl}`);
  await third.waitForTimeout(400);
  if (saw.join() !== 'gpu|card.test|0') errors.push(`WebGL замечен: ${saw}`);
  // Приметы скрыты: ответы одинаковы у всех, а редкий шрифт меряется как запасной.
  const { execFileSync } = require('child_process');
  const common = ['georgia', 'arial', 'courier new', 'times new roman'];
  // Редкий шрифт этого компьютера, который шире или уже моноширинного (Linux с fontconfig).
  let rare = 'DejaVu Serif';
  try { rare = execFileSync('fc-match', ['-f', '%{family[0]}', 'serif']).toString() || rare; } catch { /* нет fontconfig */ }
  const veil = await browser.newContext();
  await veil.addInitScript(code.replace('__CONFIG__', () => JSON.stringify({ ...config, device: 'custom', machine: { gpu: 0, cores: 12, memory: 16, screen: '2560x1440' }, tz: 'Asia/Tokyo', lang: 'de-DE', canvas: 'noise', gpc: true, traits: true, fonts: true, common })));
  await veil.route('**/*', (r) => r.fulfill({ body: (files[r.request().url()] || '').replaceAll('__FONT__', rare), contentType: r.request().url().endsWith('.js') ? 'text/javascript' : 'text/html' }));
  const fourth = await veil.newPage();
  fourth.on('pageerror', (e) => { errors.push(e.message); if (process.env.SHOW) console.log(e.stack); });
  await fourth.goto('https://hide.test/');
  const hidden = await fourth.evaluate(() => window.look());
  const expect = {
    gpc: true, gpcText: 'function get globalPrivacyControl() { [native code] }', net: '50,10,4g', history: 5, disk: 10737418240, old: 10737418240, version: 'N.0.0.0true',
    local: false, worker: 'Asia/Tokyo|-540|12|16|de-DE,de|true|50|ANGLE (Intel, x)|true', same: true,
  };
  for (const [k, v] of Object.entries(expect)) if (hidden[k] !== v) errors.push(`${k}: ${hidden[k]}, а ждали ${v}`);
  if (!hidden.fonts.startsWith('true,true|')) errors.push(`шрифт ${rare}: ${hidden.fonts}`);
  if (process.env.SHOW) console.log(rare, hidden);
  await fourth.goto('https://lie.test/');
  const lies = await fourth.evaluate(() => window.lies());
  if (lies) errors.push(`подмену видно: ${lies}`);
  // Приметы самого Bastion и окна, срок меток, адрес чужой страницы.
  const mask = await browser.newContext({ viewport: { width: 1280, height: 720 }, screen: { width: 1280, height: 720 } });
  const posted = [];
  await mask.exposeBinding('__host', (_, text) => posted.push(text));
  await mask.addInitScript(`{
    const brands = [{ brand: 'Not_A Brand', version: '99' }, { brand: 'Microsoft Edge WebView2', version: '158' }, { brand: 'Chromium', version: '158' }, { brand: 'Microsoft Edge', version: '158' }];
    const P = NavigatorUAData.prototype;
    for (const [k, v] of [['brands', { get() { return brands; } }]]) Object.defineProperty(P, k, { ...Object.getOwnPropertyDescriptor(P, k), ...v });
    const high = P.getHighEntropyValues;
    P.getHighEntropyValues = { getHighEntropyValues(k) { return high.call(this, k).then((v) => ({ ...v, brands, fullVersionList: brands })); } }.getHighEntropyValues;
    P.toJSON = { toJSON() { return { brands, mobile: false, platform: 'Windows' }; } }.toJSON;
    window.chrome = window.chrome || {};
    Object.defineProperty(chrome, 'webview', { configurable: true, value: { postMessage: (m) => __host(JSON.stringify(m)) } });
  }`);
  await mask.addInitScript(code.replace('__CONFIG__', () => JSON.stringify({ ...config, channel: '', edge: true, window: true, trail: 7, origin: true, prompts: true, relay: 'r-event' })));
  await mask.route('**/*', (r) => r.fulfill({ body: files[r.request().url()] || '', contentType: r.request().url().endsWith('.js') ? 'text/javascript' : 'text/html' }));
  const sixth = await mask.newPage();
  sixth.on('pageerror', (e) => errors.push(e.message));
  await sixth.goto('https://ask.test/search?q=secret');
  await sixth.evaluate(() => { const m = document.createElement('meta'); m.name = 'referrer'; m.content = 'unsafe-url'; document.head.append(m); document.getElementById('a').click(); });
  await sixth.waitForURL('https://mask.test/');
  await sixth.mouse.click(200, 300);
  const veiled = await sixth.evaluate(() => window.mask());
  const plain = 'Chromium|Microsoft Edge|Not_A Brand';
  const same = {
    life: 'сеанс,7,365,200,7,нет', referrer: 'https://ask.test/', prompt: 'NetworkError', window: '0,0,0,true,true,700,true,1920',
    media: 'true,false,true,true', brands: plain, full: plain, json: 3, webview: 'false,undefined', ads: 0,
  };
  for (const [k, v] of Object.entries(same)) if (veiled[k] !== v) errors.push(`${k}: ${veiled[k]}, а ждали ${v}`);
  await sixth.waitForTimeout(600);
  if (!posted.some((t) => t.includes('"window"'))) errors.push(`окно не замечено: ${posted}`);
  // Прокси включён: ни одного пакета мимо него. Сначала без защиты — что проверка их видит.
  const host = Object.values(require('os').networkInterfaces()).flat().find((i) => i.family === 'IPv4' && !i.internal)?.address;
  const spy = require('dgram').createSocket('udp4');
  let packets = 0;
  spy.on('message', () => { packets++; });
  await new Promise((d) => spy.bind(0, '0.0.0.0', d));
  for (const [ip, calls] of host ? [[false, 'true|all|all|stun:h turn:h turn:h?transport=udp'], [true, 'false|relay|relay|turn:h?transport=tcp turn:h?transport=tcp']] : []) {
    const talk = await browser.newContext();
    await talk.addInitScript(code.replace('__CONFIG__', () => JSON.stringify({ ...config, ip })));
    await talk.route('**/*', (r) => r.fulfill({ body: files[r.request().url()] || '', contentType: r.request().url().endsWith('.js') ? 'text/javascript' : 'text/html' }));
    const fifth = await talk.newPage();
    await fifth.goto('https://call.test/');
    packets = 0;
    const heard = await fifth.evaluate(([h, p]) => window.call(h, p), [host, spy.address().port]);
    if (heard !== calls || (packets > 0) === ip) errors.push(`звонок, адрес ${ip ? 'спрятан' : 'виден'}: ${heard}, пакетов ${packets}`);
    if (process.env.SHOW) console.log('звонок', ip, heard, packets);
  }
  spy.close();
  await browser.close();
  const ok = !errors.length && JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? 'случаи: всё прошло' : `ждали ${want}\nвышло ${got}\nошибки ${errors}`);
  process.exit(ok ? 0 : 1);
})();
