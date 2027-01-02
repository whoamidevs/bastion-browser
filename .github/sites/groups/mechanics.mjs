// Механика самого браузера: окна, переходы, загрузки, адресная строка, подсказка
// «Сайт не работает». Смотрим не только страницу, но и что показывает панель Bastion.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

// ---------- свой сайт: a.localhost — для подсказки такой же сайт, как все ----------
const HOST = 'http://a.localhost:8077';
const html = (body, title = 'Своя') => `<!doctype html><html lang="ru"><meta charset="utf-8"><title>${title}</title><body>${body}<p>${'Обычный текст страницы. '.repeat(20)}</p></body></html>`;
const PAGES = {
  '/': html(`
    <a id="push" href="#" onclick="history.pushState({}, '', '/pushed?x=1'); return false">pushState</a>
    <a id="anchor" href="#low">якорь</a>
    <a id="n204" href="/204">204</a>
    <a id="mail" href="mailto:a@example.com">mailto</a>
    <a id="tg" href="tg://resolve?domain=durov">tg</a>
    <a id="blank" target="_blank" href="/second">blank</a>
    <button id="sized" onclick="window.w = open('/opener', 'w', 'width=500,height=400')">sized</button>
    <button id="write" onclick="const w = open('about:blank'); w.document.write('<title>Записано</title><p id=ok>записано'); w.document.close()">write</button>
    <button id="late" onclick="const w = open(''); setTimeout(() => { w.location = '/second' }, 1500)">late</button>
    <button id="noop" onclick="window.r = String(open('/second?noop', '_blank', 'noopener'))">noop</button>
    <form id="form" target="_blank" method="post" action="/echo"><input name="q" value="привет"><button id="send">post</button></form>
    <button id="blob" onclick="const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['текст'])); a.download = 'Отчёт за май №1.txt'; a.click()">blob</button>
    <button id="blobtab" onclick="open(URL.createObjectURL(new Blob(['<title>Блоб</title><p>это blob'], { type: 'text/html' })))">blobtab</button>
    <a id="data" download="Данные.csv" href="data:text/csv;charset=utf-8,%D0%B0;1">data</a>
    <a id="cd" href="/file">content-disposition</a>
    <div style="height: 3000px"></div><p id="low">низ</p>`),
  '/second': html('<p id="second">вторая', 'Вторая'),
  '/pushed': html('<p>после обновления', 'Обновлена'),
  '/opener': html('<script>opener.document.title = "ответ получен"; setTimeout(() => close(), 1500)</script>', 'Окошко'),
  '/leave': html('<input id="i"><a id="out" href="/second">уйти</a><script>onbeforeunload = (e) => { e.preventDefault(); return "x" }</script>', 'Не уйду'),
  '/list': html('<a id="next" href="">дальше</a><script>const p = +(new URLSearchParams(location.search).get("p") || 1); document.getElementById("next").href = `/list?p=${p + 1}`</script>', 'Список'),
  '/round': html('<script>setTimeout(() => location.replace(`/round?n=${Math.random()}`), 900)</script>', 'По кругу'),
};
http.createServer((q, r) => {
  const name = q.url.split('?')[0];
  const send = (type, body, more = {}) => { r.writeHead(200, { 'content-type': type, ...more }); r.end(body); };
  if (name === '/204') { r.writeHead(204); return r.end(); }
  if (name === '/echo') { let body = ''; q.on('data', (d) => { body += d; }); return q.on('end', () => send('text/html; charset=utf-8', html(`<pre id="echo">${q.method} ${body}</pre>`, 'Эхо'))); }
  if (name === '/file') return send('application/octet-stream', 'файл', { 'content-disposition': `attachment; filename="x.bin"; filename*=UTF-8''${encodeURIComponent('Счёт-фактура №7.bin')}` });
  if (name === '/dot.svg') return send('image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><circle cx="150" cy="150" r="99" fill="red"/></svg>');
  if (name === '/short.txt') return send('text/plain', '203.0.113.7');
  if (name === '/small.json') return send('application/json', '{"ok":true}');
  if (PAGES[name]) return send('text/html; charset=utf-8', PAGES[name]);
  r.writeHead(404); return r.end();
}).listen(8077);

// ---------- помощники ----------
/// Что видно в панели Bastion.
const bar = (t) => (t.edge ? undefined : t.shell.evaluate(() => {
  const on = document.querySelector('#tablist .tab.on');
  return { url: document.querySelector('#omniInput').value, view: document.querySelector('#omniView').textContent, title: on?.querySelector('.tt').textContent, loading: !!on?.classList.contains('ld'), tabs: document.querySelectorAll('#tablist .tab:not(.out)').length, help: document.querySelector('#hlp.on')?.innerText.replace(/\s+/g, ' ').slice(0, 120) || '', app: document.querySelector('#xap.on')?.innerText.replace(/\s+/g, ' ').slice(0, 120) || '' };
}));
/// Адрес в панели — тот же, что у страницы, и крутилки нет.
const same = async (t, page = t.page) => {
  const href = await page.evaluate(() => location.href);
  if (t.edge) return { ok: true, href };
  const ok = await t.until(async () => { const b = await bar(t); return b.url === href && !b.loading; }, 4000);
  return ok ? { ok: true, href } : { ok: false, href, bar: await bar(t) };
};
/// Подсказка «Сайт не работает» приходит после двух взглядов: 3,5 + 5,5 с.
const calm = async (t, ms = 11000) => { if (t.edge) return { help: '' }; await t.wait(ms); const b = await bar(t); return { help: b.help, loading: b.loading }; };
const opened = (t, act, test, ms = 9000) => { const before = t.pages(); return act().then(() => t.until(async () => { for (const p of t.pages()) if (!before.includes(p) && await p.evaluate(test).catch(() => false)) return p; return null; }, ms)); };
const DOWNLOADS = path.join(os.homedir(), 'Downloads');
const files = () => { try { return fs.readdirSync(DOWNLOADS); } catch { return []; } };
/// Набрать в адресной строке по-настоящему: фокус, текст, Enter.
const type = async (t, text) => { const i = t.shell.locator('#omniInput'); await i.focus(); await i.fill(text); await t.wait(150); await i.press('Enter'); };

const quiet = (name, url) => ({ name: `quiet-${name}`, url, wait: 1500, steps: (t) => calm(t) });

export default [
  { name: 'nav-wikipedia', url: 'https://ru.wikipedia.org/wiki/Озеро', wait: 2500, steps: async (t) => {
    const out = {};
    await t.page.evaluate(() => { const a = [...document.querySelectorAll('a[href^="#"]')].find((e) => e.getClientRects().length && e.hash.length > 3 && e.hash !== '#bodyContent'); a.id = 'tst'; });
    await t.page.click('#tst'); await t.wait(800); out.anchor = await same(t);
    await t.page.goBack({ waitUntil: 'commit' }).catch(() => {}); await t.wait(800); out.back = await same(t);
    await t.page.evaluate(() => { location.href = '/wiki/Байкал'; }); await t.wait(3000); out.link = await same(t);
    out.view = (await bar(t))?.view;
    if (t.edge) await t.page.goBack({ waitUntil: 'commit' }).catch(() => {}); else await t.ipc({ cmd: 'back' }); await t.wait(2500); out.history = await same(t);
    return out;
  } },
  { name: 'nav-github', url: 'https://github.com/BurntSushi/ripgrep', wait: 3000, steps: async (t) => {
    const out = {};
    await t.page.click('#issues-tab'); await t.page.waitForURL(/issues/); await t.wait(2500); out.issues = await same(t);
    await t.page.goBack({ waitUntil: 'commit' }); await t.wait(2000); out.back = await same(t);
    await t.page.evaluate(() => document.querySelector('#readme a[href^="#"], article a[href^="#"]')?.click()); await t.wait(800); out.anchor = await same(t);
    return out;
  } },
  { name: 'nav-vue', url: 'https://vuejs.org/guide/introduction.html', wait: 3000, steps: async (t) => {
    const out = {};
    await t.page.click('a[href="/guide/quick-start.html"]'); await t.wait(2500); out.spa = await same(t);
    await t.page.click('.VPDocOutlineItem a, .outline-link, aside a[href^="#"]').catch(() => { out.miss = 1; }); await t.wait(800); out.anchor = await same(t);
    return out;
  } },
  { name: 'nav-mdn', url: 'https://developer.mozilla.org/en-US/docs/Web/API/History/pushState', wait: 3000, steps: async (t) => {
    const out = {};
    await t.page.click('a[href="#examples"]').catch(() => { out.miss = 1; }); await t.wait(800); out.anchor = await same(t);
    return out;
  } },
  { name: 'nav-todomvc', url: 'https://todomvc.com/examples/react/dist/', wait: 3000, steps: async (t) => {
    await t.page.fill('.new-todo', 'a'); await t.page.press('.new-todo', 'Enter'); await t.page.click('a[href="#/active"]'); await t.wait(800);
    return same(t);
  } },
  { name: 'internet-windows', url: 'https://the-internet.herokuapp.com/windows', wait: 2000, steps: async (t) => {
    const page = await opened(t, () => t.page.click('a[href="/windows/new"]'), () => /New Window/.test(document.body?.innerText));
    return page ? { opened: true, panel: await same(t, page) } : { opened: false };
  } },
  { name: 'internet-dialogs', url: 'https://the-internet.herokuapp.com/javascript_alerts', wait: 2000, steps: async (t) => {
    const seen = []; t.page.on('dialog', (d) => { seen.push(d.type()); d.accept(d.type() === 'prompt' ? 'да' : undefined).catch(() => {}); });
    for (const n of [1, 2, 3]) { await t.page.click(`.example li:nth-child(${n}) button`); await t.wait(400); }
    return { seen, result: await t.page.innerText('#result') };
  } },
  { name: 'internet-status', url: 'https://the-internet.herokuapp.com/status_codes/404', wait: 1500, steps: (t) => calm(t) },
  { name: 'internet-redirect', url: 'https://the-internet.herokuapp.com/redirect', wait: 2500, steps: (t) => same(t) },
  { name: 'badssl-expired', url: 'https://expired.badssl.com/', wait: 4000, steps: async (t) => ({ title: await t.page.title(), bar: await bar(t) }) },
  { name: 'badssl-http', url: 'http://http.badssl.com/', wait: 2500, steps: (t) => same(t) },
  quiet('svg', 'https://upload.wikimedia.org/wikipedia/commons/0/02/SVG_logo.svg'),
  quiet('ipify', 'https://api.ipify.org/'),
  quiet('icanhazip', 'https://icanhazip.com/'),
  quiet('rss', 'https://github.com/BurntSushi/ripgrep/releases.atom'),
  quiet('sitemap', 'https://www.google.com/sitemap.xml'),
  quiet('favicon', 'https://github.githubassets.com/favicons/favicon.png'),
  quiet('pdf', 'https://www.w3.org/WAI/ER/tests/xhtml/testfiles/resources/pdf/dummy.pdf'),
  quiet('mp3', 'https://www.w3schools.com/html/horse.mp3'),
  quiet('robots', 'https://example.com/robots.txt'),
  quiet('own-svg', `${HOST}/dot.svg`),
  quiet('own-text', `${HOST}/short.txt`),
  quiet('own-json', `${HOST}/small.json`),
  { name: 'pages-hn', url: 'https://news.ycombinator.com/news', wait: 1500, steps: async (t) => {
    for (let i = 0; i < 5; i++) { await t.page.click('a.morelink'); await t.wait(2500); }
    return { url: await t.page.evaluate(() => location.href), help: (await bar(t))?.help ?? '' };
  } },
  { name: 'pages-own', url: `${HOST}/list`, wait: 800, steps: async (t) => {
    for (let i = 0; i < 6; i++) { await t.page.click('#next'); await t.wait(900); }
    return { url: await t.page.evaluate(() => location.href), help: (await bar(t))?.help ?? '' };
  } },
  // А настоящее хождение по кругу подсказка замечает.
  { name: 'loop-own', url: `${HOST}/round`, wait: 9000, steps: async (t) => ({ help: !!(await bar(t))?.help }) },
  { name: 'own-nav', url: `${HOST}/`, wait: 1000, steps: async (t) => {
    const out = {};
    await t.page.click('#push'); await t.wait(500); out.push = await same(t);
    await t.page.click('#anchor'); await t.wait(500); out.anchor = await same(t);
    await t.page.goBack({ waitUntil: 'commit' }).catch(() => {}); await t.wait(500); out.back = await same(t);
    await t.page.click('#n204'); await t.wait(1500); out.n204 = await same(t);
    return out;
  } },
  { name: 'own-apps', url: `${HOST}/`, wait: 1000, steps: async (t) => {
    if (t.edge) return {};
    const out = {};
    // Программы на машине GitHub нет: заводим схему, которую «открывает» блокнот.
    for (const [key, name, value] of [['tg', '', 'URL:Telegram Link'], ['tg', 'URL Protocol', ''], ['tg\\shell\\open\\command', '', 'notepad.exe "%1"'], ['mailto', '', 'URL:mailto'], ['mailto', 'URL Protocol', ''], ['mailto\\shell\\open\\command', '', 'notepad.exe "%1"']]) spawnSync('reg', ['add', `HKCU\\Software\\Classes\\${key}`, ...(name ? ['/v', name] : ['/ve']), '/d', value, '/f']);
    for (const id of ['mail', 'tg']) {
      await t.page.click(`#${id}`); await t.wait(1500); out[id] = await bar(t);
      await t.shell.evaluate(() => document.querySelector('#xap [data-x=cancel]')?.click()); await t.wait(500); out[`${id}After`] = await same(t);
    }
    return out;
  } },
  { name: 'own-windows', url: `${HOST}/`, wait: 1000, limit: 90000, steps: async (t) => {
    const out = {};
    const go = async (id, test, more) => { const page = await opened(t, () => t.page.click(`#${id}`), test); out[id] = page ? { ok: true, ...(await more?.(page)) } : false; if (page && !t.edge) out[id].bar = await same(t, page); if (page) { await page.close().catch(() => {}); await t.wait(700); } };
    await go('blank', () => !!document.querySelector('#second'), async (p) => ({ referrer: await p.evaluate(() => document.referrer), opener: await p.evaluate(() => !!opener) }));
    await go('write', () => !!document.querySelector('#ok'), async (p) => ({ title: await p.title(), tab: (await bar(t))?.title }));
    await go('late', () => !!document.querySelector('#second'));
    await go('noop', () => location.search === '?noop', async (p) => ({ opener: await p.evaluate(() => !!opener) }));
    await go('send', () => !!document.querySelector('#echo'), async (p) => ({ echo: decodeURIComponent(await p.innerText('#echo')) }));
    await go('blobtab', () => document.title === 'Блоб');
    await t.page.click('#sized'); await t.wait(4000);
    out.sized = { title: await t.page.title(), closed: await t.page.evaluate(() => window.w?.closed), tabs: (await bar(t))?.tabs };
    return out;
  } },
  { name: 'own-files', url: `${HOST}/`, wait: 1000, steps: async (t) => {
    const before = files();
    for (const id of ['blob', 'data', 'cd']) { await t.page.click(`#${id}`); await t.wait(1800); }
    return { files: files().filter((f) => !before.includes(f)).sort(), panel: await same(t), help: (await bar(t))?.help };
  } },
  { name: 'own-leave', url: `${HOST}/leave`, wait: 1000, steps: async (t) => {
    const seen = []; const no = (d) => { seen.push(d.type()); d.dismiss().catch(() => {}); };
    t.page.on('dialog', no);
    await t.page.click('#i'); await t.page.keyboard.type('a'); await t.page.click('#out', { noWaitAfter: true }); await t.wait(1500);
    const stay = await same(t);
    t.page.off('dialog', no); t.page.on('dialog', (d) => d.accept().catch(() => {}));
    return { seen, stay };
  } },
  { name: 'release-download', url: 'https://github.com/BurntSushi/ripgrep/releases/tag/14.1.1', wait: 3000, steps: async (t) => {
    const before = files();
    await t.page.click('a[href$=".sha256"]', { timeout: 15000 }); await t.wait(4000);
    return { files: files().filter((f) => !before.includes(f)), panel: await same(t) };
  } },
  { name: 'typed', url: `${HOST}/second`, wait: 800, limit: 150000, steps: async (t) => {
    if (t.edge) return {};
    const out = {};
    for (const text of ['президент.рф', 'xn--d1abbgf6aiiy.xn--p1ai', 'ru.wikipedia.org/wiki/Озеро', 'en.wikipedia.org/wiki/New York', 'node.js', 'd3.js', 'readme.txt', 'example.com.', 'my_site.example.com', 'http.badssl.com', 'neverssl.com', '1.1.1.1', 'httpbin.org/status/500', 'a.localhost:8077/second']) {
      await type(t, text); await t.wait(4500);
      const b = await bar(t); out[text] = `${b.url} [${b.view}] ${b.title}${b.loading ? ' ГРУЗИТСЯ' : ''}${b.help ? ` !${b.help}` : ''}`;
    }
    return out;
  } },
  { name: 'reopen', url: `${HOST}/second`, wait: 800, steps: async (t) => {
    if (t.edge) return {};
    const before = (await bar(t)).tabs;
    await t.ipc({ cmd: 'close_tab', id: t.id }); await t.wait(800);
    const closed = (await bar(t)).tabs;
    await t.ipc({ cmd: 'restore_tab' }); await t.wait(2500);
    const b = await bar(t);
    return { closed: before - closed, back: b.tabs === before, url: b.url, title: b.title };
  } },
];
