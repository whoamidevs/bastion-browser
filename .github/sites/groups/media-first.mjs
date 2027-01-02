// Первый заход на Dailymotion, когда о человеке сайт ещё ничего не помнит: плеер должен
// заиграть сразу. Сайт отказывает (403) не всякий раз, поэтому заходов много, и у обычного
// Edge считается то же самое.
const first = async (t) => {
  const { page, wait, until, mode } = t;
  const cdp = await page.context().newCDPSession(page);
  const url = page.url();
  const all = [];
  for (let i = 0; i < 20; i++) {
    await page.goto('https://example.com/').catch(() => {});
    for (const c of await page.context().cookies('https://www.dailymotion.com/')) await page.context().clearCookies({ name: c.name, domain: c.domain });
    for (const origin of ['https://www.dailymotion.com', 'https://geo.dailymotion.com']) await cdp.send('Storage.clearDataForOrigin', { origin, storageTypes: 'all' });
    await cdp.send('Network.clearBrowserCache');
    let got = null;
    // Подпись приходит в описании ролика: с чем его спросили и не из чужого ли кэша ответ.
    const told = [];
    const meta = (r) => { if (/geo\.dailymotion\.com\/videos\/\w+(\?|$)/.test(r.url())) told.push((async () => { const q = await r.request().allHeaders(); const a = await r.allHeaders(); const text = await r.text().catch(() => ''); return { ask: Object.fromEntries(Object.entries(q).filter(([k]) => /^x-dm|^sec-ch-ua$|gpc|accept-language|^priority/.test(k))), cookie: (q.cookie || '').replace(/v1st=(\w{4})\w*/, 'v1st=$1'), cache: a['x-cache'], age: a.age, control: a['cache-control'], vary: a.vary, pop: a['x-amz-cf-pop'], date: a.date, secs: [...text.matchAll(/sec=([\w-]{8})/g)].map((m) => m[1]).join(), at: Math.round(r.request().timing().startTime) % 1e6, took: Math.round(r.request().timing().responseEnd) }; })().catch((e) => String(e).slice(0, 80))); };
    page.on('response', meta);
    const seen = async (r) => { if (/cdndirector.*\.m3u8/.test(r.url()) && !got) got = { status: r.status(), url: r.url(), frame: r.frame() }; };
    page.on('response', seen);
    page.goto(url, { waitUntil: 'commit' }).catch(() => {});
    await until(() => got, 12000);
    page.off('response', seen);
    // Отказали — та же подпись ещё раз: дело в ней самой или в случае.
    const again = got?.status >= 400 ? await got.frame.evaluate(async (u) => { const out = []; for (let n = 0; n < 3; n++) { out.push(await fetch(u, { credentials: 'include' }).then((r) => r.status, (e) => String(e))); await new Promise((d) => setTimeout(d, 700)); } return out; }, got.url).catch((e) => String(e).slice(0, 80)) : '';
    // Сыграл ли ролик после отказа сам.
    if (again) { await wait(3000); const plays = await got.frame.evaluate(() => [...document.querySelectorAll('video')].some((v) => v.currentTime > 0)).catch(() => null); console.log(`  ${mode} отказ на ${i}: ещё раз ${again}, играет ${plays}`); }
    page.off('response', meta);
    for (const m of await Promise.all(told)) console.log(`  ${mode} ${i} ${got?.status} подпись ${/sec=([\w-]{8})/.exec(got?.url)?.[1]} ${JSON.stringify(m)}`);
    all.push(got?.status ?? 0);
  }
  console.log(`  ${mode} заходы: ${all.join(' ')}`);
  return { refused: all.filter((s) => s >= 400).length };
};
export default [0, 1].map((half) => ({ name: `dailymotion-first${half}`, url: 'https://www.dailymotion.com/video/x8rgj7a', limit: 300000, steps: first }));
