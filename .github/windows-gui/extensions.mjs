// Расширения Bastion в настоящем браузере на Windows (отладочная сборка с DevTools-портом).
// extensions.mjs <репозиторий> <папка для снимков>
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const [repo, out] = process.argv.slice(2).map((p) => path.resolve(p));
const PORT = 9333;
const SITE = 'http://localhost:8012/';
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
let failed = 0;
const need = (ok, what) => {
  if (!ok) failed++;
  console.log(ok ? `OK: ${what}` : `::error::Не прошло: ${what}`);
};
async function until(test, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(test).catch(() => null);
    if (value || Date.now() > end) return value;
    await wait(250);
  }
}

// ---------- сайты: страница с видео и каталог новой версии ----------
const PAGE = `<!doctype html><html lang="ru"><meta charset="utf-8"><title>Озёра</title>
<style>body{font:18px/1.6 Georgia;max-width:760px;margin:40px auto;color:#222;background:#fff}video{display:block;width:640px;height:360px;background:#123}</style>
<h1>Почему озёра синие</h1><p id="p">Вода поглощает красный свет сильнее, чем синий, поэтому глубокие озёра кажутся синими.</p>
<video id="v" src="/v.webm" loop controls></video></html>`;
// Статья для «Читалки» и поле для «Черновика».
const ARTICLE = `<!doctype html><html lang="ru"><meta charset="utf-8"><title>Лёд</title><style>body{font:18px/1.6 Arial;max-width:760px;margin:40px auto;color:#222;background:#fff}</style>
<nav><a href="/">Главная</a></nav><textarea id="t" rows="4" cols="50"></textarea><article><h1>Почему лёд не тонет</h1>${'<p>Лёд легче воды, поэтому он плавает, а подо льдом остаётся вода, в которой зимуют рыбы. Так устроены все озёра на севере.</p>'.repeat(6)}</article></html>`;
const video = fs.readFileSync(path.join(repo, '.github/windows-gui/island.webm'));
http.createServer((request, response) => {
  if (request.url !== '/v.webm') { response.writeHead(200, { 'content-type': 'text/html' }); response.end(request.url === '/article' ? ARTICLE : PAGE); return; }
  const range = /bytes=(\d+)-(\d*)/.exec(request.headers.range || '');
  const from = range ? +range[1] : 0;
  const to = range && range[2] ? +range[2] : video.length - 1;
  response.writeHead(range ? 206 : 200, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': to - from + 1, ...(range && { 'content-range': `bytes ${from}-${to}/${video.length}` }) });
  response.end(video.subarray(from, to + 1));
}).listen(8012);
const next = path.join(out, 'next');
fs.cpSync(path.join(repo, 'extensions'), next, { recursive: true });
const manifest = path.join(next, 'cat/manifest.json');
fs.writeFileSync(manifest, fs.readFileSync(manifest, 'utf8').replace(/"version": "[^"]+"/, '"version": "9.0.0"'));
const packed = spawnSync('python', [path.join(next, 'pack.py')], { encoding: 'utf8', env: { ...process.env, PYTHONUTF8: '1' } });
if (packed.status) throw new Error(packed.stderr);
http.createServer((request, response) => {
  const file = path.join(next, path.normalize(request.url));
  if (!file.startsWith(next) || !fs.existsSync(file)) { response.writeHead(404); response.end(); return; }
  response.end(fs.readFileSync(file));
}).listen(8013, '127.0.0.1');

// ---------- браузер ----------
const profile = path.join(out, 'profile');
fs.mkdirSync(profile);
fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ onboarded: true, check_updates: false, adblock_updates: false, discord: false, start_maximized: true }));
let app;
let browser;
async function start(env = {}) {
  app = spawn(path.join(repo, 'target/debug/bastion.exe'), [], {
    env: { ...process.env, BASTION_PROFILE: profile, BASTION_CDP_PORT: String(PORT), BASTION_NO_STATS: '1', ...env }, stdio: ['ignore', 'inherit', 'inherit'],
  });
  browser = await until(() => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`), 60000);
  if (!browser) throw new Error('Bastion не открыл DevTools-порт');
}
async function stop() {
  await browser.close();
  spawnSync('taskkill', ['/pid', String(app.pid), '/t', '/f']);
  await wait(3000);
}
const pages = () => browser.contexts().flatMap((context) => context.pages());
/// Страница, где `test` верен.
const find = (test, ms) => until(async () => {
  for (const page of pages()) if (await page.evaluate(test).catch(() => false)) return page;
  return null;
}, ms);
const ui = () => find(() => !!window.bastion && !!document.querySelector('#extensionsBtn') && !document.querySelector('#extensionsBtn').hidden, 60000);
async function open(shell) {
  const button = await shell.$('#extensionsBtn');
  await button.evaluate((b) => b.click());
  await until(() => shell.$('.xg'));
  // Каталог пришёл с сервера, а не вшитый.
  await wait(3000);
}
const click = (shell, selector) => shell.$eval(selector, (b) => b.click());
const text = (shell, selector) => shell.$eval(selector, (b) => (b.hidden ? '' : b.textContent)).catch(() => '');
function screen(name) {
  const code = `Add-Type -AssemblyName System.Windows.Forms, System.Drawing; $r = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $b = [System.Drawing.Bitmap]::new($r.Width, $r.Height); [System.Drawing.Graphics]::FromImage($b).CopyFromScreen(0, 0, 0, 0, $b.Size); $b.Save('${path.join(out, name)}')`;
  spawnSync('powershell', ['-NoProfile', '-Command', code]);
}
/// Окошко расширения: открыть значком на панели.
async function popup(shell, name, title) {
  await shell.$eval(`#extensionActions [aria-label="${name}"]`, (b) => b.click());
  return until(async () => {
    for (const page of pages()) if (page.url().startsWith('chrome-extension://') && await page.title() === title) return page;
    return null;
  });
}

try {
  await start();
  let shell = await ui();
  if (!shell) throw new Error('интерфейс не открылся');
  await open(shell);
  const slugs = await shell.$$eval('.xg', (cards) => cards.map((card) => card.dataset.slug));
  need(slugs.length === 13, `в каталоге ${slugs.join(', ')}`);
  need(await shell.$eval('#xgNote', (note) => note.hidden), 'каталог скачан с GitHub');
  screen('1-каталог.png');
  for (const slug of slugs) {
    await click(shell, `[data-slug=${slug}] [data-act=xg-install]`);
    const done = await until(async () => await text(shell, `[data-slug=${slug}] [data-act=extension-open]`) === 'Открыть' && shell.$eval(`[data-slug=${slug}] [data-act=extension-open]`, (b) => !b.disabled), 40000);
    need(done, `${slug}: установлено одним нажатием`);
  }
  need(await shell.$$eval('#extensionActions button', (list) => list.length) === 13, 'тринадцать значков на панели');
  screen('2-установлены.png');

  // Искры рисуют под мышью и мешают считать, что лежит поверх страницы: проверяем первыми и выключаем.
  const spark = await popup(shell, 'Искры', 'Искры');
  need(spark, 'окошко искр открылось');
  await spark.evaluate(() => { document.querySelector('[data-kind=none]').click(); document.querySelector('[data-key=click]').click(); });
  await wait(500);
  await shell.evaluate(() => window.ipc.postMessage(JSON.stringify({ cmd: 'extension_popup_close' })));

  // ---------- на странице ----------
  await shell.evaluate((input) => window.ipc.postMessage(JSON.stringify({ cmd: 'new_tab', input })), SITE);
  const page = await find(() => !!document.querySelector('#v') && document.title === 'Озёра');
  await wait(2500);
  need(await page.evaluate(() => [...document.documentElement.children].filter((n) => n.nodeName === 'DIV').length) === 2, 'кот и снег на странице');
  screen('3-страница.png');
  // Мышь ловит только сам кот: ищем его у нижнего края видимой части страницы.
  const seen = await page.evaluate(() => {
    const y = innerHeight - 20;
    for (let x = 0; x < innerWidth; x += 8) if (document.elementFromPoint(x, y)?.parentNode === document.documentElement && document.elementFromPoint(x, y) !== document.body) return { x, y, bottom: screenY + y, screen: screen.availHeight };
    return null;
  });
  need(seen, `кот стоит на нижнем крае (${JSON.stringify(seen)})`);
  await page.screenshot({ path: path.join(out, '3-страница-целиком.png') });
  need(await until(() => page.evaluate(() => getComputedStyle(document.documentElement).filter !== 'none'), 5000), 'ночь затемнила светлую страницу');
  await page.evaluate(() => { v.muted = true; return v.play(); });
  await page.keyboard.press('d');
  await page.keyboard.press('d');
  need(await until(() => page.evaluate(() => v.playbackRate === 1.5), 3000), 'видеопульт: D дважды — 1,5×');
  const box = await page.locator('#p').boundingBox();
  await page.mouse.move(box.x + 5, box.y + 14);
  await page.mouse.down();
  await page.mouse.move(box.x + 300, box.y + 14, { steps: 4 });
  await page.mouse.up();
  // Третий элемент поверх страницы (после кота и снега) — четыре цвета маркера.
  const at = await until(() => page.evaluate(() => {
    if ([...document.documentElement.children].filter((n) => n.nodeName === 'DIV').length < 3) return null;
    const r = document.getSelection().getRangeAt(0).getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.bottom + 30 };
  }), 3000);
  need(at, 'маркер предложил цвета');
  await wait(300);
  await page.screenshot({ path: path.join(out, '3-маркер.png') });
  await page.mouse.click(at.x - 52, at.y);
  need(await until(() => page.evaluate(() => [...CSS.highlights.values()].reduce((n, h) => n + h.size, 0) === 1), 3000), 'маркер выделил текст');
  await page.reload();
  need(await until(() => page.evaluate(() => [...CSS.highlights.values()].reduce((n, h) => n + h.size, 0) === 1), 8000), 'маркер вернул выделение после обновления страницы');

  // ---------- статья: читалка, черновик, карандаш ----------
  const layers = () => page.evaluate(() => [...document.documentElement.children].filter((n) => n.nodeName === 'DIV').length);
  const covered = () => page.evaluate(() => !!document.querySelector(':popover-open'));
  await page.goto(`${SITE}article`);
  await wait(1500);
  const reader = await popup(shell, 'Читалка', 'Читалка');
  need(reader, 'окошко читалки открылось');
  await reader.evaluate(() => document.querySelector('#go').click());
  need(await until(covered, 5000), 'читалка открылась из окошка');
  await wait(800);
  await page.screenshot({ path: path.join(out, '7-читалка.png') });
  // «Вслух» — вторая кнопка справа.
  const wide = await page.evaluate(() => innerWidth);
  await page.mouse.click(wide - 145, 26);
  need(await until(() => page.evaluate(() => speechSynthesis.speaking), 5000), `читалка читает вслух (голоса: ${await page.evaluate(() => speechSynthesis.getVoices().map((v) => v.lang).join(', '))})`);
  await page.screenshot({ path: path.join(out, '7-вслух.png') });
  await page.keyboard.press('Escape');
  need(await until(async () => !await covered(), 3000), 'читалка закрылась по Esc');
  await page.click('#t');
  await page.keyboard.type('Длинный отзыв про лёд и озёра');
  await wait(1200);
  await page.reload();
  await wait(1500);
  const before = await layers();
  await page.click('#t');
  need(await until(async () => await layers() === before + 1, 4000), 'черновик предложил вернуть текст');
  const field = await page.locator('#t').boundingBox();
  await page.mouse.click(field.x + 50, field.y + field.height + 25);
  need(await until(() => page.evaluate(() => document.querySelector('#t').value.includes('озёра')), 3000), 'черновик вернул текст');
  await page.keyboard.press('Alt+p');
  need(await until(async () => await layers() === before + 1, 4000), 'карандаш открылся по Alt+P');
  await page.mouse.move(200, 380);
  await page.mouse.down();
  await page.mouse.move(520, 430, { steps: 12 });
  await page.mouse.up();
  await page.screenshot({ path: path.join(out, '8-карандаш.png') });
  await page.keyboard.press('Escape');
  need(await until(async () => await layers() === before, 3000), 'карандаш убрал рисунок по Esc');
  const time = await popup(shell, 'Время', 'Время');
  need(await until(() => time.evaluate(() => [...document.querySelectorAll('.site span')].some((n) => n.textContent === 'localhost')), 15000), 'время посчитано');
  await shell.evaluate(() => window.ipc.postMessage(JSON.stringify({ cmd: 'extension_popup_close' })));
  await wait(500);

  // ---------- окошки ----------
  const cat = await popup(shell, 'Кот', 'Кот');
  need(cat, 'окошко кота открылось');
  await wait(1200);
  screen('4-кот.png');
  await cat.evaluate(() => document.querySelector('[data-coat=siamese]').click());
  await wait(500);
  await shell.evaluate(() => window.ipc.postMessage(JSON.stringify({ cmd: 'extension_popup_close' })));
  await wait(500);
  const focus = await popup(shell, 'Фокус', 'Фокус');
  need(focus, 'окошко фокуса открылось');
  await focus.evaluate(() => {
    document.querySelector('#site').value = 'localhost';
    document.querySelector('#add button').click();
  });
  await wait(500);
  await focus.evaluate(() => document.querySelector('#go').click());
  need(await until(() => page.evaluate(() => !!document.querySelector(':popover-open')), 5000), 'фокус закрыл сайт из списка');
  await wait(800);
  screen('5-фокус.png');
  await focus.evaluate(() => document.querySelector('#go').click());
  need(await until(() => page.evaluate(() => !document.querySelector(':popover-open')), 5000), 'фокус закончен — сайт снова открыт');
  await wait(1000);
  await stop();

  // ---------- новая версия в каталоге ----------
  await start({ BASTION_EXTENSIONS_URL: 'http://127.0.0.1:8013' });
  shell = await ui();
  await open(shell);
  need(await until(async () => await text(shell, '[data-slug=cat] [data-act=xg-install]') === 'Обновить'), 'после перезапуска всё на месте, у кота есть обновление');
  screen('6-обновление.png');
  await click(shell, '[data-slug=cat] [data-act=xg-install]');
  need(await until(async () => (await text(shell, '[data-slug=cat] .xg-end small')) === 'Версия 9.0.0'), 'кот обновлён');
  const updated = await popup(shell, 'Кот', 'Кот');
  need(await until(() => updated.evaluate(() => document.querySelector('[data-coat=siamese]').getAttribute('aria-pressed') === 'true'), 5000), 'настройки кота пережили обновление');
  await shell.evaluate(() => window.ipc.postMessage(JSON.stringify({ cmd: 'extension_popup_close' })));

  // ---------- удаление ----------
  await click(shell, '[data-slug=sky] [data-act=xg-remove]');
  await click(shell, '[data-slug=sky] [data-act=xg-remove]');
  need(await until(async () => await text(shell, '[data-slug=sky] [data-act=xg-install]') === 'Установить'), 'атмосфера удалена со второго нажатия');
  await wait(2000);
  need(fs.readdirSync(path.join(profile, 'extension-store/bastion')).length === 12, 'файлы удалённого расширения стёрты');
  await stop();
} catch (error) {
  failed++;
  console.log(`::error::${error.stack}`);
  screen('ошибка.png');
  if (app) spawnSync('taskkill', ['/pid', String(app.pid), '/t', '/f']);
}
process.exit(failed ? 1 : 0);
