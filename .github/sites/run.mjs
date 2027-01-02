// Одни и те же сайты в настоящем Bastion (отладочная сборка с DevTools-портом) и в обычном
// Edge рядом. run.mjs <bastion.exe> <папка> <группа> [режимы] [только]
//
// Группа — groups/<имя>.mjs: export default [{ name, url, wait?, steps? }]. steps(t) —
// что сделать на сайте; помощники — в `tools` ниже. Всё, что steps вернёт или запишет через
// t.note, попадает в итог и сравнивается глазами между режимами.
// Режимы: default — настройки по умолчанию, off — без блокировки и защиты, max — строгая
// защита, edge — обычный Edge. Есть баг в default, нет в off — виноваты списки или защита;
// есть и в off — сам браузер; есть и в edge — сайт или машина GitHub.
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const exe = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3]);
const [, , , , group, modes = 'default,edge', only = ''] = process.argv;
if (!/^[\w-]+$/.test(group)) throw new Error('странное имя группы');
fs.mkdirSync(out, { recursive: true });
const here = path.dirname(process.argv[1]);
const sites = (await import(pathToFileURL(path.join(here, 'groups', `${group}.mjs`)).href)).default
  .filter((site) => site.name.includes(only));

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const limit = (promise, ms, what) => {
  let timer;
  return Promise.race([promise, new Promise((_, no) => { timer = setTimeout(() => no(new Error(`долго: ${what}`)), ms); })]).finally(() => clearTimeout(timer));
};
async function until(test, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(test).catch(() => null);
    if (value || Date.now() > end) return value;
    await wait(200);
  }
}

const BASE = { onboarded: true, check_updates: false, adblock_updates: false, discord: false, usage_stats: false, crash_reports: false, start_maximized: true, live_tabs: 0, sleep_minutes: 0, restore_tabs: false };
const MODES = {
  default: {},
  off: { adblock: false, shield: false, strip_tracking: false, sponsor: false },
  max: { shield_beacons: true, shield_fonts: true, shield_canvas: 'noise', shield_audio: 'noise', shield_device: 'common', shield_voices: true, shield_webrtc: true, shield_stay: true, shield_deaf: true, shield_replay: true },
};
const PORT = { default: 9333, off: 9334, max: 9335, edge: 9336 };

/// Что видно на странице: по этому сравниваются режимы.
const look = () => {
  const seen = (e) => { const r = e.getBoundingClientRect(); const s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05; };
  const root = document.scrollingElement || document.documentElement;
  const locked = [document.documentElement, document.body].filter(Boolean).some((e) => getComputedStyle(e).overflowY === 'hidden') && root.scrollHeight > innerHeight + 200;
  const top = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  let cover = null;
  for (let e = top; e && e !== document.body; e = e.parentElement) {
    const r = e.getBoundingClientRect();
    if (getComputedStyle(e).position === 'fixed' && r.width > innerWidth * 0.9 && r.height > innerHeight * 0.9) { cover = `${e.tagName}.${String(e.className).slice(0, 80)}#${e.id}: ${(e.innerText || '').slice(0, 80)}`; break; }
  }
  const images = [...document.images].filter(seen);
  return {
    url: location.href.slice(0, 200), title: document.title.slice(0, 100), text: (document.body?.innerText || '').length, nodes: document.querySelectorAll('*').length,
    height: root.scrollHeight, view: `${innerWidth}x${innerHeight}`, wide: root.scrollWidth - innerWidth, locked, cover,
    images: images.length, broken: images.filter((i) => i.complete && !i.naturalWidth && i.currentSrc && !i.currentSrc.startsWith('data:')).map((i) => i.currentSrc.slice(0, 120)).slice(0, 5),
    links: [...document.links].filter(seen).length, buttons: [...document.querySelectorAll('button,[role=button]')].filter(seen).length, inputs: [...document.querySelectorAll('input,textarea')].filter(seen).length,
    frames: [...document.querySelectorAll('iframe')].filter(seen).map((f) => (f.src || '').split('?')[0].slice(0, 100)).slice(0, 8),
    videos: [...document.querySelectorAll('video')].map((v) => ({ ready: v.readyState, paused: v.paused, time: Math.round(v.currentTime * 10) / 10, error: v.error?.code })).slice(0, 3),
  };
};

const result = {};
async function run(mode) {
  const port = PORT[mode];
  const profile = path.join(out, `profile-${mode}`);
  fs.mkdirSync(profile, { recursive: true });
  const log = fs.openSync(path.join(out, `${mode}.log`), 'w');
  const edge = mode === 'edge';
  let app;
  if (edge) {
    app = spawn('C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--start-maximized', '--disable-backgrounding-occluded-windows', '--force-dark-mode', 'about:blank'], { stdio: ['ignore', log, log] });
  } else {
    fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ ...BASE, ...MODES[mode] }));
    app = spawn(exe, [], { env: { ...process.env, BASTION_PROFILE: profile, BASTION_CDP_PORT: String(port), BASTION_NO_STATS: '1' }, stdio: ['ignore', log, log] });
  }
  const connect = async () => {
    const browser = await until(() => chromium.connectOverCDP(`http://127.0.0.1:${port}`), 60000);
    if (!browser) throw new Error(`${mode}: нет DevTools-порта`);
    return browser;
  };
  let browser = await connect();
  const downloads = async () => { if (!edge) await (await browser.newBrowserCDPSession()).send('Browser.setDownloadBehavior', { behavior: 'default' }).catch(() => {}); };
  await downloads();
  const pages = () => browser.contexts().flatMap((context) => context.pages());
  const find = (test, arg, ms = 45000) => until(async () => {
    for (const page of pages()) if (await limit(page.evaluate(test, arg), 5000, 'find').catch(() => false)) return page;
    return null;
  }, ms);
  const isShell = () => !!window.bastion && !!document.querySelector('#tablist .tab');
  let shell = edge ? null : await find(isShell, null, 60000);
  if (!edge && !shell) throw new Error(`${mode}: панель Bastion не нашлась`);
  const ipc = (message) => shell.evaluate((m) => window.ipc.postMessage(JSON.stringify(m)), message);
  const tabs = () => shell.$$eval('#tablist .tab:not(.out)', (list) => list.map((tab) => ({ id: +tab.dataset.id, on: tab.classList.contains('on'), text: tab.innerText.trim().slice(0, 80) })));
  // Правила блокировщика собираются после запуска: сайты без них ничего не проверяют.
  if (!edge) await wait(15000);

  async function open(url) {
    if (edge) { const page = await browser.contexts()[0].newPage(); page.goto(url, { waitUntil: 'commit', timeout: 40000 }).catch(() => {}); return { page }; }
    const before = (await tabs()).map((t) => t.id);
    const mark = `http://127.0.0.1:9/${Math.random()}`;
    // Сначала пустая вкладка с меткой, потом сам сайт: так видны и первые запросы страницы.
    await ipc({ cmd: 'new_tab', input: 'about:blank#' + mark.slice(20) });
    let page = await until(() => pages().find((p) => p.url().includes(mark.slice(20))), 8000);
    const id = (await until(async () => (await tabs()).map((t) => t.id).filter((i) => !before.includes(i)), 8000))?.[0];
    if (page) page.goto(url, { waitUntil: 'commit', timeout: 40000 }).catch(() => {});
    else {
      await ipc({ cmd: 'new_tab', input: url });
      page = await until(() => pages().find((p) => p.url().startsWith(new URL(url).origin)), 30000);
    }
    return { page, id };
  }
  async function visit(site) {
    const row = { console: [], errors: [], failed: {}, statuses: {}, notes: [] };
    const from = Date.now();
    const { page, id } = await open(site.url);
    if (!page) { row.fail = 'вкладка не открылась'; return row; }
    page.on('console', (m) => { if (m.type() === 'error' && row.console.length < 25) row.console.push(m.text().slice(0, 300)); });
    page.on('pageerror', (e) => { if (row.errors.length < 25) row.errors.push(String(e.stack || e).slice(0, 500)); });
    page.on('requestfailed', (q) => { const key = `${q.failure()?.errorText} ${q.resourceType()} ${q.url().split('?')[0].slice(0, 140)}`; if (Object.keys(row.failed).length < 80) row.failed[key] = (row.failed[key] || 0) + 1; });
    page.on('response', (r) => { if (r.status() >= 400 && Object.keys(row.statuses).length < 40) row.statuses[`${r.status()} ${r.request().resourceType()} ${r.url().split('?')[0].slice(0, 140)}`] = 1; });
    let shots = 0;
    const shot = (target, name) => limit(target.screenshot({ path: path.join(out, `${site.name}-${mode}${name ? `-${name}` : ''}.jpg`), type: 'jpeg', quality: 55, timeout: 12000 }), 15000, 'снимок').catch((e) => row.notes.push(`снимок: ${String(e).slice(0, 120)}`));
    await limit(page.waitForLoadState('domcontentloaded', { timeout: 35000 }), 36000, 'загрузка').catch((e) => { row.slow = String(e).slice(0, 120); });
    row.dom = Date.now() - from;
    await wait(site.wait ?? 6000);
    row.look = await limit(page.evaluate(look), 10000, 'look').catch((e) => ({ gone: String(e).slice(0, 200) }));
    await shot(page);
    if (site.steps) {
      const t = {
        page, mode, edge, shell, id, wait, until, look: () => page.evaluate(look),
        note: (...what) => row.notes.push(what.map((w) => (typeof w === 'string' ? w : JSON.stringify(w))).join(' ')),
        shot: (name = String(++shots), target = page) => shot(target, name),
        ipc, tabs, pages,
        /// Все открытые адреса, и те всплывающие окна, которых Playwright не видит.
        targets: async () => (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).map((x) => ({ type: x.type, url: x.url, title: x.title })),
        /// Весь экран вместе с панелью Bastion (его окно должно быть наверху).
        screen: (name) => { spawnSync('powershell', ['-NoProfile', '-Command', `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object Drawing.Bitmap $b.Width,$b.Height; [Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save('${path.join(out, `${site.name}-${mode}-${name}.jpg`)}',[Drawing.Imaging.ImageFormat]::Jpeg)`]); },
      };
      row.steps = await limit(Promise.resolve(site.steps(t)), site.limit ?? 60000, 'шаги').catch((e) => `ОШИБКА ${String(e.stack || e).slice(0, 400)}`);
    }
    if (edge) await limit(page.close(), 5000, 'закрытие').catch(() => {});
    else {
      // Всё, что сайт открыл сам, закрывается вместе с ним.
      for (const tab of (await tabs()).slice(1)) await ipc({ cmd: 'close_tab', id: tab.id });
      if (id === undefined) row.notes.push('номер вкладки не найден');
      await wait(700);
    }
    return row;
  }
  for (const site of sites) {
    const row = await limit(visit(site), 120000 + (site.limit ?? 60000), 'сайт').catch((e) => ({ fail: String(e).slice(0, 300) }));
    (result[site.name] ||= { url: site.url })[mode] = row;
    fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(result, null, 1));
    console.log(`${mode} ${site.name}: ${row.fail || `${row.look?.title} | текст ${row.look?.text} узлов ${row.look?.nodes} | ошибок ${row.errors?.length}`}${row.steps === undefined ? '' : ` | ${JSON.stringify(row.steps)}`}`);
    if (app.exitCode !== null) { console.log(`::error::${mode}: браузер закрылся на ${site.name}, код ${app.exitCode}`); break; }
    if (!browser.isConnected()) { browser = await connect(); await downloads(); if (!edge) shell = await find(isShell); }
  }
  await limit(browser.close(), 5000, 'конец').catch(() => {});
  spawnSync('taskkill', ['/pid', String(app.pid), '/t', '/f']);
  const own = path.join(profile, 'bastion.log');
  if (fs.existsSync(own)) fs.copyFileSync(own, path.join(out, `${mode}-bastion.log`));
  await wait(2000);
}
for (const mode of modes.split(',')) {
  if (!(mode in PORT)) throw new Error(`нет режима ${mode}`);
  await run(mode).catch((e) => console.log(`::error::${mode}: ${e.stack || e}`));
}

// Расхождения с Edge: что смотреть первым.
for (const [name, row] of Object.entries(result)) {
  for (const mode of ['default', 'off', 'max']) {
    const [a, b] = [row[mode]?.look, row.edge?.look];
    if (!row[mode] || !row.edge) continue;
    const odd = [];
    if (!a || !b || a.gone || b.gone) odd.push(`не сравнить (${row[mode].fail || a?.gone || ''} / ${row.edge.fail || b?.gone || ''})`);
    else {
      if (a.text < b.text * 0.6 && b.text > 300) odd.push(`текста ${a.text} против ${b.text}`);
      if (a.locked && !b.locked) odd.push('прокрутка заперта');
      if (a.cover && !b.cover) odd.push(`накрыто: ${a.cover}`);
      if (a.broken.length > b.broken.length) odd.push(`битые картинки: ${a.broken.join(' ')}`);
      if (a.wide > 20 && b.wide <= 20) odd.push(`шире окна на ${a.wide}`);
      if (a.buttons < b.buttons * 0.5 && b.buttons > 6) odd.push(`кнопок ${a.buttons} против ${b.buttons}`);
      const fresh = row[mode].errors.filter((e) => !row.edge.errors.some((x) => x.split('\n')[0] === e.split('\n')[0]));
      if (fresh.length) odd.push(`ошибки: ${[...new Set(fresh.map((e) => e.split('\n')[0]))].slice(0, 3).join(' | ')}`);
    }
    if (JSON.stringify(row[mode].steps) !== JSON.stringify(row.edge.steps)) odd.push(`шаги: ${JSON.stringify(row[mode].steps)} против ${JSON.stringify(row.edge.steps)}`);
    if (odd.length) console.log(`РАЗНИЦА ${mode} ${name}: ${odd.join('; ')}`);
  }
}
process.exit(0);
