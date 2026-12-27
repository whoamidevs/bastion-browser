// Обход популярных сайтов: какие запросы уходят со страниц, какие чужие куки ставятся и что
// скрипты узнают о компьютере. Сам по себе ничего не блокирует: нужен полный список телеметрии.
// С JUDGE (программа из judge/) каждый сайт открывается дважды: как есть и со списками
// Bastion, как их применяет браузер. Видно, что утекает мимо списков и не сломалась ли страница.
// Каждый сайт — главная, согласие с куками (иначе счётчики в Европе молчат), мышь и
// прокрутка, одна внутренняя страница и уход с неё: многое отправляется именно при уходе.
// node crawl.js <папка для итогов> [доля/долей] [сайт…]; нужен playwright-core и Chrome.
const fs = require('fs');
const path = require('path');
const dns = require('dns').promises;
const { spawn } = require('child_process');
const { chromium } = require('playwright-core');

const [out, share = '0/1', ...only] = process.argv.slice(2);
const [part, parts] = share.split('/').map(Number);
const read = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8').split('\n').filter((l) => !l.startsWith('#')).join(' ').split(/\s+/).filter(Boolean);
const all = [...new Set([...read('world.txt'), ...read('../site-check/sites.txt')])];
const sites = only.length ? only : all.filter((_, i) => i % parts === part);
fs.mkdirSync(out, { recursive: true });

const script = (f) => fs.readFileSync(path.join(__dirname, f), 'utf8').replaceAll('__TRUTH__', 't-event');
const relay = "document.addEventListener('t-event', (e) => { try { __truth(String(e.detail)); } catch {} });";
const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
// Сайт без поддомена: a.b.example.co.uk → example.co.uk.
const base = (host) => {
  const p = host.split('.');
  const n = p.length > 2 && p[p.length - 1].length === 2 && p[p.length - 2].length <= 3 ? 3 : 2;
  return p.slice(-n).join('.');
};
const AGREE = '^(accept|accept (all|cookies|all cookies|and continue|& continue|and close|& close)|i accept|agree|i agree|agree (and|&) (continue|close)|allow all( cookies)?|allow cookies|yes, i( a|’m|\'m).*|got it!?|ok|okay|continue|consent|принять( все.*| и закрыть)?|согласен|согласиться|соглашаюсь|хорошо|понятно|ок|да, верно|alle(s)? akzeptieren.*|akzeptieren.*|zustimmen.*|einverstanden|alle cookies akzeptieren|annehmen|tout accepter.*|accepter.*|j.accepte|continuer|aceptar.*|acepto|consentir.*|permitir.*|aceitar.*|concordo|prosseguir|entendi|accetta.*|accetto|acconsento|alle(s)? accepteren|accepteren|akkoord.*|ja, ik accepteer|godkänn.*|acceptera.*|tillad alle.*|accepter alle|godta alle|hyväksy.*|zaakceptuj.*|akceptuj.*|przejdź do serwisu|zgadzam się|souhlasím|přijmout.*|elfogadom.*|accept toate|sunt de acord|приемам|αποδοχή.*|συμφωνώ|kabul et|tümünü kabul et|sutinku|nõustun|piekrītu|同意.*|全部接受|接受.*|同意して.*|동의.*|setuju|đồng ý|ยอมรับ.*|موافق|أوافق|מסכים)$';

// Те же списки, что в браузере, и его же правила против программ записи.
const LISTS = ['easylist', 'ruadlist', 'cookies', 'easyprivacy', 'counters', 'telemetry'];
const TYPE = { document: 'sub_frame', xhr: 'xmlhttprequest', fetch: 'xmlhttprequest', eventsource: 'xmlhttprequest', ping: 'ping', script: 'script', image: 'image', stylesheet: 'stylesheet', media: 'media' };
let ask;
if (process.env.JUDGE) {
  const repo = path.join(__dirname, '../..');
  const table = /pub const RECORDERS[\s\S]*?\n\];/.exec(fs.readFileSync(path.join(repo, 'src/tabs/shield.rs'), 'utf8'))[0];
  const recorders = [...table.matchAll(/&\[([^\]]+)\]/g)].flatMap((m) => [...m[1].matchAll(/"([^"]+)"/g)].map((d) => `||${d[1]}^$third-party`));
  fs.writeFileSync(path.join(out, 'recorders.txt'), `[Adblock Plus 2.0]\n${recorders.join('\n')}\n`);
  const files = [...LISTS.map((l) => path.join(repo, `assets/adblock/${l}.txt`)), path.join(out, 'recorders.txt')];
  const judge = spawn(process.env.JUDGE, [files.join(',')], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = [];
  require('readline').createInterface({ input: judge.stdout }).on('line', (l) => waiting.shift()(JSON.parse(l)[0]));
  ask = (u, s, t) => new Promise((ok) => { waiting.push(ok); judge.stdin.write(`${JSON.stringify({ u, s, t })}\n`); });
}

const names = new Map();
async function cname(host) {
  if (!names.has(host)) {
    names.set(host, (async () => {
      const chain = [];
      let h = host;
      for (let i = 0; i < 6; i++) {
        const r = await Promise.race([dns.resolveCname(h), new Promise((_, no) => setTimeout(() => no(new Error('долго')), 4000))]).catch(() => []);
        if (!r.length) break;
        [h] = r;
        chain.push(h);
      }
      return chain;
    })());
  }
  return names.get(host);
}

async function move(page) {
  for (let i = 0; i < 10; i++) await page.mouse.move(180 + i * 70, 260 + (i % 4) * 50).catch(() => {});
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 700).catch(() => {}); await page.waitForTimeout(250); }
  await page.keyboard.press('Shift').catch(() => {});
}

// Уход со страницы понарошку: отправленное при настоящем уходе Playwright уже не видит.
async function leave(page) {
  const act = () => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange', { bubbles: true }));
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    window.dispatchEvent(new Event('beforeunload'));
  };
  await Promise.all(page.frames().slice(0, 25).map((f) => Promise.race([f.evaluate(act), new Promise((ok) => setTimeout(ok, 1500))]).catch(() => {})));
  await page.waitForTimeout(1000);
}

// Сколько на странице всего: по этому видно, не сломала ли её блокировка.
const look = (page) => Promise.race([page.evaluate(() => ({
  text: document.body ? document.body.innerText.length : 0,
  imgs: [...document.images].filter((i) => i.naturalWidth > 40 && i.offsetWidth > 40).length,
  tall: document.documentElement.scrollHeight,
  links: document.links.length,
})), new Promise((ok) => setTimeout(() => ok({ hung: 1 }), 8000))]).catch(() => ({ gone: 1 }));

// Главная страница как есть или со списками: статус, наполнение, ошибки скриптов.
async function glance(browser, site, block, shot) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, ignoreHTTPSErrors: true, locale: 'en-US' });
  const r = { status: 0, errors: [] };
  try {
    if (block) await filter(ctx);
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    page.on('pageerror', (e) => { if (r.errors.length < 20) r.errors.push(String(e.message || e).slice(0, 120)); });
    const res = await page.goto(/^https?:/.test(site) ? site : `https://${site}`, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => null);
    r.status = res ? res.status() : 0;
    await page.waitForTimeout(6000);
    Object.assign(r, await look(page));
    if (shot) await page.screenshot({ path: shot, type: 'jpeg', quality: 45, timeout: 8000 }).catch(() => {});
  } catch (e) { r.fail = String(e).slice(0, 120); }
  await Promise.race([ctx.close().catch(() => {}), new Promise((ok) => setTimeout(ok, 8000))]);
  return r;
}

// Запрос по правилам списков получает 403 без тела, как в Bastion.
async function filter(ctx) {
  await ctx.route('**/*', async (route) => {
    const q = route.request();
    let page = '';
    let main = false;
    try { const f = q.frame(); main = q.isNavigationRequest() && !f.parentFrame(); let t = f; while (t.parentFrame()) t = t.parentFrame(); page = t.url(); } catch { /* воркер */ }
    const rule = main || !/^https?:/.test(q.url()) || !/^http/.test(page) ? '' : await ask(q.url(), page, TYPE[q.resourceType()] || 'other');
    if (!rule) { await route.continue().catch(() => {}); return; }
    q.__rule = rule;
    if (q.__e) q.__e.x = rule;
    await route.fulfill({ status: 403, body: '' }).catch(() => {});
  });
}

const poor = (plain, now) => plain.status > 0 && plain.status < 400 && plain.text > 200
  && (!(now.status > 0 && now.status < 400) || now.gone || now.text < plain.text * 0.6 || now.imgs < plain.imgs * 0.5 - 1 || now.tall < plain.tall * 0.5);

// Сравнение «как есть» и «со списками». Разошлось — ещё раз: сайты и сами меняются от раза к разу.
async function compare(browser, site) {
  const c = { plain: await glance(browser, site, false), now: await glance(browser, site, true) };
  if (poor(c.plain, c.now)) {
    const shot = path.join(out, site.replace(/[^a-z0-9.-]/gi, '_'));
    c.plain2 = await glance(browser, site, false, `${shot}-plain.jpg`);
    c.now2 = await glance(browser, site, true, `${shot}-now.jpg`);
    c.broken = poor(c.plain2, c.now2);
  }
  return c;
}

async function visit(browser, site) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 800 }, ignoreHTTPSErrors: true, locale: 'en-US' });
  const r = { site, status: 0, title: '', text: 0, reqs: [], facts: [], links: [], cookies: [], cname: {} };
  const seen = new Map();
  const facts = new Set();
  const jobs = [];
  try {
    await ctx.exposeBinding('__truth', ({ frame }, text) => {
      if (facts.size > 6000) return;
      const [kind, info, urls] = JSON.parse(text);
      facts.add(JSON.stringify([kind, info, urls.slice(0, 2), frame.parentFrame() ? hostOf(frame.url()) : '']));
    });
    if (ask) await filter(ctx);
    await ctx.addInitScript(relay + script('../site-check/truth.js') + script('witness.js'));
    ctx.on('request', (q) => {
      const url = q.url();
      if (!/^(https?|wss?):/.test(url) || seen.size > 4000) return;
      let frame = '';
      try { const f = q.frame(); frame = f.parentFrame() ? hostOf(f.url()) : ''; } catch { frame = 'воркер'; }
      const key = `${q.method()} ${q.resourceType()} ${url.split(/[?#]/)[0].slice(0, 300)}`;
      let e = seen.get(key);
      if (!e) {
        let post = '';
        const buf = q.postDataBuffer();
        if (buf) { const head = buf.subarray(0, 220).toString('latin1'); post = /[\x00-\x08\x0e-\x1f\x80-\xff]/.test(head) ? 'двоичное' : head; }
        e = { n: 0, t: q.resourceType(), m: q.method(), u: url.slice(0, 420), f: frame, nav: q.isNavigationRequest() ? 1 : 0, p: buf ? buf.length : 0, d: post, s: 0, c: '', z: 0 };
        seen.set(key, e);
      }
      e.n++;
      q.__e = e;
      if (q.__rule) e.x = q.__rule;
    });
    ctx.on('response', (res) => {
      const e = res.request().__e;
      if (!e) return;
      e.s = res.status();
      const h = res.headers();
      e.c = (h['content-type'] || '').split(';')[0];
      e.z = Number(h['content-length'] || -1);
      jobs.push(res.headerValues('set-cookie').then((list) => {
        for (const c of list) for (const line of c.split('\n')) {
          const age = /max-age=(\d+)/i.exec(line);
          r.cookies.push([hostOf(res.url()), line.split('=')[0].slice(0, 60), age ? Number(age[1]) : /expires=/i.test(line) ? 1 : 0, /samesite=none/i.test(line) ? 1 : 0]);
        }
      }).catch(() => {}));
    });
    ctx.on('requestfailed', (q) => { if (q.__e) q.__e.s = -1; });
    const page = await ctx.newPage();
    page.on('dialog', (d) => d.dismiss().catch(() => {}));
    const go = (url) => page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 }).catch((e) => { r.fail = String(e).slice(0, 140); });
    const res = await go(/^https?:/.test(site) ? site : `https://${site}`);
    r.status = res ? res.status() : 0;
    await page.waitForTimeout(3500);
    for (const f of page.frames().slice(0, 25)) {
      const hit = await Promise.race([f.evaluate((re) => {
        const want = new RegExp(re, 'i');
        const roots = [document];
        for (const el of document.querySelectorAll('*')) if (el.shadowRoot) roots.push(el.shadowRoot);
        for (const root of roots) for (const b of root.querySelectorAll('button, a, [role=button], input[type=submit], input[type=button], div[class*=accept], span[class*=accept]')) {
          const text = (b.innerText || b.value || '').trim().replace(/\s+/g, ' ');
          if (text.length < 40 && want.test(text) && b.offsetWidth) { b.click(); return text; }
        }
        return '';
      }, AGREE), new Promise((ok) => setTimeout(() => ok(''), 2500))]).catch(() => '');
      if (hit) { r.agreed = hit; break; }
    }
    await page.waitForTimeout(r.agreed ? 3000 : 800);
    await move(page);
    await page.waitForTimeout(2500);
    const info = await Promise.race([page.evaluate(() => {
      const links = [...document.links];
      const params = {};
      for (const a of links.slice(0, 1500)) {
        try { const u = new URL(a.href); if (!/^http/.test(u.protocol)) continue; for (const k of u.searchParams.keys()) { const key = `${u.hostname} ${k.slice(0, 40)}`; params[key] ||= u.searchParams.get(k).slice(0, 60); } } catch { /* не адрес */ }
      }
      const inner = links.filter((a) => a.hostname && (a.hostname === location.hostname || a.hostname.endsWith(location.hostname.replace(/^www\./, ''))) && a.pathname.split('/').filter(Boolean).join('/').length > 12 && (a.innerText || '').trim().length > 14 && !/login|signin|account|cart|privacy|cookie|terms|download/i.test(a.pathname));
      const pick = inner[Math.min(inner.length - 1, Math.floor(inner.length / 3))];
      return { title: document.title.slice(0, 80), text: document.body ? document.body.innerText.length : 0, params, next: pick ? pick.href : '', pings: links.filter((a) => a.ping).slice(0, 3).map((a) => a.ping.slice(0, 120)), topics: document.querySelectorAll('iframe[browsingtopics], img[browsingtopics], [attributionsrc]').length };
    }), new Promise((ok) => setTimeout(() => ok({ hung: 1 }), 8000))]).catch(() => ({ gone: 1 }));
    Object.assign(r, info, { links: Object.entries(info.params || {}).slice(0, 200), params: undefined, url: page.url().slice(0, 160) });
    await leave(page);
    if (info.next) {
      await go(info.next);
      await page.waitForTimeout(3500);
      await move(page);
      await page.waitForTimeout(1500);
      await leave(page);
    }
    await Promise.race([Promise.all(jobs), new Promise((ok) => setTimeout(ok, 3000))]);
  } catch (e) { r.fail = String(e).slice(0, 200); }
  await Promise.race([ctx.close().catch(() => {}), new Promise((ok) => setTimeout(ok, 10000))]);
  r.reqs = [...seen.values()];
  r.facts = [...facts].map((f) => JSON.parse(f));
  const hosts = [...new Set(r.reqs.map((q) => hostOf(q.u)))].filter(Boolean).slice(0, 250);
  await Promise.all(hosts.map(async (h) => { const c = await cname(h); if (c.length && base(c[c.length - 1]) !== base(h)) r.cname[h] = c; }));
  return r;
}

(async () => {
  const browser = await chromium.launch({ channel: process.env.CHROME ? undefined : 'chrome', executablePath: process.env.CHROME || undefined, headless: !!process.env.HEADLESS, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--disable-blink-features=AutomationControlled'] });
  const file = fs.createWriteStream(path.join(out, `telemetry-${part}.jsonl`));
  const queue = [...sites];
  await Promise.all(Array.from({ length: 4 }, async () => {
    for (let site; (site = queue.shift());) {
      const row = await Promise.race([visit(browser, site), new Promise((ok) => setTimeout(() => ok({ site, fail: 'долго', reqs: [], facts: [] }), 120000))]);
      if (ask) row.look = await Promise.race([compare(browser, site), new Promise((ok) => setTimeout(() => ok({ fail: 'долго' }), 150000))]);
      file.write(`${JSON.stringify(row)}\n`);
      console.log(site, row.status, row.fail || '', `запросов ${row.reqs.length}`, row.agreed || '', row.look && row.look.broken ? 'СЛОМАН' : '');
    }
  }));
  await new Promise((ok) => file.end(ok));
  await Promise.race([browser.close(), new Promise((ok) => setTimeout(ok, 10000))]);
  process.exit(0);
})();
