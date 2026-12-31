'use strict';
let app;
const previews = [];
for (const [kind, { t }] of Object.entries(SKY)) {
  const canvas = el('canvas', { width: 200, height: 164 });
  const button = el('button', { onclick: () => app?.set('kind', kind) }, canvas, el('span', {}, t));
  button.dataset.kind = kind;
  $('#kinds').append(button);
  if (kind === 'none') continue;
  const context = canvas.getContext('2d');
  context.scale(2, 2);
  previews.push([new SkyScene(kind, 100, 82, 1.2), context]);
}
let last = 0;
function tick(now) {
  requestAnimationFrame(tick);
  if (now - last < 32) return;
  const delta = Math.min(0.1, (now - last) / 1000);
  last = now;
  for (const [scene, context] of previews) { scene.move(delta, now / 1000); scene.draw(context, now / 1000); }
}
requestAnimationFrame(tick);

$('#add').addEventListener('submit', (event) => {
  event.preventDefault();
  let site = $('#site').value.trim().toLowerCase();
  try { site = new URL(/^https?:\/\//.test(site) ? site : `https://${site}`).hostname.replace(/^www\./, ''); } catch { site = ''; }
  if (!site) { $('#site').select(); return; }
  if (!app.state.off.includes(site)) app.set('off', [...app.state.off, site]);
  $('#site').value = '';
});
settings({ kind: 'snow', garland: false, amount: 1, off: [] }, (state) => {
  for (const button of $('#kinds').children) button.setAttribute('aria-pressed', String(button.dataset.kind === state.kind));
  $('#off').replaceChildren(...state.off.map((site) => el('div', { className: 'row' }, el('span', {}, site),
    el('button', { textContent: 'Убрать', onclick: () => app.set('off', app.state.off.filter((s) => s !== site)) }))));
}).then((made) => { app = made; });
