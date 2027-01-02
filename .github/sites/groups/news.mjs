// Новости, справочники, поиск: окна согласия, прокрутка, щелчок по ссылке, что скрыто
// правилами и не пропало ли содержимое, поиск.

/// Что наши правила скрыли из содержимого (в Edge листа нет — пусто) и видно ли текст на полотне.
export const state = () => {
  const ours = [];
  for (const sheet of document.adoptedStyleSheets) for (const rule of sheet.cssRules) {
    if (!/display:\s*none\s*!important/.test(rule.cssText) || !rule.selectorText || sheet.cssRules.length > 4000) continue;
    for (const el of document.querySelectorAll(rule.selectorText)) {
      const text = (el.textContent || '').trim().length;
      if (text < 300 && !el.querySelector('video') && el.localName !== 'body') continue;
      if (ours.length < 5) ours.push(`${el.localName}#${el.id}.${String(el.className).slice(0, 60)}(${text}) ${(el.innerText || el.textContent).trim().replace(/\s+/g, ' ').slice(0, 50)}`);
    }
  }
  const of = (e) => getComputedStyle(e);
  if (!document.body) return { ours: [], canvas: 'нет body', fixed: [] };
  const canvas = of(document.documentElement).backgroundColor + ' ' + of(document.body).backgroundColor + ' ' + of(document.body).color + ' ' + of(document.documentElement).colorScheme;
  const fixed = [...document.querySelectorAll('body *')].filter((e) => {
    const s = of(e); if (s.position !== 'fixed' || s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.05) return false;
    const r = e.getBoundingClientRect(); return r.width > innerWidth * 0.7 && r.height > innerHeight * 0.7 && r.top < innerHeight && r.left < innerWidth;
  }).map((e) => `${e.localName}#${e.id}.${String(e.className).slice(0, 50)} ${of(e).pointerEvents} ${of(e).backgroundColor}`).slice(0, 4);
  return { ours, canvas, fixed };
};

/// Прокрутка колесом и щелчок по видимой ссылке на статью.
const read = async ({ page, wait, until, note }) => {
  const seen = await page.evaluate(state).catch((e) => ({ сломалось: String(e).slice(0, 100) }));
  note(seen);
  await page.mouse.move(800, 600);
  for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 500); await wait(250); }
  await wait(600);
  const y = await page.evaluate(() => Math.round(scrollY || Math.max(0, ...[...document.querySelectorAll('body, body > *, body > * > *, main')].map((e) => e.scrollTop))));
  const link = await page.evaluate(() => {
    let covered = null;
    for (const a of document.links) {
      const r = a.getBoundingClientRect();
      if (r.width < 60 || r.height < 12 || r.top < 80 || r.bottom > innerHeight - 40 || r.left < 0) continue;
      const u = new URL(a.href, location.href);
      if (u.hostname !== location.hostname || u.pathname.length < 12 || u.pathname === location.pathname || a.target === '_blank') continue;
      const x = r.left + Math.min(r.width / 2, 200); const y2 = r.top + r.height / 2;
      const hit = document.elementFromPoint(x, y2);
      const ok = hit && (a.contains(hit) || hit.contains(a) || hit.closest('a') === a);
      // Накрытую ссылку берём, только если другой нет: карточки бывают накрыты и сами собой.
      if (!ok && !covered) covered = { x, y: y2, href: a.href, over: hit ? `${hit.localName}#${hit.id}.${String(hit.className).slice(0, 60)}` : 'ничего' };
      if (!ok) continue;
      return { x, y: y2, href: a.href, over: '' };
    }
    return covered;
  });
  let went = null;
  if (link) {
    const from = page.url();
    await page.mouse.click(link.x, link.y);
    went = !!(await until(() => page.url() !== from, 9000));
    if (!went) note('не ушёл', link);
    else {
      await page.waitForLoadState('domcontentloaded', { timeout: 12000 }).catch(() => {});
      await wait(3000);
      note('статья', page.url().slice(0, 120), await page.evaluate(state).catch(() => null), await page.evaluate(() => ({ text: document.body.innerText.length, p: [...document.querySelectorAll('p')].filter((p) => p.offsetHeight).length, video: document.querySelectorAll('video').length, lock: getComputedStyle(document.body).overflowY + '/' + getComputedStyle(document.documentElement).overflowY })).catch(() => null));
    }
  }
  const row = { прокрутка: y > 600, ссылка: link ? went : 'нет', закрыта: link?.over || '', своё: seen.ours?.length ? seen.ours : undefined, слои: seen.fixed, полотно: seen.canvas };
  return row;
};
export const list = (names) => Object.entries(names).map(([name, url]) => ({ name, url, wait: 5000, steps: read }));

/// Поиск через поле сайта: подсказки и выдача.
export const search = (field, hint, results) => async (t) => {
  const { page, until, wait, note } = t;
  const box = page.locator(field).first();
  await box.click({ timeout: 8000 });
  await page.keyboard.type('озеро байкал', { delay: 60 });
  const hints = hint ? !!(await until(() => page.locator(hint).first().isVisible(), 5000)) : undefined;
  await page.keyboard.press('Enter');
  const found = await until(async () => (await page.locator(results).count()) > 2, 12000);
  await wait(1000);
  note(page.url().slice(0, 150), await page.evaluate(state).catch(() => null));
  await t.shot('results');
  return { подсказки: hints, выдача: !!found };
};

export default [
  ...list({
    bbc: 'https://www.bbc.com/', cnn: 'https://edition.cnn.com/', guardian: 'https://www.theguardian.com/international', nyt: 'https://www.nytimes.com/',
    spiegel: 'https://www.spiegel.de/', lemonde: 'https://www.lemonde.fr/', elpais: 'https://elpais.com/', corriere: 'https://www.corriere.it/',
    bild: 'https://www.bild.de/', zeit: 'https://www.zeit.de/index', lefigaro: 'https://www.lefigaro.fr/', repubblica: 'https://www.repubblica.it/', nos: 'https://nos.nl/', onet: 'https://www.onet.pl/',
    elmundo: 'https://www.elmundo.es/', marca: 'https://www.marca.com/', welt: 'https://www.welt.de/', heise: 'https://www.heise.de/', leparisien: 'https://www.leparisien.fr/', wp: 'https://www.wp.pl/',
    rbc: 'https://www.rbc.ru/', lenta: 'https://lenta.ru/', ria: 'https://ria.ru/', habr: 'https://habr.com/ru/articles/', pikabu: 'https://pikabu.ru/', dzen: 'https://dzen.ru/', vc: 'https://vc.ru/',
    medium: 'https://medium.com/tag/programming', substack: 'https://substack.com/browse/technology', stackoverflow: 'https://stackoverflow.com/questions/11227809/why-is-processing-a-sorted-array-faster-than-processing-an-unsorted-array',
    quora: 'https://www.quora.com/What-is-the-best-way-to-learn-programming', fandom: 'https://minecraft.fandom.com/wiki/Creeper', weather: 'https://weather.com/', gismeteo: 'https://www.gismeteo.ru/weather-moscow-4368/', yahoo: 'https://www.yahoo.com/', reuters: 'https://www.reuters.com/',
  }),
  { name: 's-google', url: 'https://www.google.com/?hl=ru', wait: 3000, steps: search('textarea[name=q], input[name=q]', '[role=listbox] [role=option]', '#search h3') },
  { name: 's-bing', url: 'https://www.bing.com/', wait: 3000, steps: search('#sb_form_q', '#sa_ul li', '#b_results > li.b_algo') },
  { name: 's-yandex', url: 'https://ya.ru/', wait: 3000, steps: search('input[name=text], textarea[name=text]', '.mini-suggest__item, [role=option]', '#search-result > li') },
  { name: 's-ddg', url: 'https://duckduckgo.com/', wait: 3000, steps: search('input[name=q]', '[role=option], .searchbox_suggestions__ANOMr li', 'article[data-testid=result]') },
  { name: 's-wikipedia', url: 'https://ru.wikipedia.org/wiki/Озеро', wait: 2000, steps: async (t) => {
    const { page, until, note } = t;
    await page.click('input[name=search]'); await page.keyboard.type('Байка', { delay: 80 });
    const hints = !!(await until(() => page.locator('.cdx-menu-item, .suggestions-result').first().isVisible(), 6000));
    await page.keyboard.press('Enter');
    await until(() => page.url().includes('%D0%91%D0%B0%D0%B9%D0%BA'), 9000);
    note(await page.evaluate(state));
    return { подсказки: hints, открылось: decodeURIComponent(page.url()).includes('Байка') };
  } },
];
