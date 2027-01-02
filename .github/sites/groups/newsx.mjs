// Полотно страницы без своего фона, схлопнутые картинки и сайты, которые вели себя подозрительно.
import http from 'node:http';
import { list, search } from './news.mjs';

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
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob());
    const pen = new OffscreenCanvas(1, 1).getContext('2d');
    pen.drawImage(bitmap, 30 - bitmap.width, 30 - bitmap.height);
    return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).join();
  }, png);
};

const errors = (steps) => async (t) => {
  const bad = [];
  const from = Date.now();
  t.page.on('requestfailed', (q) => { if (/bing|rbc|rbk|figaro/.test(new URL(q.url()).hostname)) bad.push(`${Date.now() - from} ${q.failure()?.errorText} ${q.url().slice(0, 160)}`); });
  t.page.on('response', (r) => { if (r.status() >= 400) bad.push(`${Date.now() - from} ${r.status()} ${r.url().slice(0, 160)}`); });
  await t.page.reload({ waitUntil: 'commit' }).catch(() => {});
  await t.wait(6000);
  const look = await t.look().catch((e) => String(e).slice(0, 80));
  const row = await steps(t).catch((e) => String(e).slice(0, 200));
  return { ...(typeof row === 'string' ? { сбой: row } : row), узлов: look.nodes, высота: look.height, картинок: look.images, bad: bad.slice(0, 25) };
};
const bing = errors(search('#sb_form_q', '#sa_ul li', '#b_results > li.b_algo'));
const again = (url, name) => list({ [name]: url }).map((site) => ({ ...site, steps: errors(site.steps) }));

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
  { name: 'bing1', url: 'https://www.bing.com/', wait: 3000, steps: bing },
  { name: 'bing2', url: 'https://www.bing.com/?cc=de', wait: 3000, steps: bing },
  ...again('https://www.lefigaro.fr/', 'figaro1'), ...again('https://www.lefigaro.fr/international', 'figaro2'),
  ...again('https://www.rbc.ru/', 'rbc1'), ...again('https://www.rbc.ru/politics/', 'rbc2'),
  ...again('https://www.bbc.com/news', 'bbc1'), ...again('https://www.elmundo.es/deportes.html', 'elmundo1'),
  ...again('https://dzen.ru/news', 'dzen1'), ...again('https://pikabu.ru/best', 'pikabu1'),
];
