import fs from 'node:fs';
import path from 'node:path';

// Магазины, банки, карты, путешествия: цены, фильтры, корзина, карты, выбор адреса.
// Каждый шаг отвечает «получилось ли», а не точным текстом: цены и выдача у сайтов свои.
const press = async (page, selector, ms = 6000) => page.locator(selector).first().click({ timeout: ms }).then(() => true, () => false);
const has = (page, selector, ms = 12000) => page.locator(selector).first().waitFor({ state: 'visible', timeout: ms }).then(() => true, () => false);
const agree = async (page) => {
  for (const s of ['#onetrust-accept-btn-handler', '#sp-cc-accept', 'button:has-text("Accept all")', 'button:has-text("Accept All")', 'button:has-text("Accept cookies")', 'button:has-text("Alle akzeptieren")', 'button:has-text("Принять")', 'button:has-text("Хорошо")']) {
    if (await page.locator(s).first().isVisible().catch(() => false)) { await press(page, s, 2000); break; }
  }
};
const about = async ({ page, note }) => note(await page.evaluate(() => `${location.href.slice(0, 150)} «${document.title.slice(0, 60)}» ${(document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 260)}`).catch(String));
/// Поиск: набрать как человек, дождаться подсказок и перейти к выдаче.
const search = async ({ page }, input, text, hints, found) => {
  const out = {};
  out.field = await press(page, input);
  if (!out.field) return out;
  await page.keyboard.type(text, { delay: 60 });
  if (hints) out.hints = await has(page, hints, 7000);
  await page.keyboard.press('Enter');
  out.found = await has(page, found, 18000);
  return out;
};
/// Нарисована ли карта: холст или плитки, а не серое поле.
const map = (page) => page.evaluate(() => {
  const big = [...document.querySelectorAll('canvas')].filter((c) => c.clientWidth > 400 && c.clientHeight > 300).length;
  const tiles = [...document.images].filter((i) => i.naturalWidth === 256 || i.naturalWidth === 512).length;
  return { canvas: big > 0, tiles: tiles > 3 };
});
/// Что скрыл блокировщик вместе с текстом или кнопками: среди этого и ищем лишнее.
const veiled = (page) => page.evaluate(() => {
  const out = [];
  for (const sheet of document.adoptedStyleSheets) for (const rule of sheet.cssRules) {
    if (!/display:\s*none\s*!important/.test(rule.cssText)) continue;
    for (const selector of (rule.selectorText || '').split(/,(?![^(]*\))/)) {
      let found = [];
      try { found = [...document.querySelectorAll(selector)]; } catch { /* кусок селектора */ }
      const text = found.map((e) => (e.textContent || '').replace(/\s+/g, ' ').trim()).join(' | ');
      if (text || found.some((e) => e.querySelector('a,button,input,img'))) out.push(`${selector.trim().slice(0, 80)} ×${found.length}: ${text.slice(0, 120)}`);
    }
  }
  return out.slice(0, 15);
}).catch(() => []);
/// Живы ли шрифты и кадры: без них страница стоит на месте.
const alive = (page) => page.evaluate(async () => {
  const soon = (p) => Promise.race([p.then(() => true), new Promise((no) => setTimeout(() => no(false), 4000))]);
  const frame = await soon(new Promise((done) => requestAnimationFrame(done)));
  const fonts = await soon(document.fonts.ready);
  return { frame, fonts, waiting: [...document.fonts].filter((f) => f.status === 'loading').map((f) => `${f.family} ${f.weight}`).slice(0, 6), shown: document.visibilityState };
}).catch((e) => String(e).slice(0, 100));
const site = (name, url, go, more = {}) => ({
  name, url, limit: 75000, ...more,
  steps: async (t) => {
    await agree(t.page);
    const out = await go(t).catch((e) => ({ fail: String(e).slice(0, 150) }));
    await about(t); await t.shot('end');
    const live = await alive(t.page);
    if (!live.frame || !live.fonts) { t.note('СТОИТ', live); console.log(`  ${t.mode} ${name} СТОИТ ${JSON.stringify(live)}`); }
    for (const line of t.edge ? [] : await veiled(t.page)) console.log(`  ${t.mode} ${name} СКРЫТО ${line}`);
    // Итог виден и в журнале: снимки скачиваются не всегда.
    console.log(`  ${t.mode} ${name}: ${await t.page.evaluate(() => `${location.href.slice(0, 120)} «${document.title.slice(0, 50)}» ${(document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 160)}`).catch(String)}`);
    return out;
  },
});

/// Проверка «вы не робот», которую сайт проходит сам, без человека: пускает ли она Bastion,
/// и что мешает, если нет, — списки или защита. По нескольку заходов без cookie.
const gate = (host, url, ready) => async (t) => {
  const tries = async () => {
    let ok = 0;
    for (let i = 0; i < 3; i++) {
      await t.page.context().clearCookies({ domain: new RegExp(`${host.replace(/\./g, '\\.')}$`) }).catch(() => {});
      await t.page.goto(url, { waitUntil: 'commit', timeout: 20000 }).catch(() => {});
      if (await has(t.page, ready, 11000)) ok++;
    }
    return ok;
  };
  const out = { plain: await tries() };
  if (t.mode !== 'default') return out;
  await t.ipc({ cmd: 'adblock_allow', site: host });
  await t.wait(1000);
  out.noLists = await tries();
  await t.ipc({ cmd: 'adblock_forget', site: host });
  await t.ipc({ cmd: 'shield_allow', site: host });
  await t.wait(1000);
  out.noShield = await tries();
  await t.ipc({ cmd: 'shield_forget', site: host });
  return out;
};

/// Что именно в щите мешает такой проверке: тот же shield.js по частям, но в обычном Edge.
const shieldOf = ({ only = '^$', text = true, cloak = false, build = false, config = {} }) => {
  const code = fs.readFileSync(path.join(process.env.GITHUB_WORKSPACE || '.', 'src/tabs/shield.js'), 'utf8');
  const swap = (from, to) => { if (!code.includes(from)) throw new Error(`в щите нет ${from}`); parts = parts.replace(from, to); };
  let parts = code;
  const skip = `if (!/${only}/.test(String(name))) return;`;
  swap('const method = (obj, name, make) => {', `const method = (obj, name, make) => { ${skip}`);
  swap('const getter = (obj, name, read) => {', `const getter = (obj, name, read) => { ${skip}`);
  if (!cloak) swap('const cloak = (obj, key) => {', 'const cloak = (obj, key) => { return;');
  if (!build) swap('const builder = (Native, build, call) => {', 'const builder = (Native, build, call) => { return Native;');
  if (!text) swap("define(Function.prototype, 'toString', {", "(() => {})(Function.prototype, 'toString', {");
  return parts.replace('__CONFIG__', () => JSON.stringify({
    seed: 7, channel: '', tz: '', zones: [], lang: '', canvas: 'default', audio: 'default', device: 'default', machine: { gpu: 0, cores: 8, memory: 8, screen: '1920x1080' }, gpus: [['a', 'b']],
    rtc: false, ip: false, stay: false, deaf: false, replay: false, voices: false, gpc: false, traits: false, fonts: false, common: [], edge: false, window: false, trail: 0, origin: false, prompts: false,
    relay: 'r7', sites: [], skip: [], recorders: [], ...config,
  }));
};
const PARTS = {
  nothing: { text: false }, text: {}, cloak: { cloak: true }, build: { build: true, config: { edge: true } }, listen: { only: '^addEventListener$' }, listenBare: { only: '^addEventListener$', text: false },
  time: { only: '^(resolvedOptions|getTimezoneOffset)$' }, canvas: { only: '^(getContext|toDataURL|toBlob|getImageData|measureText|fillText|strokeText|getParameter|convertToBlob|requestAdapter)$' },
  nav: { only: '^(languages|hardwareConcurrency|deviceMemory|brands|toJSON|getHighEntropyValues|getBattery|effectiveType|rtt|downlink|webkit.*Storage|getInstalledRelatedApps|estimate|getVoices|enumerateDevices)$' },
  screen: { only: '^(width|height|avail.*|colorDepth|pixelDepth|outer.*)$' }, sound: { only: '^(startRendering|renderedBuffer|observe)$' }, all: { only: '.', cloak: true, build: true },
};
const guilty = (host, url, ready) => async (t) => {
  if (!t.edge) return undefined;
  const cdp = await t.page.context().newCDPSession(t.page);
  await cdp.send('Page.enable');
  const out = {};
  for (const [name, part] of [['plain', null], ...Object.entries(PARTS)]) {
    const added = part && await cdp.send('Page.addScriptToEvaluateOnNewDocument', { source: shieldOf(part) });
    out[name] = 0;
    for (let i = 0; i < 2; i++) {
      await t.page.context().clearCookies({ domain: new RegExp(`${host.replace(/\\./g, '\\\\.')}$`) }).catch(() => {});
      await t.page.goto(url, { waitUntil: 'commit', timeout: 20000 }).catch(() => {});
      if (await has(t.page, ready, 9000)) out[name]++;
    }
    if (added) await cdp.send('Page.removeScriptToEvaluateOnNewDocument', { identifier: added.identifier });
    console.log(`  ${t.mode} ${host} щит/${name}: ${out[name]} из 2`);
  }
  return out;
};

export default [
  site('guilty-otto', 'https://www.otto.de/', guilty('otto.de', 'https://www.otto.de/suche/sneaker/', 'article'), { limit: 330000, wait: 1000 }),
  site('guilty-dns', 'https://www.dns-shop.ru/', guilty('dns-shop.ru', 'https://www.dns-shop.ru/search/?q=кабель', '.catalog-product, .catalog-products'), { limit: 330000, wait: 1000 }),
  // Сайт спросил про место, а человек ещё не ответил: страница под вопросом живая.
  site('probe-ask', 'https://example.com/', async (t) => {
    await t.page.evaluate(() => {
      document.body.innerHTML = '<button style="position:fixed;left:40%;top:70%;width:200px;height:60px" onclick="this.textContent=\'нажата\'">кнопка</button>';
      navigator.geolocation.getCurrentPosition(() => { window.told = 'место'; }, (e) => { window.told = e.code; });
    });
    if (!t.edge) t.note('вопрос виден', !!(await t.until(() => t.shell.$('#pmp.on'), 8000)));
    await t.wait(2500);
    // Снимок вместо страницы — она стоит (сам Playwright спрятанную страницу оживляет).
    if (!t.edge) console.log(`  ${t.mode} ask: ${await t.shell.$('.snap') ? 'СТРАНИЦА ПОД СНИМКОМ' : 'страница живая'}`);
    const out = { frame: (await alive(t.page)).frame };
    out.click = await press(t.page, 'button', 5000) && await t.page.evaluate(() => document.querySelector('button').textContent);
    t.screen('ask');
    if (!t.edge) {
      const open = !!(await t.shell.$('#pmp.on'));
      await t.shell.click('#pmp [data-pm=block]', { timeout: 5000 }).catch((e) => t.note(String(e).slice(0, 200)));
      const told = await t.until(() => t.page.evaluate(() => window.told), 5000);
      console.log(`  ${t.mode} ask: вопрос ждал ${open}, ответ сайту ${told}, окошко ${await t.shell.$('#pmp.on') ? 'осталось' : 'ушло'}`);
    }
    return out;
  }),
  // Вкладку закрыли, не ответив на вопрос: браузер жив (WebView2 от этого падал).
  site('probe-ask-close', 'https://example.com/', async (t) => {
    if (t.edge) return undefined;
    let closed = 0;
    for (const [url, ask] of [['https://example.com/', 'geo'], ['https://example.org/', 'note'], ['https://example.net/', 'both'], ['https://www.wikipedia.org/', 'both'], ['https://example.com/', 'both']]) {
      const before = (await t.tabs()).map((x) => x.id);
      await t.ipc({ cmd: 'new_tab', input: url });
      const page = await t.until(() => t.pages().find((p) => p !== t.page && p.url().startsWith(url)), 15000);
      const id = (await t.tabs()).map((x) => x.id).find((x) => !before.includes(x));
      await page.waitForLoadState('load').catch(() => {});
      await page.evaluate((what) => {
        if (what !== 'note') navigator.geolocation.getCurrentPosition(() => {}, () => {});
        if (what !== 'geo') Notification.requestPermission();
      }, ask).catch((e) => t.note(String(e).slice(0, 100)));
      const seen = !!(await t.until(() => t.shell.$('#pmp.on'), 8000));
      await t.wait(1500);
      await t.ipc({ cmd: 'close_tab', id });
      await t.wait(2500);
      const live = await t.tabs().then((list) => !list.some((x) => x.id === id), () => false);
      console.log(`  ${t.mode} ask-close ${ask}: вопрос ${seen}, закрылась ${live}`);
      if (!live) return { closed, crash: ask };
      closed++;
    }
    return { closed };
  }),
  site('probe-gate-otto', 'https://www.otto.de/', gate('otto.de', 'https://www.otto.de/suche/sneaker/', 'article'), { limit: 130000, wait: 1000 }),
  site('probe-gate-dns', 'https://www.dns-shop.ru/', gate('dns-shop.ru', 'https://www.dns-shop.ru/search/?q=кабель', '.catalog-product, .catalog-products'), { limit: 130000, wait: 1000 }),
  site('probe-gate-etsy', 'https://www.etsy.com/', gate('etsy.com', 'https://www.etsy.com/search?q=mug', '[data-listing-id]'), { limit: 130000, wait: 1000 }),
  site('amazon', 'https://www.amazon.com/', async (t) => {
    await press(t.page, 'button:has-text("Continue shopping")', 1500);
    const out = await search(t, '#twotabsearchtextbox, #nav-bb-search', 'usb cable', '.s-suggestion, .autocomplete-results-container', '[data-component-type="s-search-result"]');
    out.price = await has(t.page, '.a-price-whole:visible');
    out.item = await press(t.page, '[data-component-type="s-search-result"] h2 a, [data-component-type="s-search-result"] a:has(h2)');
    out.cart = await has(t.page, '#add-to-cart-button, #buybox');
    out.address = await press(t.page, '#nav-global-location-popover-link', 4000) && await has(t.page, '#GLUXZipUpdateInput, .a-popover-modal');
    return out;
  }),
  site('ebay', 'https://www.ebay.com/', async (t) => {
    const out = await search(t, '#gh-ac', 'usb cable', '#ebay-autocomplete, [role=listbox]', '.srp-results .s-card, .srp-results .s-item');
    out.filter = await press(t.page, '.srp-rail__left input[type=checkbox], .x-refine__select__svg');
    return out;
  }),
  site('aliexpress', 'https://www.aliexpress.com/w/wholesale-usb-cable.html', async (t) => ({ cards: await has(t.page, 'a[href*="/item/"]'), region: await press(t.page, '[class*="ship-to--menuItem"]') && await has(t.page, '[class*="ship-to--"] [class*="select"]') })),
  site('etsy', 'https://www.etsy.com/search?q=mug', async (t) => ({ cards: await has(t.page, '.v2-listing-card, [data-listing-id]') })),
  site('ikea', 'https://www.ikea.com/gb/en/search/?q=billy', async (t) => {
    const out = { cards: await has(t.page, '.plp-fragment-wrapper, [data-testid="plp-product-card"]') };
    out.item = await press(t.page, '.plp-fragment-wrapper a, [data-testid="plp-product-card"] a');
    out.buy = await press(t.page, 'button:has-text("Add to bag"), button:has-text("Add to shopping"), button:has-text("Add to basket")', 12000);
    out.added = out.buy && await has(t.page, ':text("added to your"), a:has-text("Go to bag"), button:has-text("Go to bag"), a:has-text("shopping bag")');
    out.store = await press(t.page, 'button:has-text("Select store"), button:has-text("Choose store"), button:has-text("Check in-store stock")', 4000);
    return out;
  }),
  site('probe-ask-bestbuy', 'https://www.bestbuy.com/site/searchpage.jsp?st=usb+cable&intl=nosplash', async (t) => ({ cards: await has(t.page, '.sku-title, .product-list-item, .sku-block') })),
  site('walmart', 'https://www.walmart.com/search?q=usb+cable', async (t) => ({ cards: await has(t.page, '[data-item-id]') })),
  site('zalando', 'https://www.zalando.de/herren-sneaker/', async (t) => {
    const out = { cards: await has(t.page, 'article a') };
    out.filter = await press(t.page, 'button:has-text("Größe")') && await has(t.page, '[role=dialog], [role=listbox], input[type=checkbox]');
    return out;
  }),
  site('allbirds', 'https://www.allbirds.com/products/mens-wool-runners', async (t) => {
    const out = { size: await press(t.page, 'button:text-is("10"), label:text-is("10"), [role=radio]:text-is("10")') };
    out.add = await press(t.page, 'button:has-text("Add to Cart"), button:has-text("Add to cart"), button[name=add]');
    out.cart = await has(t.page, 'button:has-text("Checkout"), a:has-text("Checkout"), [name=checkout]');
    return out;
  }),
  site('shopify', 'https://www.gymshark.com/products/gymshark-arrival-t-shirt-black-aw21', async (t) => {
    const out = { size: await press(t.page, 'button:text-is("m"), button:text-is("M"), label:text-is("m")') };
    out.add = await press(t.page, 'button:has-text("Add to bag"), button:has-text("Add to cart")');
    out.cart = await has(t.page, 'a:has-text("Checkout"), button:has-text("Checkout")');
    return out;
  }),
  site('deathwish', 'https://www.deathwishcoffee.com/products/death-wish-coffee', async (t) => {
    const out = { price: await has(t.page, ':text("$")'), add: await press(t.page, 'button:has-text("Add to cart"), button[name=add]') };
    out.cart = await has(t.page, 'a:has-text("Checkout"), button:has-text("Checkout"), [name=checkout]');
    out.checkout = out.cart && await press(t.page, 'button:has-text("Checkout"), [name=checkout], a:has-text("Checkout")') && await has(t.page, '#email, input[autocomplete*=email]', 20000);
    return out;
  }),
  site('paypal-sdk', 'https://developer.paypal.com/demo/checkout/', async (t) => ({ button: await t.until(() => t.page.frames().some((f) => /paypal\.com\/smart\/buttons/.test(f.url())), 15000).then(Boolean) })),
  site('gymshark', 'https://www.gymshark.com/collections/t-shirts-tops/mens', async (t) => ({ cards: await has(t.page, 'article, [data-locator-id*="product"]'), filter: await press(t.page, 'button:has-text("Filter")') })),
  site('stripe', 'https://checkout.stripe.dev/preview', async (t) => ({ frame: await has(t.page, 'iframe'), frames: t.page.frames().length > 2 })),
  site('stripe-docs', 'https://docs.stripe.com/payments/quickstart', async (t) => ({ frame: await t.until(() => t.page.frames().some((f) => /js\.stripe\.com/.test(f.url())), 12000).then(Boolean) })),
  site('paypal', 'https://www.paypal.com/signin', async (t) => ({ email: await has(t.page, '#email'), next: await has(t.page, '#btnNext') })),
  site('gmaps', 'https://www.google.com/maps?hl=en', async (t) => {
    const out = await search(t, '#searchboxinput, input[name=q]', 'Eiffel Tower', '[role=grid], [role=listbox]', 'h1');
    await t.wait(4000);
    return { ...out, ...await map(t.page), route: await press(t.page, 'button[data-value="Directions"], button[aria-label^="Directions"]') && await has(t.page, '#directions-searchbox-0, [aria-label*="starting point"]') };
  }),
  site('ymaps', 'https://yandex.ru/maps/213/moscow/', async (t) => {
    const out = await search(t, '.search-form-view input, input.input__control', 'Красная площадь', '.suggest, [class*=suggest]', '.orgpage-header-view__header, .toponym-card-title-view, .search-snippet-view, .card-title-view');
    return { ...out, ...await map(t.page) };
  }),
  site('2gis', 'https://2gis.ru/moscow', async (t) => {
    const out = await search(t, 'input[placeholder*="Поиск"]', 'кофе', null, 'a[href*="/firm/"]');
    return { ...out, ...await map(t.page) };
  }),
  site('osm', 'https://www.openstreetmap.org/#map=12/48.85/2.35', async (t) => {
    const out = { ...await map(t.page) };
    return { ...out, ...await search(t, '#query, input[name=query]', 'Berlin', null, '.search_results_entry, #sidebar_content li a') };
  }),
  site('booking', 'https://www.booking.com/searchresults.html?ss=Berlin&lang=en-gb', async (t) => {
    await press(t.page, '[aria-label="Dismiss sign-in info."]', 3000);
    return { cards: await has(t.page, '[data-testid="property-card"]'), filter: await press(t.page, '[data-testid="filters-group"] label'), map: await press(t.page, '[data-testid="map-trigger"], [data-testid="map-entry-point-desktop-wrapper"]') && await t.wait(6000).then(() => map(t.page)) };
  }),
  site('airbnb', 'https://www.airbnb.com/s/Berlin--Germany/homes', async (t) => ({ cards: await has(t.page, '[itemprop="itemListElement"], [data-testid="card-container"]'), ...await map(t.page), filter: await press(t.page, 'button:has-text("Filters")') && await has(t.page, '[role=dialog]') })),
  site('aviasales', 'https://www.aviasales.com/', async (t) => ({ from: await has(t.page, '[data-test-id="origin-input"], #avia_form_origin-input'), to: await press(t.page, '[data-test-id="destination-input"], #avia_form_destination-input') && await t.page.keyboard.type('Berlin', { delay: 80 }).then(() => has(t.page, '[role=option], [data-test-id*="suggest"]')) })),
  site('steam', 'https://store.steampowered.com/search/?term=portal', async (t) => {
    const out = { rows: await has(t.page, '.search_result_row'), filter: await press(t.page, '#narrow_category1 .tab_filter_control_row') };
    await t.wait(2500);
    out.item = await press(t.page, 'a.search_result_row');
    out.cart = await has(t.page, '.btn_addtocart');
    out.buy = await press(t.page, '.btn_addtocart a') && await has(t.page, ':text("View My Cart"), :text("Added to your cart")');
    return out;
  }),
  site('target', 'https://www.target.com/s?searchTerm=usb+cable', async (t) => ({ cards: await has(t.page, '[data-test*="ProductCard"]'), price: await has(t.page, '[data-test="current-price"]') })),
  site('probe-ask-homedepot', 'https://www.homedepot.com/s/drill', async (t) => ({ cards: await has(t.page, '[data-testid="product-pod"], .browse-search__pod') })),
  site('mediamarkt', 'https://www.mediamarkt.de/de/search.html?query=usb', async (t) => ({ cards: await has(t.page, '[data-test="mms-product-card"]') })),
  site('otto', 'https://www.otto.de/suche/sneaker/', async (t) => ({ cards: await has(t.page, 'article') })),
  site('hm', 'https://www2.hm.com/en_gb/men/products/t-shirts-tank-tops.html', async (t) => ({ cards: await has(t.page, 'article, [data-elid="product-list-items"] li') })),
  site('citilink', 'https://www.citilink.ru/search/?text=кабель', async (t) => ({ cards: await has(t.page, '[data-meta-name*="ProductCard"], [data-meta-product-id]') })),
  site('dns', 'https://www.dns-shop.ru/search/?q=кабель', async (t) => ({ cards: await has(t.page, '.catalog-product') })),
  site('lamoda', 'https://www.lamoda.ru/c/17/shoes-muzhskie-botinki/', async (t) => ({ cards: await has(t.page, '.x-product-card__card, [class*=product-card]') })),
  site('sber', 'https://www.sberbank.ru/ru/person', async (t) => ({ text: await has(t.page, 'a:has-text("Войти"), a:has-text("СберБанк Онлайн")') })),
  site('skyscanner', 'https://www.skyscanner.net/', async (t) => ({ form: await has(t.page, '#originInput-input, input') })),
  site('kayak', 'https://www.kayak.com/', async (t) => ({ form: await has(t.page, 'input[aria-label*="destination" i], input[placeholder*="To"]') })),
  site('tripadvisor', 'https://www.tripadvisor.com/', async (t) => ({ form: await has(t.page, 'input[name=q], input[type=search]') })),
  site('tutu', 'https://www.tutu.ru/', async (t) => ({ form: await has(t.page, 'input') })),
  site('rzd', 'https://www.rzd.ru/', async (t) => ({ form: await has(t.page, 'input') })),
  site('epic', 'https://store.epicgames.com/en-US/', async (t) => ({ cards: await has(t.page, 'a[href*="/p/"]') })),
  site('ymarket', 'https://market.yandex.ru/search?text=usb%20кабель', async (t) => ({ cards: await has(t.page, '[data-auto="snippet-title"], article') })),
  site('wildberries', 'https://www.wildberries.ru/catalog/0/search.aspx?search=кабель', async (t) => ({ cards: await has(t.page, '.product-card') }), { wait: 10000 }),
  site('ozon', 'https://www.ozon.ru/search/?text=кабель', async (t) => ({ cards: await has(t.page, 'a[href*="/product/"]') })),
  site('probe-ask-avito', 'https://www.avito.ru/moskva?q=велосипед', async (t) => ({ cards: await has(t.page, '[data-marker=item]') })),
  site('tbank', 'https://www.tbank.ru/cards/debit-cards/tinkoff-black/', async (t) => ({ form: await has(t.page, 'input'), atm: await press(t.page, 'a:has-text("Банкоматы")', 3000) })),
  site('gosuslugi', 'https://www.gosuslugi.ru/', async (t) => ({ login: await press(t.page, 'button:has-text("Войти"), a:has-text("Войти")'), form: await has(t.page, 'input[type=password], #login') })),
];
