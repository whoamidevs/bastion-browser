// Полотно страницы без своего фона, схлопнутые картинки и сайты, которые вели себя подозрительно.
import http from 'node:http';
import { list } from './news.mjs';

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

/// Жива ли страница: кадры, прокрутка, снимок, что показывает весь экран.
const frozen = async (t) => {
  const { page, wait, note, screen, tabs, edge, targets } = t;
  const short = (promise, ms) => Promise.race([promise.catch((e) => `сбой ${String(e).slice(0, 60)}`), wait(ms).then(() => 'зависло')]);
  const beat = () => short(page.evaluate(() => new Promise((done) => {
    let n = 0; const from = performance.now();
    const tick = () => { n++; if (performance.now() - from < 1000) requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
    setTimeout(() => done(`${n} ${document.visibilityState} ${document.hasFocus()}`), 1200);
  })), 5000);
  const row = { кадры: await beat() };
  note('вкладки', edge ? '' : await tabs(), (await targets()).map((x) => `${x.type} ${x.url.slice(0, 90)}`));
  screen('screen');
  await short(page.mouse.move(800, 600), 4000);
  row.колесо = (await short(page.mouse.wheel(0, 800), 5000)) ?? 'прошло';
  await wait(800);
  row.прокрутка = await short(page.evaluate(() => scrollY > 300), 4000);
  row.снимок = (await short(page.screenshot({ timeout: 6000 }), 7000)) instanceof Buffer;
  row.фреймы = await short(page.evaluate(() => [...document.querySelectorAll('iframe')].map((f) => `${f.src.slice(0, 60)}|${f.style.cssText.slice(0, 80)}`).slice(0, 4)), 4000);
  row['кадры потом'] = await beat();
  console.log('  ', JSON.stringify(row));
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
  ...list({ lavanguardia: 'https://www.lavanguardia.com/' }),
  ...['https://www.lefigaro.fr/', 'https://www.lefigaro.fr/international'].map((url, i) => ({ name: `figaro${i + 1}`, url, wait: 5000, steps: frozen })),
];
