// Щит на настоящих сайтах: каждый сайт открывается трижды в Chrome (движок тот же, что у
// Bastion на Windows): без щита, со щитом «только замечать» рядом с независимым свидетелем
// (truth.js) и с «Максимумом». Итог — строка JSON на сайт, разбирает report.js.
// node crawl.js <папка для итогов> [доля/долей] [сайт…]; нужен playwright-core и Chrome.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright-core');

const root = path.join(__dirname, '../..');
const [out, share = '0/1', ...only] = process.argv.slice(2);
const [part, parts] = share.split('/').map(Number);
const sites = only.length ? only : fs.readFileSync(path.join(__dirname, 'sites.txt'), 'utf8').split('\n')
  .map((s) => s.trim()).filter((s) => s && !s.startsWith('#')).filter((_, i) => i % parts === part);
fs.mkdirSync(out, { recursive: true });

// Списки щита берём из src/tabs/shield.rs, чтобы проверять ровно их.
const rust = fs.readFileSync(path.join(root, 'src/tabs/shield.rs'), 'utf8');
const list = (name) => {
  const from = rust.indexOf(`const ${name}:`);
  const body = rust.slice(rust.indexOf('= &[', from) + 3, rust.indexOf('\n];', from) + 2);
  const json = body.match(/"(?:[^"\\]|\\.)*"|\/\/.*|[^"/]+|\//g).map((t) => (t[0] === '"' ? t : t.startsWith('//') ? '' : t.replace(/[&\s]/g, '').replace(/\(/g, '[').replace(/\)/g, ']'))).join('');
  return JSON.parse(json.replace(/,+\]/g, ']'));
};
const lists = { zones: list('ZONES'), gpus: list('GPUS'), skip: list('SKIP'), recorders: list('RECORDERS') };
const code = fs.readFileSync(path.join(root, 'src/tabs/shield.js'), 'utf8');
const shield = (channel, extra) => code.replace('__CONFIG__', () => JSON.stringify({
  seed: 20261226, channel, tz: '', lang: '', canvas: 'default', audio: 'default', device: 'default', rtc: false, stay: false, deaf: false, replay: false, voices: false, gpc: true, traits: true, window: true, trail: -1, origin: true, prompts: true, edge: false, relay: 'r-event', sites: [], ...lists, ...extra,
}));
const truth = fs.readFileSync(path.join(__dirname, 'truth.js'), 'utf8');
const relay = (event, fn) => `document.addEventListener('${event}', (e) => { try { ${fn}(String(e.detail)); } catch {} });`;

// Приметы программ записи в самих скриптах: находят и те, что лежат на чужом адресе.
const MARKS = [
  ['rrweb', /takeFullSnapshot|rrweb|maskInputOptions/], ['webvisor', /webvisor/i], ['clarity', /clarity\.ms/], ['hotjar', /hotjar/i],
  ['fullstory', /fullstory|_fs_namespace/i], ['logrocket', /LogRocket|lr-in(gest|take)/], ['mouseflow', /mouseflow/i], ['smartlook', /smartlook/i],
  ['contentsquare', /contentsquare|_uxa\b/i], ['quantum', /quantummetric/i], ['glassbox', /glassbox/i], ['decibel', /decibelinsight/i],
  ['datadog-replay', /sessionReplaySampleRate|startSessionReplayRecording/], ['sentry-replay', /replaysSessionSampleRate|replayIntegration/],
  ['posthog', /posthog/i], ['heap', /heapanalytics|heap-api/], ['dynatrace', /dynatrace|ruxitagent/i], ['pendo', /pendo\.io/],
  ['mixpanel-replay', /record_sessions_percent/], ['amplitude-replay', /sessionReplay|session-replay/], ['forter', /forter/i], ['tealeaf', /tealeaf|TLT\./], ['medallia', /medallia|kampyle/i],
  ['newrelic-replay', /session_replay/], ['vwo', /visualwebsiteoptimizer/], ['fingerprintjs', /fpjscdn|fingerprintjs|fpcdn\.io/i],
];
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
const strip = (u) => u.split(/[?#]/)[0].slice(0, 160);

async function visit(browser, site, mode) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, locale: 'ru-RU', timezoneId: 'Europe/Moscow', ignoreHTTPSErrors: true });
  const r = { status: 0, url: '', title: '', text: 0, nodes: 0, errors: [], noted: [], facts: [], scripts: {}, marks: {}, posts: {} };
  const add = (to) => ({ frame }, text) => {
    if (to.length > 9000) return;
    try { to.push([hostOf(frame.url()), frame.parentFrame() ? 1 : 0, JSON.parse(text)]); } catch { /* не наше */ }
  };
  try {
    if (mode === 'watch') {
      await ctx.exposeBinding('__truth', add(r.facts));
      await ctx.addInitScript(relay('t-event', '__truth') + truth.replace('__TRUTH__', 't-event'));
    }
    if (mode !== 'plain') {
      await ctx.exposeBinding('__shield', add(r.noted));
      await ctx.addInitScript(relay('s-event', '__shield') + shield('s-event', mode === 'max' ? { tz: 'UTC', canvas: 'noise', audio: 'noise', device: 'common', rtc: true, stay: true, replay: true, voices: true, trail: 7 } : {}));
    }
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    page.on('pageerror', (e) => { if (r.errors.length < 40) r.errors.push(String(e.stack || e).slice(0, 400)); });
    if (mode === 'watch') {
      page.on('response', async (res) => {
        const q = res.request();
        if (q.resourceType() !== 'script') return;
        const u = strip(res.url());
        r.scripts[u] = res.status();
        const body = await res.text().catch(() => '');
        const hits = MARKS.filter(([, re]) => re.test(body)).map(([n]) => n);
        if (hits.length) r.marks[u] = hits;
      });
      page.on('requestfailed', (q) => { if (q.resourceType() === 'script') r.scripts[strip(q.url())] = 0; });
      page.on('request', (q) => {
        if (q.method() !== 'POST') return;
        const p = (r.posts[strip(q.url())] ||= [0, 0]);
        p[0]++; p[1] += (q.postDataBuffer() || []).length;
      });
    }
    const res = await page.goto(/^https?:/.test(site) ? site : `https://${site}`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch((e) => { r.fail = String(e).slice(0, 160); });
    r.status = res ? res.status() : 0;
    await page.waitForTimeout(5000);
    // Движения человека: многие программы записи просыпаются от первого из них.
    for (let i = 0; i < 12; i++) await page.mouse.move(200 + i * 60, 300 + (i % 4) * 40).catch(() => {});
    await page.mouse.wheel(0, 900).catch(() => {});
    await page.keyboard.press('Shift').catch(() => {});
    await page.waitForTimeout(5000);
    Object.assign(r, await Promise.race([
      page.evaluate(() => ({ url: location.href.slice(0, 200), title: document.title.slice(0, 100), text: (document.body ? document.body.innerText : '').length, nodes: document.querySelectorAll('*').length })),
      new Promise((ok) => setTimeout(() => ok({ hung: true }), 8000)),
    ]).catch((e) => ({ gone: String(e).slice(0, 120) })));
    if (process.env.SHOTS) await page.screenshot({ path: path.join(out, `${site.replace(/\W+/g, '_')}-${mode}.jpg`), type: 'jpeg', quality: 40, timeout: 8000 }).catch(() => {});
  } catch (e) { r.fail = String(e).slice(0, 200); }
  await Promise.race([ctx.close().catch(() => {}), new Promise((ok) => setTimeout(ok, 10000))]);
  return r;
}

(async () => {
  const browser = await chromium.launch({ channel: process.env.CHROME ? undefined : 'chrome', executablePath: process.env.CHROME || undefined, headless: !!process.env.HEADLESS, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-blink-features=AutomationControlled'] });
  const file = fs.createWriteStream(path.join(out, `sites-${part}.jsonl`));
  const queue = [...sites];
  await Promise.all(Array.from({ length: 3 }, async () => {
    for (let site; (site = queue.shift());) {
      const row = { site };
      for (const mode of ['plain', 'watch', 'max']) {
        row[mode] = await Promise.race([visit(browser, site, mode), new Promise((ok) => setTimeout(() => ok({ fail: 'долго', errors: [], noted: [], facts: [], scripts: {}, marks: {}, posts: {} }), 90000))]);
      }
      file.write(`${JSON.stringify(row)}\n`);
      console.log(site, row.watch.status, row.watch.fail || '', `замечено ${row.watch.noted.length}`);
    }
  }));
  await new Promise((ok) => file.end(ok));
  await Promise.race([browser.close(), new Promise((ok) => setTimeout(ok, 10000))]);
  process.exit(0);
})();
