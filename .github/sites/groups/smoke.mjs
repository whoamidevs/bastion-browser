// Проверка самой проверки: два простых сайта.
export default [
  { name: 'wikipedia', url: 'https://ru.wikipedia.org/wiki/Озеро', steps: async ({ page }) => { await page.click('#searchform input, .search-toggle'); return { title: await page.title() }; } },
  { name: 'github', url: 'https://github.com/torvalds/linux', steps: async ({ page, targets, until, shell, tabs, edge }) => { await page.evaluate(() => window.open('https://example.com/')); return { popup: !!(await until(async () => (await targets()).find((t) => t.url.startsWith('https://example.com')), 8000)), tabs: edge ? undefined : (await tabs()).length }; } },
];
