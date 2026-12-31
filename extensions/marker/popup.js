'use strict';
const COLORS = { yellow: '#ffd54a', green: '#8be28b', blue: '#8ecbff', pink: '#ffa3c7' };
let pages = [];

function plural(n, one, few, many) {
  const [a, b] = [n % 10, n % 100];
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
}

async function read() {
  const all = await chrome.storage.local.get(null);
  pages = Object.entries(all)
    .filter(([key]) => key.startsWith('page:'))
    .map(([key, page]) => ({ key, url: key.slice(5), ...page }))
    .sort((a, b) => b.at - a.at);
  draw();
}

function draw() {
  const query = $('#find').value.trim().toLowerCase();
  const total = pages.reduce((sum, page) => sum + page.items.length, 0);
  $('#count').textContent = total
    ? `${total} ${plural(total, 'выделение', 'выделения', 'выделений')} на ${pages.length} ${plural(pages.length, 'странице', 'страницах', 'страницах')}`
    : 'Пока пусто';
  $('#find').hidden = !total;
  $('#copy').hidden = !total;
  $('#empty').hidden = !!total;
  const shown = [];
  for (const page of pages) {
    const items = page.items.filter((item) => `${page.title} ${item.text} ${item.note}`.toLowerCase().includes(query));
    if (!items.length) continue;
    shown.push(el('div', { className: 'card page' },
      el('div', { className: 'page-head' },
        el('a', { href: page.url, target: '_blank', rel: 'noreferrer', title: page.url, textContent: page.title }),
        el('button', { textContent: 'Удалить', title: 'Убрать все выделения этой страницы', onclick: () => chrome.storage.local.remove(page.key) })),
      ...items.map((item) => {
        const mark = el('div', { className: 'mark' }, el('q', {}, item.text.replace(/\s+/g, ' ')));
        mark.style.setProperty('--c', COLORS[item.color]);
        if (item.note) mark.append(el('small', {}, item.note));
        return mark;
      })));
  }
  if (total && !shown.length) shown.push(el('p', { className: 'note', textContent: 'Ничего не нашлось' }));
  $('#pages').replaceChildren(...shown);
}

$('#find').addEventListener('input', draw);
$('#copy').addEventListener('click', async (event) => {
  const text = pages.map((page) => [`${page.title}\n${page.url}`,
    ...page.items.map((item) => `• ${item.text.replace(/\s+/g, ' ')}${item.note ? `\n  ${item.note}` : ''}`)].join('\n')).join('\n\n');
  const button = event.currentTarget;
  await navigator.clipboard.writeText(text);
  button.textContent = 'Скопировано';
  setTimeout(() => { button.textContent = 'Скопировать всё текстом'; }, 1500);
});
chrome.storage.onChanged.addListener(read);
settings({ bubble: true });
read();
