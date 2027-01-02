// Первый заход на Dailymotion, когда о человеке сайт ещё ничего не помнит: плеер должен
// заиграть сразу, а не только после перезагрузки страницы.
const first = async (t) => {
  const { page, wait, mode } = t;
  const log = (...a) => console.log(`  ${mode}:`, ...a);
  const jar = async () => (await page.context().cookies('https://www.dailymotion.com/')).map((c) => `${c.name}=${c.value.slice(0, 14)}@${c.domain}`).join(' ');
  log('cookie после первого захода', await jar());
  const answers = [];
  for (let i = 0; i < 2; i++) {
    for (const c of await page.context().cookies('https://www.dailymotion.com/')) await page.context().clearCookies({ name: c.name, domain: c.domain });
    log('стёрли', await jar());
    const seen = async (r) => {
      if (!/cdndirector|geo\.dailymotion\.com\/(video|player)|metadata|dmxleo|graphql.*token|oauth/.test(r.url())) return;
      const [q, a] = await Promise.all([r.request().allHeaders(), r.allHeaders()]).catch(() => [{}, {}]);
      log(r.status(), r.request().method(), r.url().slice(0, 420), '| cookie:', (q.cookie || '').slice(0, 300), '| gpc:', q['sec-gpc'], '| ref:', q.referer, '| ua:', q['user-agent'], q['sec-ch-ua'], '| ставит:', (a['set-cookie'] || '').slice(0, 300));
      if (/cdndirector/.test(r.url())) answers.push(r.status());
    };
    page.on('response', seen);
    await page.reload({ waitUntil: 'domcontentloaded' }).catch(() => {});
    await wait(9000);
    page.off('response', seen);
    log('стало', await jar());
  }
  const row = {};
  row.ok = answers.length > 0 && answers.every((s) => s < 400);
  return row;
};
export default [{ name: 'dailymotion-first', url: 'https://www.dailymotion.com/video/x8rgj7a', limit: 80000, steps: first }];
