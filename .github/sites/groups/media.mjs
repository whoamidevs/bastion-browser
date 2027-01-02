// Видео, музыка, стримы: находится ли плеер, идёт ли время, разворачивается ли на весь экран
// и возвращается ли назад, узнаёт ли островок вкладку с видео, когда с неё ушли.

/// Самый заметный плеер во всех фреймах, заглядывая в закрытые от querySelector веб-компоненты.
const probe = () => {
  const list = [];
  const walk = (root) => {
    list.push(...root.querySelectorAll('video,audio'));
    for (const e of root.querySelectorAll('*')) if (e.shadowRoot) walk(e.shadowRoot);
  };
  walk(document);
  const score = (m) => m.clientWidth * m.clientHeight + (m.paused ? 0 : 1e7) + (m.readyState ? 1 : 0);
  const m = list.sort((a, b) => score(b) - score(a))[0];
  if (!m) return null;
  window.__m = m;
  return { score: score(m), tag: m.tagName, w: m.clientWidth, h: m.clientHeight, ready: m.readyState, paused: m.paused, time: m.currentTime, muted: m.muted, error: m.error && `${m.error.code} ${m.error.message}`.slice(0, 120), shadow: m.getRootNode() !== document, net: m.networkState };
};
async function best(page) {
  let top = null;
  for (const frame of page.frames()) {
    const info = await Promise.race([frame.evaluate(probe).catch(() => null), new Promise((r) => setTimeout(r, 3000, null))]);
    if (info && (!top || info.score > top.score)) top = { frame, ...info };
  }
  return top;
}
const press = async (page, selectors, t) => {
  for (const css of [].concat(selectors || [])) {
    for (const frame of page.frames()) {
      const e = await frame.$(css).catch(() => null);
      if (e && await e.isVisible().catch(() => false)) {
        if (await e.click({ timeout: 4000 }).then(() => true, () => false)) { t.note('нажато', css); return css; }
      }
    }
  }
  return null;
};
const COOKIES = ['#onetrust-accept-btn-handler', 'button:has-text("Accept all")', 'button:has-text("Accept All")', 'button:has-text("Reject all")', 'button:has-text("I Accept")'];

const player = ({ consent = true, before, play, full, island = true, after } = {}) => async (t) => {
  const { page, wait, until } = t;
  const out = {};
  const log = (...a) => console.log(`  ${t.mode} ${new URL(page.url()).hostname}:`, ...a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))));
  if (consent) await press(page, COOKIES, t);
  if (before) { await before(t, log); await wait(4000); }
  let m = await best(page);
  if (!m || m.paused) { const hit = await press(page, play, t); log('играть:', hit); await wait(4000); m = await best(page); }
  if (m?.paused) { await m.frame.evaluate(() => window.__m.play().catch((e) => String(e).slice(0, 100))).then((e) => e && log('play():', e), () => {}); await wait(3000); m = await best(page); }
  out.found = !!m;
  if (!m) { log('плеера нет; фреймы', page.frames().map((f) => f.url().slice(0, 90)).slice(0, 8)); return out; }
  const from = m.time;
  await wait(3000);
  m = await best(page) || m;
  out.plays = m.time !== from && !m.paused;
  const { frame, score, ...seen } = m;
  log('плеер', { ...seen, frame: frame.url().slice(0, 80), from });
  await t.shot('play');
  if (m.tag === 'VIDEO') {
    const size = () => page.evaluate(() => [innerWidth, innerHeight, screen.width, screen.height]);
    const was = await size();
    const hit = full && await press(page, full, t);
    if (!hit) await frame.evaluate(() => window.__m.requestFullscreen().catch((e) => String(e))).then((e) => e && log('fullscreen:', e), (e) => log('fullscreen:', String(e).slice(0, 100)));
    await wait(1500);
    const on = await size();
    out.full = await page.evaluate(() => !!document.fullscreenElement).catch(() => null);
    await t.shot('full');
    await page.evaluate(() => document.fullscreenElement && document.exitFullscreen()).catch(() => {});
    await wait(1500);
    const back = await size();
    out.back = back[0] === was[0] && back[1] === was[1];
    log('полный экран', { hit, was, on, back });
  }
  if (after) Object.assign(out, await after(t, m, log));
  // Островок: уходим на другую вкладку — интерфейс должен узнать о видео, а звук идти дальше.
  if (!t.edge && island && out.plays) {
    await frame.evaluate(() => { window.__m.muted = false; window.__m.volume = 1; }).catch(() => {});
    await t.shell.evaluate(() => { const b = window.bastion; if (!b.__was) { b.__was = b.media; b.media = (x) => { window.__said = x; b.__was(x); }; } window.__said = null; }).catch((e) => log('обёртка', String(e).slice(0, 80)));
    const tab = (await t.tabs()).find((x) => x.id !== t.id);
    await t.ipc({ cmd: 'activate_tab', id: tab.id });
    await wait(2500);
    const before = (await best(page))?.time;
    await t.ipc({ cmd: 'media', id: t.id });
    await wait(1500);
    const isl = await t.shell.evaluate(() => ({ said: window.__said, text: document.querySelector('.isl')?.innerText.trim().slice(0, 80), cls: document.querySelector('.isl')?.className, loud: [...document.querySelectorAll('#tablist .tab')].map((e) => e.className) }));
    const later = await best(page);
    // Видео во встроенном плеере с чужого сайта островку не видно — так и задумано.
    if (frame === page.mainFrame() && m.tag === 'VIDEO' && m.w >= 200) out.island = / on\b/.test(isl.cls);
    log('островок', isl, 'время', before, later?.time, later?.paused ? 'пауза' : '');
    await t.ipc({ cmd: 'activate_tab', id: t.id });
    await wait(800);
  }
  if (t.edge && island && out.plays && frame === page.mainFrame() && m.tag === 'VIDEO' && m.w >= 200) out.island = true;
  return out;
};
/// Открыть первую ссылку, подходящую под css.
const follow = (css) => async ({ page, until }, log) => {
  const url = await until(() => page.evaluate((c) => [...document.querySelectorAll(c)].find((a) => a.getClientRects().length)?.href, css), 10000);
  log('ссылка', url);
  if (url) await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(() => {});
};

/// Что браузер обещает плеерам: кодеки, защищённое видео, автозапуск без щелчка.
const abilities = async (t) => {
  const { page } = t;
  const can = await page.evaluate(async () => {
    const type = (x) => MediaSource.isTypeSupported(x);
    const keys = async (name, type, robustness) => navigator.requestMediaKeySystemAccess(name, [{ initDataTypes: ['cenc'], videoCapabilities: [{ contentType: type, robustness }] }]).then((a) => a.createMediaKeys()).then(() => 'есть', (e) => e.name);
    const avc = 'video/mp4; codecs="avc1.640028"';
    return {
      avc: type(avc), hevc: type('video/mp4; codecs="hvc1.1.6.L93.B0"'), av1: type('video/mp4; codecs="av01.0.05M.08"'), vp9: type('video/webm; codecs="vp9"'), aac: type('audio/mp4; codecs="mp4a.40.2"'), ac3: type('audio/mp4; codecs="ec-3"'), hls: document.createElement('video').canPlayType('application/vnd.apple.mpegurl'),
      widevine: await keys('com.widevine.alpha', avc, 'SW_SECURE_CRYPTO'), playready: await keys('com.microsoft.playready.recommendation', avc, '2000'), clearkey: await keys('org.w3.clearkey', avc, ''),
      pip: document.pictureInPictureEnabled, docpip: 'documentPictureInPicture' in window, full: document.fullscreenEnabled, remote: 'RemotePlayback' in window, cast: !!window.chrome?.cast, presentation: 'PresentationRequest' in window, session: 'mediaSession' in navigator, sink: 'setSinkId' in HTMLMediaElement.prototype,
      hdr: matchMedia('(dynamic-range: high)').matches, info: await navigator.mediaCapabilities.decodingInfo({ type: 'media-source', video: { contentType: avc, width: 1920, height: 1080, bitrate: 5e6, framerate: 30 } }).then((i) => i.supported),
    };
  });
  // Без «щелчка»: page.evaluate считается щелчком, поэтому напрямую и на свежей странице.
  await page.goto('https://example.com/', { waitUntil: 'load' });
  const cdp = await page.context().newCDPSession(page);
  const wav = '(() => { const n = 8000, b = new Uint8Array(44 + n).fill(128), d = new DataView(b.buffer); const s = (o, t) => [...t].forEach((c, i) => { b[o + i] = c.charCodeAt(0); }); s(0, "RIFF"); d.setUint32(4, 36 + n, true); s(8, "WAVEfmt "); d.setUint32(16, 16, true); d.setUint16(20, 1, true); d.setUint16(22, 1, true); d.setUint32(24, 8000, true); d.setUint32(28, 8000, true); d.setUint16(32, 1, true); d.setUint16(34, 8, true); s(36, "data"); d.setUint32(40, n, true); return new Audio(URL.createObjectURL(new Blob([b], { type: "audio/wav" }))); })()';
  const { result } = await cdp.send('Runtime.evaluate', { expression: `${wav}.play().then(() => 'играет', (e) => e.name)`, awaitPromise: true, returnByValue: true, userGesture: false });
  can.autoplay = result.value;
  return can;
};

export default [
  { name: 'abilities', url: 'https://plyr.io/', steps: abilities },
  { name: 'youtube-watch', url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', steps: player({ play: '.ytp-large-play-button', full: '.ytp-fullscreen-button' }) },
  { name: 'youtube-search', url: 'https://www.youtube.com/', steps: async ({ page, wait }) => { await page.fill('input[name=search_query]', 'big buck bunny'); await page.keyboard.press('Enter'); await wait(6000); return { results: await page.$$eval('ytd-video-renderer', (l) => l.length > 3), menu: await page.click('#guide-button').then(() => wait(1000)).then(() => page.$$eval('ytd-guide-entry-renderer', (l) => l.length > 3)) }; } },
  { name: 'youtube-embed', url: 'https://www.w3schools.com/html/html_youtube.asp', steps: player({ play: '.ytp-large-play-button' }) },
  { name: 'ytmusic', url: 'https://music.youtube.com/', steps: async ({ page, wait }) => { await page.click('ytmusic-search-box', { timeout: 8000 }); await page.keyboard.type('mozart'); await page.keyboard.press('Enter'); await wait(6000); return { rows: await page.$$eval('ytmusic-responsive-list-item-renderer', (l) => l.length > 3) }; } },
  { name: 'twitch', url: 'https://www.twitch.tv/directory/all', limit: 90000, steps: player({ before: follow('a[data-a-target="preview-card-image-link"]'), play: ['[data-a-target="content-classification-gate-overlay-start-watching-button"]', '[data-a-target="player-play-pause-button"]'], full: '[data-a-target="player-fullscreen-button"]' }) },
  { name: 'vimeo', url: 'https://vimeo.com/76979871', steps: player({ play: ['button[data-play-button]', 'button[aria-label="Play"]'], full: 'button[aria-label*="ullscreen"]' }) },
  { name: 'vimeo-embed', url: 'https://plyr.io/#vimeo', steps: player({ play: '.plyr__control--overlaid', full: 'button[data-plyr=fullscreen]' }) },
  { name: 'dailymotion', url: 'https://www.dailymotion.com/video/x8rgj7a', limit: 90000, steps: player({ island: false, before: async ({ page }, log) => { page.on('response', (r) => { if (/\.m3u8/.test(r.url())) log(`${r.status()} ${r.statusText()}`, r.url().slice(0, 900), r.request().headers().referer || ''); }); await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {}); await page.waitForTimeout(6000); }, play: ['button[aria-label*="lay"]'] }) },
  { name: 'rutube', url: 'https://rutube.ru/', limit: 90000, steps: player({ before: follow('a[href*="/video/"]'), play: ['button[aria-label*="оспроизв"]', 'button[aria-label*="lay"]'] }) },
  { name: 'vkvideo', url: 'https://vkvideo.ru/', limit: 90000, steps: player({ before: follow('a[href*="/video-"]'), play: ['.videoplayer_btn_play', '[data-testid*="play"]'] }) },
  { name: 'okvideo', url: 'https://ok.ru/video', limit: 90000, steps: player({ before: follow('a[href*="/video/"]') }) },
  { name: 'soundcloud', url: 'https://soundcloud.com/forss/flickermood', steps: player({ play: ['a.playButton', 'button.sc-button-play', '.soundTitle__playButton'], after: async ({ page, wait }, m, log) => { const at = () => page.$eval('.playbackTimeline__timePassed span:last-child', (e) => e.textContent).catch(() => null); const a = await at(); await wait(3000); const b = await at(); log('время', a, b); return { moves: a !== b }; } }) },
  { name: 'spotify', url: 'https://open.spotify.com/album/4aawyAB9vmqN3uQ7FjRGTy', steps: async (t) => { const { page, wait } = t; const keys = await page.evaluate(() => navigator.requestMediaKeySystemAccess('com.widevine.alpha', [{ initDataTypes: ['cenc'], audioCapabilities: [{ contentType: 'audio/mp4; codecs="mp4a.40.2"' }] }]).then(() => 'есть', (e) => e.name)); const rows = await page.$$eval('[data-testid=tracklist-row]', (l) => l.length > 3); await press(page, '[data-testid=play-button]', t); await wait(3000); const text = await page.evaluate(() => document.body.innerText); return { keys, rows, asks: /sign up|log in/i.test(text), unsupported: /not supported|enable/i.test(text) }; } },
  { name: 'spotify-embed', url: 'https://open.spotify.com/embed/track/11dFghVXANMlKmJXsNCbNl', steps: player({ play: '[data-testid=play-pause-button]', after: async ({ page, wait }) => { const at = () => page.evaluate(() => document.body.innerText.match(/\d+:\d\d/g)?.join()); const a = await at(); await wait(3000); return { moves: a !== await at() }; } }) },
  { name: 'bandcamp', url: 'https://c418.bandcamp.com/album/minecraft-volume-alpha', steps: player({ play: '.playbutton' }) },
  { name: 'ted', url: 'https://www.ted.com/talks/tim_urban_inside_the_mind_of_a_master_procrastinator', steps: player({ play: ['button[aria-label*="lay"]', '#media-player button'] }) },
  { name: 'tiktok', url: 'https://www.tiktok.com/@tiktok', steps: async ({ page }) => ({ videos: await page.$$eval('a[href*="/video/"]', (l) => l.length > 3) }) },
  { name: 'netflix', url: 'https://www.netflix.com/', steps: async ({ page, wait }) => { const faq = await page.$('[data-uia*=faq] button, button[data-uia*=accordion], li button'); await faq?.click().catch(() => {}); await wait(800); return { faq: !!faq, open: await page.$$eval('[aria-expanded=true]', (l) => l.length > 0) }; } },
  { name: 'kinopoisk', url: 'https://www.kinopoisk.ru/', steps: async ({ page, wait, mode }) => { page.on('response', (r) => { if (r.status() >= 400) console.log(`  ${mode} кинопоиск ${r.status()} ${r.statusText()} ${r.url().slice(0, 160)}`); }); await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {}); await wait(6000); for (let i = 0; i < 5; i++) { await page.mouse.wheel(0, 700); await wait(700); } await page.mouse.wheel(0, -9000); await wait(2000); const r = await page.evaluate(() => ({ text: document.body.innerText.length, films: new Set([...document.querySelectorAll('a[href*="/film/"]')].map((a) => a.pathname)).size })); console.log(`  ${mode} кинопоиск`, JSON.stringify(r)); return { films: r.films > 5 }; } },
  { name: 'archive', url: 'https://archive.org/details/BigBuckBunny_124', steps: player({ play: ['.jw-icon-display', '.jw-display-icon-display'] , full: '.jw-icon-fullscreen' }) },
  { name: 'radio', url: 'https://somafm.com/player/#/now-playing/groovesalad', steps: player({ play: ['button.btn-play', '.fa-play', 'button[title*="lay"]'] }) },
  { name: 'imdb', url: 'https://www.imdb.com/title/tt0111161/', steps: player({ before: follow('a[href*="/video/vi"]'), play: ['.jw-icon-display', 'button[aria-label*="lay"]'] }) },
  { name: 'tmdb', url: 'https://www.themoviedb.org/movie/278-the-shawshank-redemption', steps: player({ before: async (t) => press(t.page, 'a.play_trailer', t), play: '.ytp-large-play-button' }) },
  { name: 'applemusic', url: 'https://music.apple.com/us/album/thriller/269572838', steps: player({ play: ['button[data-testid="play-button"]', 'button[aria-label="Play"]', 'button[aria-label="Preview"]', '[data-testid="click-action"]'] }) },
  { name: 'mixcloud', url: 'https://www.mixcloud.com/discover/', steps: player({ play: ['button[aria-label="Play"]', 'button[aria-label*="lay"]'] }) },
  { name: 'shaka', url: 'https://bitmovin.com/demos/drm', steps: player({ play: ['.bmpui-ui-hugeplaybacktogglebutton', 'button[aria-label*="lay"]'] }) },
  { name: 'videojs', url: 'https://videojs.com/', steps: player({ play: ['.vjs-big-play-button', 'button[aria-label*="lay"]'], full: '.vjs-fullscreen-control' }) },
];
