// Вход через Google в настоящем Bastion на Windows (отладочная сборка с DevTools-портом).
// google.mjs <bastion.exe> <папка>
// Сайт, вход Google и accounts.youtube.com — здесь же, на своём сервере: по дороге те же
// переадресации и та же форма POST на /gsi/transform, что и у настоящего окна входа.
// Ответ принимает страница, открывшая окно, а окно закрывается само.
import { chromium } from 'playwright-core';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';

const [exe, out] = process.argv.slice(2, 4).map((p) => path.resolve(p));
const PORT = 9333;
const WEB = 8443;
const SHOP = 'https://shop.example.com/';
fs.mkdirSync(out, { recursive: true });
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
async function until(test, ms = 20000) {
  const end = Date.now() + ms;
  for (;;) {
    const value = await Promise.resolve().then(test).catch(() => null);
    if (value || Date.now() > end) return value;
    await wait(200);
  }
}
let failed = 0;
const need = (ok, what) => {
  if (!ok) failed++;
  console.log(ok ? `OK: ${what}` : `::error::Не прошло: ${what}`);
};

// ---------- сайты ----------
const [key, cert] = [path.join(out, 'key.pem'), path.join(out, 'cert.pem')];
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-keyout', key, '-out', cert, '-subj', '//CN=test'], { stdio: 'ignore' });
let log = [];
let coop = '';
const html = (body, title = 'Google') => `<!doctype html><html lang="ru"><meta charset="utf-8"><title>${title}</title><meta name="referrer" content="no-referrer"><body style="font:20px sans-serif;padding:40px">${body}</html>`;
const SELECT = 'https://accounts.google.com/gsi/select?client_id=1&ux_mode=popup&ui_mode=card&origin=https%3A%2F%2Fshop.example.com';
// Окно идёт дальше само: подключённый к нему DevTools менял бы то, что проверяем.
const SUBMIT = '<script>setTimeout(() => document.forms[0].submit(), 1500)</script>';
const pages = {
  'shop.example.com/': html(`<button id="in" style="font-size:30px">Войти через Google</button><p id="who">никто</p><script>
    // Как в accounts.google.com/gsi/client: окно здоровается, страница отдаёт ему порт, ответ идёт по нему.
    const o = 'https://accounts.google.com';
    addEventListener('message', (e) => {
      if (e.origin !== o || e.data.type !== 'readyForConnect' || e.data.channelId !== 'c1') return;
      const c = new MessageChannel();
      c.port1.onmessage = (m) => { who.textContent = m.data.response.credential; c.port1.postMessage({ type: 'command', command: 'close' }); };
      e.source.postMessage({ type: 'channelConnect', nonce: 'n1' }, o, [c.port2]);
    });
    document.getElementById('in').onclick = () => { window.w = open('${SELECT}', 'g_credential_picker_1', 'toolbar=no,location=no,directories=no,status=no,menubar=no,scrollbars=no,resizable=no,copyhistory=no,width=500,height=550,top=100,left=300'); };
  </script>`, 'Магазин'),
  'accounts.google.com/v3/signin/identifier': html('<form method="post" action="/v3/signin/challenge"><input name="pass" value="1"></form>' + SUBMIT),
  'accounts.google.com/gsi/select/list': html('<form method="post" action="/gsi/transform"><input type="hidden" name="response" value="ivan"></form>' + SUBMIT),
};
https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (request, response) => {
  const url = new URL(request.url, `https://${request.headers.host.split(':')[0]}`);
  let body = '';
  request.on('data', (d) => { body += d; }).on('end', () => {
    const at = url.hostname + url.pathname;
    const h = request.headers;
    const ua = /WebView2|Edg\//.exec(h['user-agent'])?.[0] || /Firefox|Chrome/.exec(h['user-agent'])?.[0];
    if (!at.endsWith('favicon.ico')) log.push(`${request.method} ${at} ua=${ua} referer=${h.referer ?? '-'} origin=${h.origin ?? '-'} dest=${h['sec-fetch-dest']} query=${url.search.slice(0, 40)} body=${body}`);
    const go = (to, more = {}) => { response.writeHead(302, { location: to, ...more }); response.end(); };
    const page = (text, code = 200, more = {}) => { response.writeHead(code, { 'content-type': 'text/html', 'cache-control': 'no-store', ...more }); response.end(text); };
    const signed = /SID=1/.test(h.cookie || '');
    if (at === 'accounts.google.com/gsi/select') {
      if (signed) page(pages['accounts.google.com/gsi/select/list']);
      else go('https://accounts.google.com/v3/signin/identifier?continue=x');
    } else if (at === 'accounts.google.com/v3/signin/challenge') go('https://accounts.youtube.com/accounts/SetSID?ssdc=1', { 'set-cookie': 'SID=1; Path=/; Domain=google.com; Secure; HttpOnly; SameSite=None' });
    else if (at === 'accounts.youtube.com/accounts/SetSID') go('https://accounts.google.ru/accounts/SetSID');
    else if (at === 'accounts.google.ru/accounts/SetSID') go(SELECT);
    else if (at === 'accounts.google.com/gsi/transform') {
      if (request.method !== 'POST') { page(html(''), 405); return; }
      const name = new URLSearchParams(body).get('response') || 'пусто';
      page(html(`<script>
        fetch('/report?opener=' + !!window.opener);
        addEventListener('message', (e) => {
          if (e.data.type !== 'channelConnect') return;
          e.ports[0].onmessage = () => window.close();
          e.ports[0].postMessage({ type: 'response', response: { credential: ${JSON.stringify(name)} } });
        });
        window.opener.postMessage({ type: 'readyForConnect', channelId: 'c1' }, 'https://shop.example.com');
      </script>`));
    } else if (at === 'shop.example.com/') page(pages[at], 200, coop ? { 'cross-origin-opener-policy': coop } : {});
    else if (pages[at]) page(pages[at]);
    else { response.writeHead(204); response.end(); }
  });
}).listen(WEB, '127.0.0.1');

// ---------- настройки ----------
const shield = { shield: true, shield_traits: true, shield_edge: true, shield_origin: true, shield_prompts: true, shield_cookies: true, shield_stay: true, shield_ip: true, shield_gpc: true, shield_window: 'hide', shield_trail: 'trackers', shield_canvas: 'noise', shield_audio: 'noise' };
const mine = { ...shield, user_agent: 'firefox', referer: 'off' };
const POPUPS = 'same-origin-allow-popups';
// Сайты с входом Google ставят Cross-Origin-Opener-Policy: same-origin-allow-popups.
const cases = [
  ['по умолчанию', {}, ''],
  ['защита', shield, ''],
  ['Firefox, без Referer, защита', mine, ''],
  ['по умолчанию, COOP', {}, POPUPS],
  ['Firefox, без Referer, защита, COOP', mine, POPUPS],
];
let n = 0;
for (const [name, settings, policy] of cases) {
  log = [];
  coop = policy;
  const profile = path.join(out, `profile${++n}`);
  fs.mkdirSync(profile, { recursive: true });
  fs.writeFileSync(path.join(profile, 'settings.json'), JSON.stringify({ onboarded: true, check_updates: false, adblock_updates: false, discord: false, search_suggest: false, start_maximized: true, ...settings }));
  const app = spawn(exe, [SHOP], {
    env: { ...process.env, BASTION_PROFILE: profile, BASTION_CDP_PORT: String(PORT), BASTION_NO_STATS: '1', BASTION_EXTRA_ARGS: `"--host-resolver-rules=MAP *.example.com:443 127.0.0.1:${WEB},MAP accounts.*:443 127.0.0.1:${WEB}" --ignore-certificate-errors` },
    stdio: ['ignore', 'inherit', 'inherit'],
  });
  try {
    const browser = await until(() => chromium.connectOverCDP(`http://127.0.0.1:${PORT}`), 60000);
    const all = () => browser.contexts().flatMap((c) => c.pages());
    const find = (css, ms) => until(async () => {
      for (const page of all()) if (await page.evaluate((s) => !!document.querySelector(s) && document.readyState === 'complete', css).catch(() => false)) return page;
    }, ms);
    const click = async (css) => {
      const page = await find(css);
      if (!page) { console.log(`нет ${css}:`, all().map((p) => p.url())); return null; }
      await wait(500);
      await page.click(css, { noWaitAfter: true, timeout: 5000 }).catch((e) => console.log(css, String(e).slice(0, 300)));
      return page;
    };
    const shop = await click('#in');
    const who = await until(async () => { const t = await shop.textContent('#who'); return t !== 'никто' && t; }, 20000);
    need(who === 'ivan', `${name}: сайт узнал, кто вошёл (${who})`);
    need(await until(() => fetch(`http://127.0.0.1:${PORT}/json/list`).then((r) => r.json()).then((t) => !t.some((p) => p.url.includes('accounts.'))), 8000), `${name}: окно входа закрылось само`);
    for (const t of await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()) console.log(t.type, t.url, t.title);
    await browser.close();
  } catch (e) { need(false, `${name}: ${e}`); }
  spawnSync('taskkill', ['/pid', String(app.pid), '/t', '/f']);
  console.log(`--- ${name}\n${log.join('\n')}\n`);
  await wait(3000);
}
process.exit(failed ? 1 : 0);
