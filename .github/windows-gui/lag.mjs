// Один тяжёлый сайт не должен тормозить остальной Bastion (отладочная сборка с DevTools-портом).
// lag.mjs <bastion.exe> <папка> [measure] — с measure только замер, без проверки.
import { chromium } from 'playwright-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const exe = path.resolve(process.argv[2]);
const out = path.resolve(process.argv[3]);
const measure = process.argv[4] === 'measure';
const PORT = 9333;
const ROUNDS = 5;
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(test, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(test).catch(() => null);
    if (value || Date.now() > end) return value;
    await wait(100);
  }
}

// heavy.localhost — тяжёлый сайт, calm.localhost — обычный. /hang не отвечает никогда.
http.createServer((request, response) => {
  if (request.url.startsWith('/hang')) return;
  response.writeHead(200, { 'content-type': 'text/html', 'cache-control': 'no-store' });
  response.end(request.url.startsWith('/r') ? 'ok' : `<!doctype html><html lang="ru"><meta charset="utf-8"><title>${request.url}</title><h1>${request.url}</h1>`);
}).listen(8012);

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
/// Своя память Bastion и всех процессов движка, МБ.
const memory = (pid) => +spawnSync('powershell', ['-NoProfile', '-Command', `$all = Get-CimInstance Win32_Process; $ids = @(${pid}); do { $n = $ids.Count; $ids = @($ids + ($all | Where-Object { $ids -contains $_.ParentProcessId }).ProcessId | Where-Object { $_ } | Select-Object -Unique) } while ($ids.Count -gt $n); [math]::Round((Get-Process -Id $ids -ErrorAction SilentlyContinue | Measure-Object PrivateMemorySize64 -Sum).Sum / 1MB)`], { encoding: 'utf8' }).stdout;
const pages = (browser) => browser.contexts().flatMap((context) => context.pages());

async function run(name, settings) {
  const profile = path.join(out, `profile-${name}`);
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ onboarded: true, check_updates: false, adblock_updates: false, discord: false, start_maximized: true, live_tabs: 0, sleep_minutes: 0, ...settings }));
  const app = spawn(exe, [], { env: { ...process.env, BASTION_PROFILE: profile, BASTION_CDP_PORT: String(PORT), BASTION_NO_STATS: '1' }, stdio: ['ignore', 'inherit', 'inherit'] });
  const browser = await until(() => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`), 60000);
  if (!browser) throw new Error('Bastion не открыл DevTools-порт');
  const result = {};
  try {
    const find = (test, arg) => until(async () => {
      for (const page of pages(browser)) if (await page.evaluate(test, arg).catch(() => false)) return page;
      return null;
    }, 60000);
    const shell = await find(() => !!window.bastion && !!document.querySelector('#tablist .tab'));
    const ids = () => shell.$$eval('#tablist .tab:not(.out)', (tabs) => tabs.map((tab) => +tab.dataset.id));
    const open = async (url) => {
      const before = await ids();
      await shell.evaluate((input) => window.ipc.postMessage(JSON.stringify({ cmd: 'new_tab', input })), url);
      const page = await find((u) => location.href === u && document.readyState === 'complete', url);
      const id = (await ids()).find((x) => !before.includes(x));
      return { page, id };
    };
    const calm = await open('http://calm.localhost:8012/calm');
    const twin = await open('http://heavy.localhost:8012/twin');
    const heavy = await open('http://heavy.localhost:8012/heavy');
    await wait(12000); // списки блокировщика и запуск движка
    // Переключить вкладку: от щелчка до отметки в панели — весь путь через главный поток Bastion.
    const toggle = (id) => shell.evaluate((id) => new Promise((done) => {
      const from = performance.now();
      window.ipc.postMessage(JSON.stringify({ cmd: 'activate_tab', id }));
      const look = () => (document.querySelector(`.tab[data-id="${id}"]`).classList.contains('on') || performance.now() - from > 15000 ? done(performance.now() - from) : setTimeout(look, 1));
      look();
    }), id);
    const alive = async (page) => { const from = performance.now(); await page.evaluate('1'); return performance.now() - from; };
    const load = (page) => page.evaluate(async () => { const from = performance.now(); await (await fetch(`/r?${Math.random()}`)).text(); return performance.now() - from; });
    const probe = async () => {
      const [same, other] = await Promise.all([alive(twin.page), alive(calm.page)]);
      const fetched = await load(calm.page);
      const a = await toggle(calm.id);
      const b = await toggle(heavy.id);
      return { same, other, fetched, toggle: Math.max(a, b) };
    };
    const scenes = {
      'тихо': async () => {},
      // Скрипт сайта занял свою страницу на 3 секунды.
      'скрипт': () => heavy.page.evaluate(() => { setTimeout(() => { const from = performance.now(); while (performance.now() - from < 3000); }, 0); }),
      // Сайт сыплет запросами: по 40 сразу, пока не пройдёт 3 секунды.
      'запросы': () => heavy.page.evaluate(() => {
        window.sent = 0;
        const end = performance.now() + 3000;
        for (let i = 0; i < 40; i++) (async () => { while (performance.now() < end) { window.sent++; await fetch(`/r?${Math.random()}`).catch(() => {}); } })();
      }),
      // Сайт ждёт ответов, которых нет.
      'ждёт': () => heavy.page.evaluate(() => { for (let i = 0; i < 60; i++) new Image().src = `http://h${i % 10}.localhost:8012/hang?${Math.random()}`; }),
    };
    for (const [scene, begin] of Object.entries(scenes)) {
      const list = [];
      for (let i = 0; i < ROUNDS; i++) {
        await begin();
        await wait(200);
        list.push(await probe());
        if (scene === 'скрипт' || scene === 'запросы') await wait(3500);
      }
      result[scene] = Object.fromEntries(Object.keys(list[0]).map((key) => [key, `${median(list.map((x) => x[key])).toFixed(0)} (до ${Math.max(...list.map((x) => x[key])).toFixed(0)})`]));
      if (scene === 'запросы') result[scene].sent = await heavy.page.evaluate('window.sent');
      result[scene].worst = Math.max(...list.map((x) => x.same));
    }
    const before = memory(app.pid);
    for (let i = 0; i < 4; i++) await open(`http://heavy.localhost:8012/more${i}`);
    await wait(5000);
    console.log(`::notice::${name} | ещё 4 вкладки того же сайта: ${before} → ${memory(app.pid)} МБ`);
  } finally {
    await browser.close().catch(() => {});
    spawnSync('taskkill', ['/pid', String(app.pid), '/t', '/f']);
    await wait(2000);
  }
  for (const [scene, row] of Object.entries(result)) console.log(`::notice::${name} | ${scene}: тот же сайт ${row.same}, другой сайт ${row.other}, запрос ${row.fetched}, переключение ${row.toggle} мс${row.sent ? `, запросов ${row.sent}` : ''}`);
  return result;
}

const plain = await run('обычно', {});
if (measure) await run('без блокировки и защиты', { adblock: false, shield: false });
if (!measure && plain['скрипт'].worst > 1000) {
  console.log('::error::вкладка того же сайта встала вместе с занятой');
  process.exit(1);
}
process.exit(0);
