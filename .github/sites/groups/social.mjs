// Соцсети, мессенджеры, почта и окна «Войти через…»: форма входа на месте, окно открылось,
// не пустое, знает открывшую страницу и закрывается само. Входить никуда не входим.
import http from 'node:http';

const press = async (page, selector, ms = 6000) => page.locator(selector).first().click({ timeout: ms }).then(() => true, () => false);
const has = (page, selector, ms = 12000) => page.locator(selector).first().waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
const agree = async (page) => {
  for (const s of ['#onetrust-accept-btn-handler', 'button:has-text("Accept all")', 'button:has-text("Accept All")', 'button:has-text("Allow all cookies")', 'button:has-text("Принять")', 'button:has-text("Хорошо")']) {
    if (await page.locator(s).first().isVisible().catch(() => false)) { await press(page, s, 2000); break; }
  }
};
const brief = (page) => page.evaluate(() => `${location.href.slice(0, 120)} «${document.title.slice(0, 50)}» ${(document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 200)}`).catch(String);

/// Всплывающих окон Bastion Playwright не видит: спрашиваем их DevTools напрямую.
const PORT = { default: 9333, off: 9334, max: 9335, edge: 9336 };
const list = async (t) => (await (await fetch(`http://127.0.0.1:${PORT[t.mode]}/json/list`)).json()).filter((x) => x.type === 'page');
const ask = (target, expression, userGesture = false) => new Promise((done) => {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const end = (value) => { clearTimeout(timer); try { socket.close(); } catch { /* уже закрыт */ } done(value); };
  const timer = setTimeout(() => end('нет ответа'), 5000);
  socket.onerror = () => end('нет связи');
  socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true, userGesture } }));
  socket.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id === 1) end(m.result?.exceptionDetails ? `ошибка ${m.result.exceptionDetails.exception?.description?.slice(0, 120)}` : m.result?.result?.value); };
});
/// Запоминает, что вернул странице `window.open`.
const spy = (page) => page.evaluate(() => {
  if (window.__wins) return;
  window.__wins = [];
  const open = window.open;
  window.open = function (...a) { const w = open.apply(this, a); window.__wins.push(w); return w; };
}).catch(() => {});
/// Щёлкнуть (`go`) и дождаться окна. Итог — что окно не пусто, связь цела и закрылось само.
const popup = async (t, go, { close = true } = {}) => {
  await spy(t.page);
  const before = new Set((await list(t)).map((x) => x.id));
  const clicked = await go();
  if (clicked === false) return { button: false };
  const fresh = () => list(t).then((all) => all.find((x) => !before.has(x.id)));
  const first = await t.until(fresh, 10000);
  const got = { link: await t.page.evaluate(() => (window.__wins?.length ? !!window.__wins.at(-1) : 'не window.open')).catch(String) };
  if (!first) return { ...got, window: false, here: new URL(t.page.url()).host };
  const look = async () => { const x = (await list(t)).find((y) => y.id === first.id); return x && { ...x, text: await ask(x, '(document.body?.innerText||"").trim().length'), opener: await ask(x, '!!window.opener') }; };
  const seen = await t.until(async () => { const x = await look(); return x && x.text > 20 ? x : null; }, 15000) || await look();
  if (!seen) return { ...got, window: 'закрылось само' };
  const url = seen.url.startsWith('http') ? new URL(seen.url) : { host: seen.url, pathname: '' };
  t.note('окно', seen.url.slice(0, 300), '«' + seen.title + '»', 'букв', seen.text);
  Object.assign(got, { window: url.host, filled: seen.text > 20, opener: seen.opener });
  await t.shot('popup-page');
  if (!close) return got;
  await ask(seen, 'void setTimeout(() => window.close(), 50)');
  got.closed = !!await t.until(async () => !(await list(t)).some((x) => x.id === first.id), 6000);
  if (got.link === true) got.known = await t.page.evaluate(() => window.__wins.at(-1)?.closed).catch(String);
  return got;
};
const site = (name, url, go, more = {}) => ({
  name, url, limit: 75000, wait: 5000, ...more,
  steps: async (t) => {
    await agree(t.page);
    const out = await go(t).catch((e) => ({ fail: String(e).slice(0, 200) }));
    console.log(`  ${t.mode} ${name}: ${await brief(t.page)}`);
    await t.shot('end');
    return out;
  },
});
const google = (t) => popup(t, async () => {
  const frame = t.page.locator('iframe[src*="accounts.google.com/gsi/button"]').first();
  if (await frame.isVisible().catch(() => false)) return frame.click({ timeout: 5000 }).then(() => true, () => false);
  return press(t.page, 'button:has-text("Google"), [role=button]:has-text("Google"), a:has-text("Google"), [data-testid*="google" i], [class*="google" i]', 6000);
});
const named = (t, name) => popup(t, () => press(t.page, `button:has-text("${name}"), [role=button]:has-text("${name}"), a:has-text("${name}"), [aria-label*="${name}" i]`, 5000));

/// Свой сервер: что на самом деле ушло в сеть.
const seen = [];
http.createServer((q, r) => {
  let body = '';
  q.on('data', (d) => { body += d; });
  q.on('end', () => {
    if (q.url !== '/favicon.ico') seen.push(`${q.method} ${q.url} ${body}`.trim());
    r.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    r.end(`<!doctype html><html lang=ru><title>t</title><p>Страница для проверки окон, которые открывает сайт.<form method=post target=_blank action="/form?utm_source=x"><input name=a value=1><button>ok</button></form><script>addEventListener('message', (e) => { window.__got = e.data; });</script>`);
  });
}).listen(8021);
const LOCAL = 'http://localhost:8021/';

export default [
  // --- сама механика окон, на странице без своих скриптов
  site('win-plain', 'https://example.com/', async (t) => {
    const open = (url, features) => popup(t, () => t.page.evaluate(([u, f]) => { window.open(u, '_blank', f ?? ''); }, [url, features]));
    return {
      size: await open('https://example.org/', 'width=500,height=600'),
      tab: await open('https://example.org/'),
      tagged: await open('https://example.org/?utm_source=x'),
      taggedSize: await open('https://example.org/?utm_source=x', 'width=500,height=600'),
    };
  }, { wait: 1500 }),
  site('win-flow', 'https://example.com/', async (t) => ({
    // Пустое окно сразу, адрес — потом; ответ через postMessage, вторая просьба в то же окно.
    later: await popup(t, () => t.page.evaluate(() => { const w = window.open('', 'login', 'width=500,height=600'); setTimeout(() => { w.location.href = 'https://example.org/'; }, 700); })),
    message: await t.page.evaluate(() => new Promise((done) => {
      addEventListener('message', (e) => done(e.data), { once: true });
      const w = window.open('', 'say', 'width=400,height=400');
      w.document.write('<script>opener.postMessage("привет","*");close()<\/script>');
      setTimeout(() => done('не дошло'), 5000);
    })),
    same: await t.page.evaluate(async () => { const a = window.open('about:blank', 'one', 'width=400,height=400'); await new Promise((r) => setTimeout(r, 800)); const b = window.open('https://example.org/', 'one', 'width=400,height=400'); const r = [!!a, a === b]; await new Promise((r) => setTimeout(r, 1500)); b?.close(); await new Promise((r) => setTimeout(r, 500)); return [...r, b?.closed]; }),
    fedcm: await t.page.evaluate(async () => {
      const out = { api: 'IdentityCredential' in window, login: 'login' in navigator };
      const from = performance.now();
      if (out.api) out.active = await Promise.race([navigator.credentials.get({ identity: { mode: 'active', providers: [{ configURL: 'https://accounts.google.com/gsi/fedcm.json', clientId: 'x' }] } }).then(() => 'ok', (e) => `${e.name}: ${e.message}`), new Promise((r) => setTimeout(() => r('ждёт'), 6000))]);
      return { ...out, quick: performance.now() - from < 200 };
    }),
    passkey: await t.page.evaluate(async () => [typeof PublicKeyCredential, await PublicKeyCredential?.isConditionalMediationAvailable?.()]),
    notify: await t.page.evaluate(async () => [typeof Notification, Notification.permission, (await navigator.permissions.query({ name: 'notifications' })).state]),
  }), { wait: 1500 }),
  site('win-tags', LOCAL, async (t) => {
    // Окно с меткой слежки в адресе: странице — окно, серверу — адрес без метки.
    const open = (n, features) => t.page.evaluate(([i, f]) => { const w = window.open(`/${i}?utm_source=x&a=1`, '_blank', f); window.__tagged = w; return !!w; }, [n, features]);
    const out = { sized: 0, plain: 0 };
    for (let i = 0; i < 8; i++) { out.sized += await open(`sized${i}`, 'width=400,height=400'); await t.wait(900); await t.page.evaluate(() => window.__tagged?.close()); }
    for (let i = 0; i < 8; i++) { out.plain += await open(`plain${i}`, ''); await t.wait(900); await t.page.evaluate(() => window.__tagged?.close()); }
    // Щёлкнуть можно только по вкладке на экране.
    const back = async () => { if (!t.edge) await t.ipc({ cmd: 'activate_tab', id: t.id }); await t.wait(700); };
    await back(); await press(t.page, 'button'); await t.wait(1500); await back();
    for (const kind of ['sized', 'plain']) out[`${kind}Sent`] = { all: seen.filter((x) => x.includes(kind)).length, tags: seen.filter((x) => x.includes(kind) && x.includes('utm_')).length };
    // Средний щелчок по ссылке с меткой и ссылка через посредника (в сам VK запрос не идёт).
    await t.page.evaluate(() => { document.body.insertAdjacentHTML('beforeend', '<p><a id=mid href="/mid?utm_source=x">mid</a> <a id=blank target=_blank href="/blank?utm_source=x">blank</a> <a id=gate target=_blank href="https://vk.com/away.php?to=https%3A%2F%2Fexample.org%2Fgate%3Fb%3D1">gate</a>'); });
    out.aside = 0;
    for (const how of [{ button: 'middle' }, { modifiers: ['Control'] }, { modifiers: ['Shift'] }, { button: 'middle' }, { modifiers: ['Control'] }]) {
      if (t.edge && how.modifiers?.[0] === 'Shift') continue; // отдельное окно
      const n = seen.length;
      await t.page.click('#mid', how); await t.wait(1200);
      out.aside += seen.slice(n).filter((x) => x.includes('/mid')).length; await back();
    }
    out.asideTags = seen.filter((x) => x.includes('/mid') && x.includes('utm_')).length;
    const apart = { link: () => t.page.click('#blank'), script: () => t.page.evaluate(() => { window.open('/blank?utm_source=x', '_blank', 'noopener,noreferrer'); }) };
    for (const [name, go] of Object.entries(apart)) {
      const n = seen.length;
      for (let i = 0; i < 3; i++) { await go(); await t.wait(1200); await back(); }
      const mine = seen.slice(n).filter((x) => x.includes('/blank'));
      out[name] = { all: mine.length, tags: mine.filter((x) => x.includes('utm_')).length };
    }
    await t.page.click('#gate');
    out.gate = !!await t.until(async () => (await list(t)).some((x) => x.url === 'https://example.org/gate?b=1'), 8000);
    out.form = seen.filter((x) => x.includes('/form')).map((x) => x.replace('?utm_source=x', ''));
    return out;
  }, { wait: 1000 }),
  // Вход через окошко самого браузера (FedCM): человек в Google не вошёл, и по щелчку должна
  // открыться страница входа, а не тишина.
  site('win-fedcm', 'https://example.com/', async (t) => {
    const before = new Set((await list(t)).map((x) => x.id));
    await t.page.evaluate(() => { window.__fed = 'ждёт'; navigator.credentials.get({ identity: { mode: 'active', providers: [{ configURL: 'https://accounts.google.com/gsi/fedcm.json', clientId: '1' }] } }).then(() => { window.__fed = 'ok'; }, (e) => { window.__fed = `${e.name}: ${e.message}`; }); });
    await t.wait(5000);
    t.screen('fedcm');
    const fresh = (await t.targets()).map((x) => `${x.type} ${x.url.slice(0, 120)}`);
    console.log(`  ${t.mode} fedcm: ${await t.page.evaluate(() => window.__fed)} | ${fresh.join(' ; ')}`);
    return { opened: (await list(t)).filter((x) => !before.has(x.id)).length, answer: await t.page.evaluate(() => window.__fed) };
  }, { wait: 1500 }),
  // --- «Войти через…»
  site('telegram-widget', 'https://core.telegram.org/widgets/login', async (t) => { t.note(await t.page.evaluate(() => [...document.querySelectorAll('button,iframe,.tg-auth-button')].map((b) => b.outerHTML.slice(0, 160)))); return popup(t, () => press(t.page, '.tg-auth-button, button:has-text("Telegram"), iframe[src*="oauth.telegram.org"]')); }),
  site('notion', 'https://www.notion.so/login', async (t) => ({ form: await has(t.page, 'input[type=email]'), google: await google(t), apple: await named(t, 'Apple'), microsoft: await named(t, 'Microsoft') })),
  site('figma', 'https://www.figma.com/login', async (t) => ({ form: await has(t.page, 'input[type=email], input[name=email]'), google: await google(t) })),
  site('stackblitz', 'https://stackblitz.com/sign_in', async (t) => ({ github: await named(t, 'GitHub'), google: await google(t) })),
  site('codesandbox', 'https://codesandbox.io/signin', async (t) => ({ github: await named(t, 'GitHub'), google: await google(t) })),
  site('pikabu', 'https://pikabu.ru/', async (t) => {
    await press(t.page, '.header-right-menu__login-button, button:has-text("Войти"), a:has-text("Войти")', 5000);
    const form = await has(t.page, 'input[type=password], .auth__social, [class*="auth"] [class*="social"]');
    return { form, vk: await popup(t, () => press(t.page, '[data-type="vk"], [class*="social"] [class*="vk"]', 5000)), google: await popup(t, () => press(t.page, '[data-type="google"], [class*="social"] [class*="google"]', 5000)) };
  }),
  site('ok', 'https://ok.ru/', async (t) => ({ form: await has(t.page, 'input[name="st.email"], input[type=password]'), vk: await popup(t, () => press(t.page, '[data-l*="vk"], a[href*="vk"], [class*="vkontakte"], [class*="social-icon"][class*="vk"]', 5000)), google: await google(t) })),
  site('x', 'https://x.com/i/flow/login', async (t) => ({ form: await has(t.page, 'input[autocomplete=username], input[name=text]'), google: await google(t), apple: await named(t, 'Apple') })),
  site('pinterest', 'https://www.pinterest.com/login/', async (t) => ({ form: await has(t.page, 'input[type=password]'), google: await google(t), facebook: await named(t, 'Facebook') })),
  site('duolingo', 'https://www.duolingo.com/log-in', async (t) => ({ form: await has(t.page, 'input[type=password]'), google: await google(t), facebook: await named(t, 'Facebook') })),
  site('reddit', 'https://www.reddit.com/login/', async (t) => ({ form: await has(t.page, 'input[type=password], input[name=username]'), google: await google(t), apple: await named(t, 'Apple') })),
  // --- соцсети и мессенджеры
  site('vk', 'https://vk.com/', async (t) => ({ form: await has(t.page, 'input[name=login], #index_email'), qr: await has(t.page, 'canvas, svg[class*="qr" i], [class*="qr" i]', 3000), typed: await press(t.page, 'input[name=login], #index_email', 3000) })),
  // Меню слева рисуется кусками, и VK быстро просит проверку: смотрим страницу по ходу дела.
  site('vk-group', 'https://vk.com/vk', async (t) => {
    let best = { menu: 0, posts: 0 };
    for (let i = 0; i < 20; i++) {
      const now = await t.page.evaluate(() => ({ menu: document.querySelectorAll('#side_bar a, [class*="LeftMenu"] a, nav a').length, posts: document.querySelectorAll('[id^="post-"], [class*="wall_item"], [data-testid*="post" i]').length, bar: document.querySelector('#side_bar')?.innerText.replace(/\s+/g, ' ').slice(0, 200), challenge: location.pathname.includes('challenge') })).catch(() => null);
      if (now && !now.challenge) best = now;
      if (now?.challenge) break;
      await t.wait(700);
    }
    t.note(best); console.log(`  ${t.mode} vk-group: ${JSON.stringify(best)}`);
    return { menu: best.menu > 3 };
  }, { wait: 300 }),
  site('telegram-web', 'https://web.telegram.org/k/', async (t) => ({ qr: await has(t.page, '.auth-image canvas, canvas', 20000), phone: await press(t.page, 'button:has-text("LOG IN BY PHONE"), button:has-text("phone" i)') && await has(t.page, '.input-field-phone, [inputmode=decimal]') })),
  site('telegram-a', 'https://web.telegram.org/a/', async (t) => ({ qr: await has(t.page, '.qr-container, #auth-qr-form svg, #auth-qr-form canvas', 20000) })),
  // t.me сам зовёт `tg://`. Переход отменён, и Playwright ждёт его вечно, поэтому щёлкаем мышью;
  // вкладка при этом не должна остаться «загружается».
  site('t-me', 'https://t.me/durov', async (t) => {
    const at = (selector) => t.page.evaluate((s) => { const r = document.querySelector(s)?.getBoundingClientRect(); return r && [r.x + r.width / 2, r.y + r.height / 2]; }, selector);
    const tab = async () => (t.edge ? false : t.shell.$eval('#tablist .tab.on', (e) => e.classList.contains('loading') || !!e.querySelector('.spin, .spinner, .loading')));
    if (!t.edge) t.note(await t.shell.$eval('#tablist .tab.on', (e) => e.outerHTML.slice(0, 600)));
    const out = { button: !!await at('.tgme_action_button_new'), loading: await tab() };
    const spot = await at('a[href^="/s/"]');
    if (spot) { await t.page.mouse.click(...spot); out.feed = !!await t.until(() => t.page.evaluate(() => document.querySelectorAll('.tgme_widget_message').length > 3), 12000); }
    return out;
  }),
  site('whatsapp', 'https://web.whatsapp.com/', async (t) => ({ qr: await has(t.page, 'canvas, [data-ref]', 25000), refused: /supported|поддерж/i.test(await t.page.evaluate(() => document.body.innerText.slice(0, 2000))) })),
  site('discord', 'https://discord.com/login', async (t) => ({ form: await has(t.page, 'input[name=email]', 20000), qr: await has(t.page, '[class*="qrCode"] svg, [class*="qrCode"] img', 10000) })),
  site('instagram', 'https://www.instagram.com/', async (t) => ({ form: await has(t.page, 'input[name=username], input[type=password]', 20000), facebook: await has(t.page, 'text=/Facebook/', 3000) })),
  site('facebook', 'https://www.facebook.com/', async (t) => ({ form: await has(t.page, 'input[name=email]'), forgot: await press(t.page, 'a[href*="recover"], a:has-text("Forgot")') && await has(t.page, '#identify_email, input[type=text]') })),
  site('threads', 'https://www.threads.com/', async (t) => ({ posts: await has(t.page, '[data-pressable-container], a[href*="/post/"]', 20000) })),
  site('linkedin', 'https://www.linkedin.com/login', async (t) => ({ form: await has(t.page, 'input[type=password]'), google: await google(t) })),
  site('bluesky', 'https://bsky.app/', async (t) => ({ feed: await has(t.page, '[data-testid^="feedItem"], [data-testid*="postThreadItem"]', 20000), login: await press(t.page, 'button:has-text("Sign in"), a:has-text("Sign in")') && await has(t.page, '[role=dialog] button, input') })),
  site('mastodon', 'https://mastodon.social/explore', async (t) => ({ posts: await has(t.page, 'article .status, .status', 20000) })),
  // --- почта
  site('gmail', 'https://mail.google.com/', async (t) => ({ form: await has(t.page, 'input[type=email]') })),
  site('yandex-mail', 'https://passport.yandex.ru/auth?origin=mail', async (t) => ({ form: await has(t.page, 'input[name=login], input[type=text], input[type=tel]') })),
  site('mail-ru', 'https://account.mail.ru/login', async (t) => ({ form: await has(t.page, 'input[name=username]'), vk: await popup(t, () => press(t.page, '[data-test-id*="vk" i], button:has-text("VK")', 4000)), google: await popup(t, () => press(t.page, '[data-test-id*="google" i], [data-test-id*="other" i]', 4000)) })),
  site('outlook', 'https://outlook.live.com/mail/0/?prompt=select_account', async (t) => ({ form: await has(t.page, 'input[type=email], input[name=loginfmt]', 20000) })),
  site('proton', 'https://account.proton.me/mail', async (t) => ({ form: await has(t.page, '#username', 20000), typed: await press(t.page, '#password', 3000) })),
  // --- последней: меняет настройки. Лимит — одна живая вкладка в фоне: пока открыто окошко
  // входа, ни оно, ни ждущая его страница не засыпают, хоть человек и ушёл за кодом в почту.
  site('win-sleep', LOCAL, async (t) => {
    await t.page.evaluate(() => { window.__mark = 1; window.__login = window.open('/login', 'login', 'width=500,height=600'); });
    await t.wait(1500);
    if (t.edge) return { known: await t.page.evaluate(() => window.__login.closed === false) , alive: true };
    await t.ipc({ cmd: 'save_settings', settings: { appearance: {}, double_search: true, proxy: '', sleep_minutes: 0, live_tabs: 1 } });
    await t.ipc({ cmd: 'new_tab', input: `${LOCAL}mail` });
    await t.wait(36000);
    const alive = (await list(t)).filter((x) => x.url.startsWith(LOCAL)).map((x) => new URL(x.url).pathname);
    t.note(alive);
    const out = { known: await t.page.evaluate(() => window.__mark === 1 && window.__login.closed === false).catch(() => false), alive: alive.includes('/login') && alive.includes('/') };
    // Без защиты от слежки: метки из адреса окна всё равно уходят.
    await t.ipc({ cmd: 'save_settings', settings: { appearance: {}, double_search: true, proxy: '', sleep_minutes: 0, live_tabs: 0, shield: false } });
    await t.wait(1000);
    const bare = (await list(t)).find((x) => x.url === `${LOCAL}mail`);
    t.note('без защиты', await ask(bare, `(async () => { let n = 0; for (let i = 0; i < 1; i++) { const w = window.open('/bare' + i + '?utm_source=x', '_blank'); n += !!w; } return n; })()`, true));
    await t.wait(2500);
    t.note(seen.filter((x) => x.includes('/bare')));
    console.log('  без защиты: ' + seen.filter((x) => x.includes('/bare')).join(' | '));
    return out;
  }, { wait: 1000 }),
];
