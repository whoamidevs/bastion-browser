// Первый заход на Dailymotion, когда о человеке сайт ещё ничего не помнит: плеер должен
// заиграть сразу, а не только после перезагрузки страницы. Заодно — какая защита мешает.
const OFF = { все: {}, origin: { shield_origin: false }, prompts: { shield_prompts: false }, telemetry: { shield_telemetry: false } };
const ON = { adblock: true, shield: true, sponsor: true, strip_tracking: true, shield_counters: true, shield_telemetry: true, shield_recorders: true, shield_gpc: true, shield_traits: true, shield_edge: true, shield_window: 'hide', shield_trail: 'trackers', shield_origin: true, shield_prompts: true };
const first = async (t) => {
  const { page, wait, until, mode, edge, ipc } = t;
  const cdp = await page.context().newCDPSession(page);
  const url = page.url();
  const row = { ok: true };
  for (let i = 0; i < 7; i++) {
    for (const [name, off] of Object.entries(mode === 'default' ? OFF : { все: {} })) {
      if (mode === 'default') { await ipc({ cmd: 'save_settings', settings: { appearance: {}, double_search: false, sleep_minutes: 0, live_tabs: 0, onboarded: true, check_updates: false, ...ON, ...off } }); }
      await page.goto('https://example.com/').catch(() => {});
      await wait(name === 'все' ? 4000 : 1500);
      for (const c of await page.context().cookies('https://www.dailymotion.com/')) await page.context().clearCookies({ name: c.name, domain: c.domain });
      for (const origin of ['https://www.dailymotion.com', 'https://geo.dailymotion.com']) await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
      await cdp.send('Network.clearBrowserCache');
      let got = null;
      const seen = async (r) => { if (/cdndirector.*\.m3u8/.test(r.url()) && got === null) { got = r.status(); if (got >= 400) { const a = await r.allHeaders().catch(() => ({})); got += ` код ${a['x-error-code']} повтор ${a['x-retry']} ${a['cf-cache-status']}`; } } };
      // Порядок запросов плеера и то, с чем они ушли: подпись ролика сайт выдаёт под них.
      const asks = [];
      const began = Date.now();
      const asked = async (r) => { if (!/dailymotion\.com\/(videos\/|cdn\/|player\/[^.]*\.html|v2\/token)/.test(r.url())) return; const row = { at: Date.now() - began, url: r.url().replace(/^https:\/\//, '').slice(0, 60), sec: /sec=([^&]*)/.exec(r.url())?.[1].length }; asks.push(row); const h = await r.allHeaders().catch(() => ({})); row.v1st = /v1st=(\w{6})/.exec(h.cookie || '')?.[1]; row.ts = /\bts=(\d+)/.exec(h.cookie || '')?.[1]; row.ref = h.referer; row.more = Object.keys(h).filter((k) => !/^(:|accept|cookie|referer|user-agent|sec-fetch|priority|origin)/.test(k)).join(); };
      page.on('request', asked);
      page.on('response', seen);
      page.goto(url, { waitUntil: 'commit' }).catch(() => {});
      await until(() => got, 15000);
      await wait(300);
      page.off('response', seen);
      page.off('request', asked);
      if (i < 3) for (const a of asks) console.log(`    ${mode} ${JSON.stringify(a)}`);
      console.log(`  ${mode} выключено «${name}»: ${got}`);
      if (name === 'все' && got !== 200) row.ok = false;
    }
  }
  return row;
};
export default [{ name: 'dailymotion-first', url: 'https://www.dailymotion.com/video/x8rgj7a', limit: 400000, steps: first }];
