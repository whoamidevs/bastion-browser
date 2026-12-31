'use strict';
let app;
let page = null;
const ask = Date.now();
function draw(state) {
  const { off, on } = state;
  $('#here').hidden = !page;
  if (page) {
    const skipped = off.includes(page.host);
    $('#name').textContent = page.host;
    $('#why').textContent = page.light === false ? 'Уже тёмный сам' : '';
    $('#this').checked = !skipped && on;
    $('#this').disabled = !on;
  }
  $('#list').hidden = !off.length;
  $('#off').replaceChildren(...off.map((site) => el('div', { className: 'row' }, el('span', {}, site),
    el('button', { textContent: 'Убрать', onclick: () => app.set('off', app.state.off.filter((s) => s !== site)) }))));
}
$('#this').addEventListener('change', (event) => {
  const rest = app.state.off.filter((s) => s !== page.host);
  app.set('off', event.target.checked ? rest : [...rest, page.host]);
});
chrome.storage.onChanged.addListener((changes) => {
  if (changes.page?.newValue?.at !== ask) return;
  page = changes.page.newValue;
  if (app) draw(app.state);
});
settings({ on: true, when: 'always', power: 'soft', off: [] }, draw).then((made) => { app = made; });
// Открытая страница отвечает, какой это сайт.
chrome.storage.local.set({ ask });
