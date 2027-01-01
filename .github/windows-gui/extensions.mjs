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
// Макеты чужих сайтов: выдача Bing и видео на YouTube с той разметкой, на которую смотрят расширения.
const BING = `<!doctype html><html lang="ru"><meta charset="utf-8"><title>озёра</title><ol id="b_results">${['spam.example', 'lakes.example'].map((h) => `<li class="b_algo"><h2><a href="https://${h}/1">${h}</a></h2><p>Про озёра</p></li>`).join('')}</ol></html>`;
const YOUTUBE = `<!doctype html><html lang="ru"><meta charset="utf-8"><title>Озёра - YouTube</title><ytd-app><ytd-watch-flexy video-id="dQw4w9WgXcQ" style="display:block"><ytd-watch-metadata style="display:block"><div id="top-row" style="display:flex"><div id="menu"><ytd-menu-renderer class="ytd-watch-metadata"><div id="top-level-buttons-computed" style="display:flex"><segmented-like-dislike-button-view-model><yt-smartimation><div style="display:flex"><like-button-view-model id="segmented-like-button"><button aria-pressed="false" class="yt-spec-button-shape-next yt-spec-button-shape-next--icon-leading" style="height:36px;min-width:90px"><div class="yt-spec-button-shape-next__button-text-content">12 тыс.</div></button></like-button-view-model><dislike-button-view-model id="segmented-dislike-button"><button aria-pressed="false" class="yt-spec-button-shape-next yt-spec-button-shape-next--icon-button" style="height:36px;min-width:60px"><div class="yt-spec-button-shape-next__icon">-</div></button></dislike-button-view-model></div></yt-smartimation></segmented-like-dislike-button-view-model></div></ytd-menu-renderer></div></div></ytd-watch-metadata></ytd-watch-flexy></ytd-app></html>`;
const video = fs.readFileSync(path.join(repo, '.github/windows-gui/island.webm'));
http.createServer((request, response) => {
  if (request.url !== '/v.webm') { response.writeHead(200, { 'content-type': 'text/html' }); response.end(PAGE); return; }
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
  // Playwright уводит загрузки в свою временную папку, а проверить нужно путь Bastion.
  await (await browser.newBrowserCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'default' });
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
  need(slugs.length === 11, `в каталоге ${slugs.join(', ')}`);
  need(await shell.$eval('#xgNote', (note) => note.hidden), 'каталог скачан с GitHub');
  screen('1-каталог.png');
  for (const slug of slugs) {
    await click(shell, `[data-slug=${slug}] [data-act=xg-install]`);
    const done = await until(async () => await text(shell, `[data-slug=${slug}] [data-act=extension-open]`) === 'Открыть' && shell.$eval(`[data-slug=${slug}] [data-act=extension-open]`, (b) => !b.disabled), 40000);
    need(done, `${slug}: установлено одним нажатием`);
  }
  need(await shell.$$eval('#extensionActions button', (list) => list.length) === 11, 'одиннадцать значков на панели');
  screen('2-установлены.png');

  // ---------- на странице ----------
  await shell.evaluate((input) => window.ipc.postMessage(JSON.stringify({ cmd: 'new_tab', input })), SITE);
  const page = await find(() => !!document.querySelector('#v') && document.title === 'Озёра');
  await wait(2500);
  const close = async () => {
    await shell.evaluate(() => window.ipc.postMessage(JSON.stringify({ cmd: 'extension_popup_close' })));
    await wait(500);
  };
  const light = () => page.evaluate(() => Number(/\d+/.exec(getComputedStyle(document.body).backgroundColor)[0]));
  need(await until(async () => await light() < 80, 8000), 'тёмная тема затемнила страницу');

  // ---------- переделанные популярные ----------
  const hints = () => page.evaluate(() => document.querySelectorAll('.vimiumHintMarker').length);
  await page.mouse.click(300, 20);
  await page.keyboard.press('Shift+Slash');
  need(await until(() => page.frames().some((f) => f.url().endsWith('/pages/help_dialog_page.html')), 5000), 'клавиши: ? показывает справку');
  await wait(800);
  await page.screenshot({ path: path.join(out, '3-клавиши.png') });
  await page.keyboard.press('Escape');
  const keys = await popup(shell, 'Клавиши', 'Клавиши');
  need(await until(() => keys.evaluate(() => document.querySelector('#host').textContent === 'localhost:8012')), 'клавиши: окошко знает сайт');
  await keys.evaluate(() => document.querySelector('#this').click());
  await wait(800);
  await close();
  await page.reload();
  await wait(1500);
  await page.keyboard.press('f');
  await wait(700);
  need(await hints() === 0, 'клавиши выключены на этом сайте');

  const dark = await popup(shell, 'Тёмная тема', 'Тёмная тема');
  need(await until(() => dark.evaluate(() => document.querySelector('#host').textContent === 'localhost:8012')), 'тёмная тема: окошко знает сайт');
  await wait(800);
  screen('7-тёмная.png');
  await dark.evaluate(() => document.querySelector('#this').click());
  need(await until(async () => await light() > 200, 8000), 'тёмная тема: сайт выключен из окошка');
  await close();

  const save = await popup(shell, 'Страница в файл', 'Страница в файл');
  await wait(500);
  const began = Date.now() - 2000;
  await save.evaluate(() => document.querySelector('#page').click());
  const state = () => save.evaluate(() => document.querySelector('#text').textContent);
  await until(async () => /Готово|Не получилось/.test(await state()), 30000);
  screen('8-страница-в-файл.png');
  const downloads = path.join(process.env.USERPROFILE, 'Downloads');
  const files = () => fs.readdirSync(downloads).filter((n) => /\.html$/.test(n) && fs.statSync(path.join(downloads, n)).mtimeMs > began);
  const file = await until(() => files()[0], 10000);
  need(file && /Вода поглощает/.test(fs.readFileSync(path.join(downloads, file), 'utf8')), `страница сохранена в файл (${await state()}; ${file})`);
  await wait(1000);
  await save.evaluate(() => document.querySelector('#page').click());
  need(await until(() => files().length === 2, 15000), `страница сохранена второй раз (${files().join('; ')})`);
  await close();

  // У «Стилей» окошко без своего заголовка: ищем по адресу.
  await shell.$eval('#extensionActions [aria-label="Стили"]', (b) => b.click());
  const styles = await until(() => pages().find((p) => /^chrome-extension:.*\/popup\.html/.test(p.url()) && /localhost/.test(p.url()) === false && p !== save && p !== dark && p !== keys));
  need(await until(() => styles.evaluate(() => /localhost/.test(document.body.innerText))), 'стили: окошко знает сайт');
  const saved = await styles.evaluate((url) => API.styles.save({ name: 'Проба', enabled: true, sections: [{ code: 'h1{letter-spacing:7px!important}', urlPrefixes: [url] }] }).then((s) => s.id), SITE).catch(String);
  need(await until(() => page.evaluate(() => getComputedStyle(document.querySelector('h1')).letterSpacing === '7px'), 5000), `стили: свой стиль сработал (${saved})`);
  await wait(500);
  screen('9-стили.png');
  await styles.evaluate(() => document.querySelector('#find-styles-btn').click());
  await wait(6000);
  screen('9-стили-поиск.png');
  console.log('поиск тем:', (await styles.evaluate(() => document.body.innerText).catch(String)).replace(/\s+/g, ' ').slice(0, 300));
  await close();

  await page.route(/^https:\/\/www\.bing\.com\//, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: BING }));
  await page.goto('https://www.bing.com/search?q=1');
  const found = () => page.evaluate(() => [...document.querySelectorAll('.b_algo')].map((n) => n.checkVisibility()).join());
  await page.hover('.b_algo');
  await page.locator('.b_algo .ub-button').first().click({ timeout: 8000 });
  await wait(1200);
  await page.screenshot({ path: path.join(out, '10-поиск.png') });
  await page.keyboard.press('Enter');
  need(await until(async () => await found() === 'false,true', 5000), `чистый поиск убрал сайт (${await found()})`);

  await page.route(/^https:\/\/www\.youtube\.com\//, (route) => route.fulfill({ contentType: 'text/html; charset=utf-8', body: YOUTUBE }));
  await page.goto('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
  // Число приходит с настоящего returnyoutubedislikeapi.com.
  const count = () => page.evaluate(() => document.querySelector('#segmented-dislike-button').innerText);
  need(await until(async () => /\d/.test(await count()), 15000), `дизлайки: ${(await count()).trim()}`);
  need(await page.$('#ryd-bar'), 'дизлайки: полоска под кнопками');
  await page.screenshot({ path: path.join(out, '11-дизлайки.png') });
  await page.unroute(/^https:\/\/www\.youtube\.com\//);
  await page.goto(SITE);
  await wait(2500);

  // ---------- свои ----------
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
  need(fs.readdirSync(path.join(profile, 'extension-store/bastion')).length === 10, 'файлы удалённого расширения стёрты');
  await stop();
} catch (error) {
  failed++;
  console.log(`::error::${error.stack}`);
  screen('ошибка.png');
  if (app) spawnSync('taskkill', ['/pid', String(app.pid), '/t', '/f']);
}
process.exit(failed ? 1 : 0);
