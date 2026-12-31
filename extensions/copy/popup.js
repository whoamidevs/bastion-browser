'use strict';
let app;
let page = null;
const ask = Date.now();
function draw({ all, sites }) {
  $('#here').hidden = !page;
  if (page) {
    $('#name').textContent = page.host;
    $('#this').checked = all || sites.includes(page.host);
    $('#this').disabled = all;
  }
  $('#list').hidden = !sites.length;
  $('#sites').replaceChildren(...sites.map((site) => el('div', { className: 'row' }, el('span', {}, site),
    el('button', { textContent: 'Выключить', onclick: () => app.set('sites', app.state.sites.filter((s) => s !== site)) }))));
}
$('#this').addEventListener('change', (event) => {
  const rest = app.state.sites.filter((s) => s !== page.host);
  app.set('sites', event.target.checked ? [...rest, page.host] : rest);
});
chrome.storage.onChanged.addListener((changes) => {
  if (changes.page?.newValue?.at !== ask) return;
  page = changes.page.newValue;
  if (app) draw(app.state);
});
settings({ all: false, sites: [] }, draw).then((made) => { app = made; });
// Открытая страница отвечает, какой это сайт.
chrome.storage.local.set({ ask });
