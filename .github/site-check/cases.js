// Щит на придуманных страницах: случаи, найденные на настоящих сайтах (crawl.js).
// node cases.js; нужен playwright-core и Chrome (или CHROME=путь).
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const code = fs.readFileSync(path.join(__dirname, '../../src/tabs/shield.js'), 'utf8');
const config = {
  seed: 1, channel: 's-event', tz: '', zones: [], lang: '', canvas: 'default', audio: 'default', device: 'common', gpus: [['Google Inc. (Intel)', 'ANGLE (Intel, x)']],
  rtc: false, stay: false, deaf: false, sites: [], skip: [], recorders: [['Clarity', ['clarity.test']]],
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
  await browser.close();
  const ok = !errors.length && JSON.stringify(got) === JSON.stringify(want);
  console.log(ok ? 'случаи: всё прошло' : `ждали ${want}\nвышло ${got}\nошибки ${errors}`);
  process.exit(ok ? 0 : 1);
})();
