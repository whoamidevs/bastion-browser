'use strict';
let app;
let drafts = [];

function plural(n, one, few, many) {
  const [a, b] = [n % 10, n % 100];
  return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many;
}
function when(at) {
  const date = new Date(at);
  const time = date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return date.toDateString() === new Date().toDateString() ? time : `${date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' })}, ${time}`;
}
async function read() {
  const all = await chrome.storage.local.get(null);
  drafts = Object.entries(all).filter(([key]) => key.startsWith('draft:')).map(([key, data]) => ({ key, ...data })).sort((a, b) => b.at - a.at);
  draw();
}
function draw() {
  const query = $('#find').value.trim().toLowerCase();
  $('#count').textContent = drafts.length ? `${drafts.length} ${plural(drafts.length, 'текст', 'текста', 'текстов')} за 30 дней` : 'Пока пусто';
  $('#find').hidden = drafts.length < 4;
  $('#clear').hidden = !drafts.length;
  $('#empty').hidden = !!drafts.length;
  const shown = drafts.filter((d) => `${d.text} ${d.title} ${d.page}`.toLowerCase().includes(query)).slice(0, 60);
  $('#list').replaceChildren(...shown.map((d) => el('div', { className: 'card d' },
    el('p', {}, d.text.slice(0, 400)),
    el('div', {}, el('small', { title: `${d.title}\n${d.page}` }, `${when(d.at)} · ${new URL(d.page).hostname.replace(/^www\./, '')}`),
      el('button', { textContent: 'Копировать', onclick: async (event) => {
        const button = event.currentTarget;
        await navigator.clipboard.writeText(d.text);
        button.textContent = 'Готово';
        setTimeout(() => { button.textContent = 'Копировать'; }, 1200);
      } }),
      el('button', { textContent: '✕', title: 'Удалить', onclick: () => chrome.storage.local.remove(d.key) })))));
  if (drafts.length && !shown.length) $('#list').append(el('p', { className: 'note' }, 'Ничего не нашлось'));
}
$('#find').addEventListener('input', draw);
let sure = 0;
$('#wipe').addEventListener('click', (event) => {
  const button = event.currentTarget;
  clearTimeout(sure);
  if (button.textContent === 'Удалить') {
    button.textContent = 'Точно удалить?';
    sure = setTimeout(() => { button.textContent = 'Удалить'; }, 3000);
    return;
  }
  button.textContent = 'Удалить';
  chrome.storage.local.remove(drafts.map((d) => d.key));
});
$('#add').addEventListener('submit', (event) => {
  event.preventDefault();
  let site = $('#site').value.trim().toLowerCase();
  try { site = new URL(/^https?:\/\//.test(site) ? site : `https://${site}`).hostname.replace(/^www\./, ''); } catch { site = ''; }
  if (!site) { $('#site').select(); return; }
  if (!app.state.off.includes(site)) app.set('off', [...app.state.off, site]);
  $('#site').value = '';
});
chrome.storage.onChanged.addListener((changes) => { if (Object.keys(changes).some((key) => key.startsWith('draft:'))) read(); });
settings({ on: true, offer: true, off: [] }, (state) => {
  $('#off').replaceChildren(...state.off.map((site) => el('div', { className: 'row' }, el('span', {}, site),
    el('button', { textContent: 'Убрать', onclick: () => app.set('off', app.state.off.filter((s) => s !== site)) }))));
}).then((made) => { app = made; });
read();
