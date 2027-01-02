// Полотно страницы без своего фона, схлопнутые картинки и сайты, которые вели себя подозрительно.
import http from 'node:http';

const PORT = 8021;
const DOT = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="50" height="50"/%3E';
const PAGES = {
  plain: '<body>текст',
  grey: '<style>body{color:#8a8a8a}p{color:#222}</style><body><p>текст',
  oklch: '<style>body{color:oklch(0.2 0 0)}</style><body>текст',
  replaced: '<body>текст<script>setTimeout(()=>{document.adoptedStyleSheets=[new CSSStyleSheet()];document.body.append("ещё")},400)</script>',
  darkown: '<style>body{background:#111;color:#eee}</style><body>текст',
};
http.createServer((request, response) => {
  const name = request.url.slice(1);
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  if (name === 'swap') { response.end(`<!doctype html><body><img id="i" src="https://ad.doubleclick.net/ddm/ad/a.gif"><iframe id="f" src="https://ad.doubleclick.net/ddm/adi/b"></iframe>`); return; }
  if (name === 'slow') {
    response.write(`<!doctype html><title>.</title><body>${'<p>текст</p>'.repeat(300)}`);
    setTimeout(() => response.end('конец'), 8000);
    return;
  }
  response.end(`<!doctype html><title>.</title>${PAGES[name] || ''}`);
}).on('error', () => {}).listen(PORT);

/// Цвет страницы в правом нижнем углу — каким его видит человек.
const corner = async (page) => {
  const png = (await page.screenshot({ type: 'png', timeout: 12000 })).toString('base64');
  return page.evaluate(async (data) => {
    // Без fetch: строгая CSP сайта его не пустит.
    const bitmap = await createImageBitmap(new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))]));
    const pen = new OffscreenCanvas(1, 1).getContext('2d');
    pen.drawImage(bitmap, 30 - bitmap.width, 30 - bitmap.height);
    return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).join();
  }, png);
};

/// Что пришло вместо страницы: документ, скрипты и стили.
const whole = async ({ page, wait, note }) => {
  const got = [];
  page.on('response', async (r) => {
    const q = r.request();
    if (got.length > 24 || !['document', 'script', 'stylesheet'].includes(q.resourceType())) return;
    const at = got.push('') - 1;
    got[at] = `${r.status()} ${q.resourceType()} ${r.url().slice(0, 110)} ${r.headers()['content-type'] || ''}`;
    if (q.resourceType() === 'document' && /lavanguardia/.test(r.url())) {
      const sent = await q.allHeaders().catch(() => ({}));
      const body = await r.text().catch((e) => String(e));
      got[at] += ` ДЛИНА ${body.length} ОТПРАВЛЕНО ${JSON.stringify(Object.fromEntries(Object.entries(sent).filter(([k]) => !/cookie|^:/.test(k))))} ГОЛОВА ${body.slice(0, 300)} ОТВЕТ ${JSON.stringify(r.headers()).slice(0, 700)}`;
    }
  });
  await page.reload({ waitUntil: 'commit' }).catch(() => {});
  await wait(6000);
  for (const line of got) console.log('   ', line.replace(/\s+/g, ' '));
  const nodes = await page.evaluate(() => document.querySelectorAll('*').length);
  return { целая: nodes > 1000 };
};

/// Шаги чтения по одному, с временем каждого: на каком страница застывает.
const slowly = async ({ page, wait, note, screen }) => {
  const row = {};
  const step = async (name, run) => {
    const from = Date.now();
    const end = await Promise.race([Promise.resolve(run()).then(() => '', (e) => ` ${String(e).slice(0, 60)}`), wait(12000).then(() => ' ЗАВИСЛО')]);
    const ms = Date.now() - from;
    console.log('   ', name, ms, end);
    if (ms > 5000) row[name] = end.trim() || 'долго';
  };
  await step('кадр', () => page.evaluate(() => new Promise((done) => requestAnimationFrame(done))));
  await step('мышь', () => page.mouse.move(800, 600));
  for (const i of [1, 2, 3, 4]) { await step(`колесо ${i}`, () => page.mouse.wheel(0, 500)); await wait(250); }
  await step('снимок', () => page.screenshot({ timeout: 11000 }));
  await step('щелчок', () => page.mouse.click(600, 300));
  await wait(2000);
  await step('кадр после', () => page.evaluate(() => new Promise((done) => requestAnimationFrame(done))));
  await step('снимок после', () => page.screenshot({ timeout: 11000 }));
  screen('screen');
  return row;
};

export default [
  { name: 'canvas', url: `http://localhost:${PORT}/plain`, wait: 500, limit: 90000, steps: async ({ page, wait }) => {
    const seen = {};
    for (const name of [...Object.keys(PAGES), 'slow']) {
      await page.goto(`http://localhost:${PORT}/${name}`, { waitUntil: 'commit' });
      await wait(2000);
      seen[name] = await corner(page).catch((e) => String(e).slice(0, 80));
    }
    return seen;
  } },
  { name: 'swap', url: `http://localhost:${PORT}/swap`, wait: 4000, steps: async ({ page, wait }) => {
    const shown = () => page.evaluate(() => ['i', 'f'].map((id) => getComputedStyle(document.getElementById(id)).display !== 'none').join());
    await page.evaluate((dot) => { document.getElementById('i').src = dot; document.getElementById('f').src = 'about:blank'; }, DOT);
    await wait(800);
    return { 'после замены адреса видны': await shown() };
  } },
  // Серый текст body и никакого фона: поля страницы белые, а не цвета темы Bastion.
  { name: 'hackernews', url: 'https://news.ycombinator.com/', wait: 2000, steps: async ({ page }) => ({ угол: await corner(page) }) },
  { name: 'lavanguardia', url: 'https://www.lavanguardia.com/', wait: 4000, steps: whole },
  { name: 'lavanguardia-gpc', url: 'https://www.lavanguardia.com/', wait: 1000, steps: async (t) => {
    // Тот же сайт, но обычный Edge тоже просит не продавать данные.
    await t.page.setExtraHTTPHeaders(t.edge ? { 'sec-gpc': '1' } : {});
    return whole(t);
  } },
  ...['https://www.lefigaro.fr/', 'https://www.lefigaro.fr/international'].map((url, i) => ({ name: `figaro${i + 1}`, url, wait: 5000, limit: 90000, steps: slowly })),
];
