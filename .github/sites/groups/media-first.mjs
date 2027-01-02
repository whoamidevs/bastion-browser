// Первый заход на Dailymotion, когда о человеке сайт ещё ничего не помнит: плеер должен
// заиграть сразу, а не только после перезагрузки страницы. Заодно — какая защита мешает.
const OFF = { все: {}, adblock: { adblock: false }, shield: { shield: false }, sponsor: { sponsor: false }, strip: { strip_tracking: false }, counters: { shield_counters: false }, telemetry: { shield_telemetry: false }, recorders: { shield_recorders: false }, gpc: { shield_gpc: false }, traits: { shield_traits: false }, edge: { shield_edge: false }, window: { shield_window: 'real' }, trail: { shield_trail: 'keep' }, origin: { shield_origin: false }, prompts: { shield_prompts: false } };
const ON = { adblock: true, shield: true, sponsor: true, strip_tracking: true, shield_counters: true, shield_telemetry: true, shield_recorders: true, shield_gpc: true, shield_traits: true, shield_edge: true, shield_window: 'hide', shield_trail: 'trackers', shield_origin: true, shield_prompts: true };
const first = async (t) => {
  const { page, wait, until, mode, edge, ipc } = t;
  const cdp = await page.context().newCDPSession(page);
  const url = page.url();
  const row = { ok: true };
  for (let i = 0; i < 2; i++) {
    for (const [name, off] of Object.entries(mode === 'default' ? OFF : { все: {} })) {
      if (mode === 'default') { await ipc({ cmd: 'save_settings', settings: { appearance: {}, double_search: false, sleep_minutes: 0, live_tabs: 0, onboarded: true, check_updates: false, ...ON, ...off } }); }
      await page.goto('https://example.com/').catch(() => {});
      await wait(name === 'все' ? 4000 : 1500);
      for (const c of await page.context().cookies('https://www.dailymotion.com/')) await page.context().clearCookies({ name: c.name, domain: c.domain });
      for (const origin of ['https://www.dailymotion.com', 'https://geo.dailymotion.com']) await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
      await cdp.send('Network.clearBrowserCache');
      let got = null;
      const seen = async (r) => { if (/cdndirector.*\.m3u8/.test(r.url()) && got === null) { got = r.status(); if (got >= 400) got += ` ${(await r.text().catch((e) => String(e))).slice(0, 200)} ${JSON.stringify(await r.allHeaders().catch(() => ({}))).slice(0, 300)}`; } };
      page.on('response', seen);
      page.goto(url, { waitUntil: 'commit' }).catch(() => {});
      await until(() => got, 15000);
      await wait(300);
      page.off('response', seen);
      console.log(`  ${mode} выключено «${name}»: ${got}`);
      if (name === 'все' && got !== 200) row.ok = false;
    }
  }
  return row;
};
export default [{ name: 'dailymotion-first', url: 'https://www.dailymotion.com/video/x8rgj7a', limit: 400000, steps: first }];
