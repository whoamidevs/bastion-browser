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
const site = (name, url, go, more = {}) => ({
  name, url, limit: 75000, ...more,
  steps: async (t) => {
    await agree(t.page);
    const out = await go(t).catch((e) => ({ fail: String(e).slice(0, 150) }));
    await about(t); await t.shot('end');
    // Итог виден и в журнале: снимки скачиваются не всегда.
    console.log(`  ${t.mode} ${name}: ${await t.page.evaluate(() => `${location.href.slice(0, 120)} «${document.title.slice(0, 50)}» ${(document.body?.innerText || '').replace(/\s+/g, ' ').slice(0, 160)}`).catch(String)}`);
    return out;
  },
});

export default [
  site('amazon', 'https://www.amazon.com/', async (t) => {
    await press(t.page, 'button:has-text("Continue shopping")', 1500);
    const out = await search(t, '#twotabsearchtextbox, #nav-bb-search', 'usb cable', '.s-suggestion, .autocomplete-results-container', '[data-component-type="s-search-result"]');
    out.price = await has(t.page, '.a-price .a-offscreen, .a-price-whole');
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
  site('bestbuy', 'https://www.bestbuy.com/site/searchpage.jsp?st=usb+cable&intl=nosplash', async (t) => ({ cards: await has(t.page, '.sku-title, .product-list-item, .sku-block') })),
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
  site('epic', 'https://store.epicgames.com/en-US/', async (t) => ({ cards: await has(t.page, 'a[href*="/p/"]') })),
  site('ymarket', 'https://market.yandex.ru/search?text=usb%20кабель', async (t) => ({ cards: await has(t.page, '[data-auto="snippet-title"], article') })),
  site('wildberries', 'https://www.wildberries.ru/catalog/0/search.aspx?search=кабель', async (t) => ({ cards: await has(t.page, '.product-card') }), { wait: 10000 }),
  site('ozon', 'https://www.ozon.ru/search/?text=кабель', async (t) => ({ cards: await has(t.page, 'a[href*="/product/"]') })),
  site('avito', 'https://www.avito.ru/moskva?q=велосипед', async (t) => ({ cards: await has(t.page, '[data-marker=item]') })),
  site('tbank', 'https://www.tbank.ru/cards/debit-cards/tinkoff-black/', async (t) => ({ form: await has(t.page, 'input'), atm: await press(t.page, 'a:has-text("Банкоматы")', 3000) })),
  site('gosuslugi', 'https://www.gosuslugi.ru/', async (t) => ({ login: await press(t.page, 'button:has-text("Войти"), a:has-text("Войти")'), form: await has(t.page, 'input[type=password], #login') })),
];
