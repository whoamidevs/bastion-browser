// Первый заход на Dailymotion, когда о человеке сайт ещё ничего не помнит: плеер должен
// заиграть сразу, а не только после перезагрузки страницы. Заодно — какая защита мешает.
// По одной: вся защита выключена, кроме названной.
const NONE = { adblock: false, shield: true, sponsor: false, strip_tracking: false, shield_counters: false, shield_telemetry: false, shield_recorders: false, shield_gpc: false, shield_traits: false, shield_edge: false, shield_window: 'real', shield_trail: 'keep', shield_origin: false, shield_prompts: false };
const ALONE = [
  { ничего: {}, gpc: { shield_gpc: true }, edge: { shield_edge: true }, traits: { shield_traits: true }, window: { shield_window: 'hide' }, adblock: { adblock: true } },
  { trail: { shield_trail: 'trackers' }, origin: { shield_origin: true }, prompts: { shield_prompts: true }, sponsor: { sponsor: true }, strip: { strip_tracking: true }, lists: { adblock: true, shield_counters: true, shield_telemetry: true, shield_recorders: true } },
];
const first = (half) => async (t) => {
  const { page, wait, until, mode, edge, ipc } = t;
  const cdp = await page.context().newCDPSession(page);
  const url = page.url();
  const row = { ok: true };
  for (let i = 0; i < 5; i++) {
    for (const [name, off] of Object.entries(mode === 'default' ? ALONE[half] : { все: {} })) {
      if (mode === 'default') { await ipc({ cmd: 'save_settings', settings: { appearance: {}, double_search: false, sleep_minutes: 0, live_tabs: 0, onboarded: true, check_updates: false, ...NONE, ...off } }); }
      await page.goto('https://example.com/').catch(() => {});
      await wait(name === 'adblock' || name === 'lists' ? 3000 : 1500);
      for (const c of await page.context().cookies('https://www.dailymotion.com/')) await page.context().clearCookies({ name: c.name, domain: c.domain });
      for (const origin of ['https://www.dailymotion.com', 'https://geo.dailymotion.com']) await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
      await cdp.send('Network.clearBrowserCache');
      let got = null;
      const where = [];
      const seen = async (r) => { if (/dailymotion\.com\/(videos\/\w+$|cdn\/manifest\/video)/.test(r.url())) { const s = await r.serverAddr().catch(() => null); where.push(`${new URL(r.url()).host.split('.')[0]}@${s?.ipAddress}`); } if (/cdndirector.*\.m3u8/.test(r.url()) && got === null) { got = r.status(); if (got >= 400) { const a = await r.allHeaders().catch(() => ({})); got += ` код ${a['x-error-code']} повтор ${a['x-retry']} ${a['cf-cache-status']}`; } } };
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
      if (!i) for (const a of asks) console.log(`    ${mode} ${JSON.stringify(a)}`);
      console.log(`  ${mode} только «${name}»: ${got} ${where.join(' ')}`);
      if (got !== 200) row.ok = false;
    }
  }
  return row;
};
export default [0, 1].map((half) => ({ name: `dailymotion-first${half}`, url: 'https://www.dailymotion.com/video/x8rgj7a', limit: 400000, steps: first(half) }));
