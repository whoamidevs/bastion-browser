'use strict';
// Пропуск рекламы в роликах YouTube (src/tabs/sponsor.js) и рекламы самого YouTube
// (src/tabs/youtube_ads.js) в настоящем Chrome.
//   node check.js        — поддельные YouTube и база: перемотка, «Вернуть», чужая реклама…
//   node check.js live   — настоящие: отвечает ли база и пускает ли её страница YouTube.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { chromium } = require('playwright-core');

const LIVE = process.argv[2] === 'live';
const CHROME = process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' };
const root = path.join(__dirname, '../..');
const API = 'https://sponsor.ajay.app/api/skipSegments';
const script = (kinds = { sponsor: 'реклама', intro: 'заставка' }) =>
  fs.readFileSync(path.join(root, 'src/tabs/sponsor.js'), 'utf8').replace('__CONFIG__', JSON.stringify({ api: API, kinds }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0;
const is = (name, ok, more = '') => { if (!ok) failed += 1; console.log(`${ok ? 'да ' : 'НЕТ'} ${name}${more === '' ? '' : ` — ${more}`}`); };

const ID = 'abcdefghijk';
// Звук на 60 с: WAV из тишины играет в <video> без кодеков.
function wav(seconds) {
  const rate = 8000;
  const b = Buffer.alloc(44 + rate * seconds, 128);
  b.write('RIFF', 0); b.writeUInt32LE(36 + rate * seconds, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(rate * seconds, 40);
  return b;
}
const SOUND = wav(60);
const PAGE = `<!doctype html><meta charset=utf-8><body style="margin:0;background:#111"><div id="movie_player" class="html5-video-player" style="position:relative;width:854px;height:480px;background:#234">
<video src="/v.wav" style="width:100%;height:100%"></video></div><script>
window.__id='${ID}'; window.__clicks=0; const p=document.getElementById('movie_player'); p.getVideoData=()=>({video_id:window.__id}); p.addEventListener('click',()=>window.__clicks++);</script>`;
const seg = (from, to, more = {}) => ({ category: 'sponsor', actionType: 'skip', segment: [from, to], UUID: `${from}`, videoDuration: 60, ...more });

async function fake(browser, name, { segments, status = 200, url = `https://www.youtube.com/watch?v=${ID}`, id = ID }, act) {
  const context = await browser.newContext({ viewport: { width: 900, height: 520 } });
  const asked = [];
  await context.addInitScript(script());
  await context.route('**/*', async (route) => {
    const u = new URL(route.request().url());
    if (u.hostname === 'sponsor.ajay.app') {
      asked.push({ url: u.href, headers: await route.request().allHeaders() });
      const s = typeof status === 'function' ? status(asked.length) : status;
      return route.fulfill({ status: s, headers: { 'access-control-allow-origin': '*' }, contentType: 'application/json',
        body: s === 200 ? JSON.stringify([{ videoID: 'zzzzzzzzzzz', segments: [seg(0, 50)] }, { videoID: id, segments }]) : 'Not Found' });
    }
    if (u.pathname === '/v.wav') return route.fulfill({ contentType: 'audio/wav', headers: { 'accept-ranges': 'bytes' }, body: SOUND });
    return route.fulfill({ contentType: 'text/html', body: PAGE });
  });
  const page = await context.newPage();
  await page.goto(url);
  const v = {
    page, asked,
    play: (at) => page.evaluate(async (t) => { const x = document.querySelector('video'); x.currentTime = t; await x.play(); }, at),
    at: () => page.evaluate(() => document.querySelector('video').currentTime),
    note: () => page.evaluate(() => document.querySelector('[data-skip-note]')?.shadowRoot.querySelector('span').textContent || ''),
  };
  try { await act(v); } catch (e) { is(name, false, e.message); }
  await context.close();
}

// Случаи не зависят друг от друга: у каждого свой контекст, идут разом.
async function fakes(browser) {
  const all = [];
  const run = (...args) => { all.push(fake(browser, ...args)); };
  run('перемотка', { segments: [seg(2, 30)] }, async (v) => {
    await v.play(1.2);
    // Самое позднее место, которое успело прозвучать до перемотки.
    const last = await v.page.evaluate(() => new Promise((done) => {
      const x = document.querySelector('video'); let last = 0;
      const f = () => { if (x.currentTime >= 29) done(last); else { last = x.currentTime; requestAnimationFrame(f); } };
      f(); setTimeout(() => done(-1), 4000);
    }));
    is('вставка перемотана ровно с начала', last > 1.8 && last < 2.15, last);
    is('подпись в плеере', await v.note() === 'Пропущено: реклама · 0:28', await v.note());
    const hash = crypto.createHash('sha256').update(ID).digest('hex');
    const [q] = v.asked;
    is('один запрос с 4 знаками хеша, без номера ролика', v.asked.length === 1 && q.url.startsWith(`${API}/${hash.slice(0, 4)}?`) && !q.url.includes(ID), q.url);
    is('без cookie и адреса страницы', !q.headers.cookie && !q.headers.referer);
    if (process.env.SHOT) await v.page.screenshot({ path: process.env.SHOT });
    await v.page.locator('[data-skip-note] button').click();
    await wait(1200);
    const t = await v.at();
    is('«Вернуть» возвращает и больше не пропускает', t > 2.5 && t < 5, t);
    is('щелчок по кнопке до плеера не дошёл', await v.page.evaluate(() => window.__clicks) === 0);
    is('подпись убрана', await v.note() === '');
  });
  run('подряд', { segments: [seg(2, 10), seg(5, 7), seg(10.1, 20, { category: 'intro' }), seg(40, 50)] }, async (v) => {
    await v.play(3); await wait(700);
    const t = await v.at();
    is('вставки подряд — одной перемоткой', t >= 19.9 && t < 21.5, t);
    is('в подписи обе', (await v.note()).startsWith('Пропущено: реклама, заставка'), await v.note());
  });
  run('до конца', { segments: [seg(50, 60)] }, async (v) => {
    await v.play(51); await wait(900);
    is('вставка до конца — ролик закончился', await v.page.evaluate(() => document.querySelector('video').ended));
  });
  const stays = (name, opts, before = async () => {}) => run(name, opts, async (v) => {
    await before(v); await v.play(3); await wait(900);
    const t = await v.at();
    is(name, t > 3.2 && t < 6, t);
  });
  stays('реклама YouTube не тронута', { segments: [seg(2, 30)] }, (v) => v.page.evaluate(() => document.getElementById('movie_player').classList.add('ad-showing')));
  stays('ролик другой длины не тронут', { segments: [seg(2, 30, { videoDuration: 90 })] });
  stays('невыбранный вид не тронут', { segments: [seg(2, 30, { category: 'outro' })] });
  stays('меток нет (404)', { segments: [], status: 404 });
  run('повтор', { segments: [seg(2, 30)], status: (n) => (n === 1 ? 500 : 200) }, async (v) => {
    await v.play(3); await wait(5000);
    is('база ответила со второго раза', v.asked.length === 2 && await v.at() > 29, v.asked.length);
  });
  run('другой ролик', { segments: [seg(2, 30)] }, async (v) => {
    await v.page.evaluate(() => { window.__id = 'other_video'; });
    await v.play(3); await wait(600);
    const before = await v.at();
    await v.page.evaluate((id) => { window.__id = id; }, ID);
    await wait(900);
    is('следующий ролик без перезагрузки страницы', before < 5 && await v.at() > 29 && v.asked.length === 2, before);
  });
  run('embed', { segments: [seg(2, 30)], url: `https://www.youtube-nocookie.com/embed/${ID}` }, async (v) => {
    await v.page.evaluate(() => { document.getElementById('movie_player').getVideoData = undefined; });
    await v.play(3); await wait(700);
    is('встроенный плеер, номер из адреса', await v.at() > 29);
  });
  run('чужой сайт', { segments: [seg(2, 30)], url: 'https://notyoutube.com/watch?v=abcdefghijk' }, async (v) => {
    await v.play(3); await wait(700);
    is('на других сайтах скрипта нет', await v.at() < 6 && v.asked.length === 0);
  });
  await Promise.all([...all, ads(browser)]);
}

// Реклама самого YouTube: её нет в описании ролика, а пошла — перемотана.
async function ads(browser) {
  const context = await browser.newContext();
  await context.addInitScript(fs.readFileSync(path.join(root, 'src/tabs/youtube_ads.js'), 'utf8'));
  const answer = { videoDetails: { lengthSeconds: '60' }, adPlacements: [1], adSlots: [1], playerAds: [1] };
  await context.route('**/*', (route) => {
    const p = new URL(route.request().url()).pathname;
    if (p === '/v.wav') return route.fulfill({ contentType: 'audio/wav', headers: { 'accept-ranges': 'bytes' }, body: SOUND });
    if (p === '/ad.wav') return route.fulfill({ contentType: 'audio/wav', headers: { 'accept-ranges': 'bytes' }, body: wav(34) });
    if (p === '/youtubei/v1/player') return route.fulfill({ contentType: 'application/json', body: JSON.stringify(answer) });
    return route.fulfill({ contentType: 'text/html', body: `<!doctype html><script>var ytInitialPlayerResponse = ${JSON.stringify(answer)};</script>${PAGE}
<script>p.getPlayerResponse=()=>({videoDetails:{lengthSeconds:'60'}});</script>` });
  });
  const page = await context.newPage();
  await page.goto(`https://www.youtube.com/watch?v=${ID}`);
  const left = await page.evaluate(async () => {
    const keys = (o) => Object.keys(o).join();
    const url = '/youtubei/v1/player';
    return [keys(window.ytInitialPlayerResponse), keys(await (await fetch(url)).json()),
      keys(JSON.parse(await (await fetch(url)).text())), keys(JSON.parse(`{"playerResponse":${await (await fetch(url)).text()}}`).playerResponse)];
  });
  is('реклама убрана из описания ролика', left.length === 4 && left.every((k) => k === 'videoDetails'), left.join(' | '));
  is('подмену не видно по toString', await page.evaluate(() => /native code/.test(JSON.parse.toString()) && /native code/.test(Response.prototype.json.toString())));
  const run = (src) => page.evaluate(async (s) => {
    const x = document.querySelector('video');
    document.getElementById('movie_player').classList.add('ad-showing');
    x.src = s; const from = performance.now();
    x.play().catch(() => {});
    await new Promise((r) => { x.onended = r; setTimeout(r, 1500); });
    return { ended: x.ended, at: x.currentTime, ms: Math.round(performance.now() - from) };
  }, src);
  const ad = await run('/ad.wav');
  is('реклама перемотана сразу', ad.ended && ad.ms < 1000, JSON.stringify(ad));
  const own = await run('/v.wav');
  is('сам ролик на стыке не перемотан', !own.ended && own.at < 3, JSON.stringify(own));
  await context.close();
}

// Ролики, где вставки точно отмечены, ищем в самой базе по случайным началам хеша.
async function live(browser) {
  const kinds = encodeURIComponent('["sponsor"]');
  const found = [];
  for (const prefix of ['0a1b', '1234', '5c0d', 'beef', 'cafe']) {
    const r = await fetch(`${API}/${prefix}?categories=${kinds}&actionType=skip`);
    const list = r.ok ? await r.json() : [];
    console.log(`база ${prefix}: ${r.status}, роликов ${list.length}, CORS ${r.headers.get('access-control-allow-origin')}`);
    for (const v of list) for (const s of v.segments) if (s.videoDuration > 0) found.push({ id: v.videoID, s });
  }
  is('база отвечает в ожидаемом виде', found.length > 0 && found.every(({ s }) => s.actionType === 'skip' && s.segment.length === 2), found.length);
  found.sort((a, b) => b.s.votes - a.s.votes);
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'en-US' });
  await context.addInitScript(script({ sponsor: 'реклама' }));
  let skipped = 0;
  let allowed = 0;
  await Promise.all(found.slice(0, 4).map(async ({ id, s }) => {
    const page = await context.newPage();
    const answers = [];
    const blocked = [];
    page.on('response', (r) => { if (r.url().startsWith(API)) answers.push(r.status()); });
    page.on('console', (m) => { if (/Content Security Policy|ajay/i.test(m.text())) blocked.push(m.text().slice(0, 200)); });
    try {
      const doc = await page.goto(`https://www.youtube.com/watch?v=${id}`, { waitUntil: 'domcontentloaded' });
      console.log(`${id}: CSP ${JSON.stringify(doc.headers()['content-security-policy'] || '').slice(0, 300)}`);
      const probe = await page.evaluate((u) => fetch(u, { credentials: 'omit' }).then((r) => r.status, (e) => String(e)), `${API}/1234?categories=${kinds}&actionType=skip`);
      if (typeof probe === 'number') allowed += 1;
      await page.waitForSelector('#movie_player video', { state: 'attached', timeout: 15000 });
      const out = await page.evaluate(async ([from, to]) => {
        const p = document.getElementById('movie_player');
        const x = p.querySelector('video');
        const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
        x.muted = true;
        for (let i = 0; i < 25 && (p.classList.contains('ad-showing') || !(x.duration > 0)); i += 1) { p.mute?.(); p.playVideo?.(); await sleep(1000); }
        x.currentTime = Math.max(0, from - 1);
        p.playVideo?.();
        let note = '';
        for (let i = 0; i < 60 && !note; i += 1) { await sleep(200); note = p.querySelector('[data-skip-note]')?.shadowRoot.textContent || ''; }
        return { note, at: x.currentTime, to, duration: x.duration, state: p.getPlayerState?.(), error: p.querySelector('.ytp-error')?.innerText || '', why: p.getPlayerResponse?.()?.playabilityStatus?.reason || '' };
      }, s.segment);
      if (out.note) skipped += 1;
      console.log(`${id}: вставка ${s.segment}, проба ${probe}, ответы ${answers}, ${JSON.stringify(out)} ${blocked.join(' | ')}`);
      if (out.note) await page.screenshot({ path: path.join(process.env.OUT || '.', `${id}.png`) });
    } catch (e) { console.log(`${id}: ${e.message.split('\n')[0]}`); }
    await page.close();
  }));
  is('страница YouTube пускает запрос к базе', allowed > 0, allowed);
  // YouTube часто не показывает ролики машинам GitHub («Sign in to confirm you’re not a bot»).
  console.log(skipped ? `да  вставка перемотана на настоящем YouTube — роликов ${skipped}` : '??? на настоящем YouTube ни один ролик не заиграл или не перемотался');
}

(async () => {
  const browser = await chromium.launch({ ...CHROME, args: ['--autoplay-policy=no-user-gesture-required'] });
  await (LIVE ? live : fakes)(browser);
  await browser.close();
  process.exitCode = failed ? 1 : 0;
})();
