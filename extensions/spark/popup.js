'use strict';
let app;
let trail = new Trail('spark');
const board = $('#try');
const context = $('canvas', board).getContext('2d');
const [width, height] = [board.clientWidth, board.clientHeight];
context.canvas.width = width * 2;
context.canvas.height = height * 2;
context.scale(2, 2);
let touched = -1500;
let last = performance.now();
function tick(now) {
  requestAnimationFrame(tick);
  // Пока мышь не пришла, показываем след сами.
  if (now - touched > 1500 && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const t = now / 1000;
    trail.move(width / 2 + Math.sin(t * 1.7) * width * 0.36, height * 0.44 + Math.sin(t * 3.4) * height * 0.24);
  }
  trail.draw(context, width, height, Math.min(0.05, Math.max(0, (now - last) / 1000)));
  last = now;
}
requestAnimationFrame(tick);
board.addEventListener('pointermove', (event) => {
  if (performance.now() - touched > 1500) trail.last = null;
  touched = performance.now();
  trail.move(event.offsetX, event.offsetY);
});
board.addEventListener('pointerdown', (event) => { if (app?.state.click) trail.burst(event.offsetX, event.offsetY); });
for (const [kind, { t }] of Object.entries(TRAILS)) {
  const button = el('button', { textContent: t, onclick: () => app?.set('kind', kind) });
  button.dataset.kind = kind;
  $('#kinds').append(button);
}
settings({ kind: 'spark', click: true }, (state) => {
  for (const button of $('#kinds').children) button.setAttribute('aria-pressed', String(button.dataset.kind === state.kind));
  if (trail.kind !== state.kind) trail = new Trail(state.kind);
}).then((made) => { app = made; });
