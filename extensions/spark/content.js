'use strict';
// Полотно появляется с первой частицей и исчезает с последней: стоящий курсор ничего не тратит.
(() => {
  if (window !== window.top || !(document.body instanceof HTMLElement)) return;
  const DEFAULTS = { kind: 'spark', click: true };
  const state = { ...DEFAULTS };
  const quiet = matchMedia('(prefers-reduced-motion: reduce)');
  let trail = new Trail(state.kind);
  let box = null;
  let context = null;
  let frame = 0;
  let last = 0;

  function show() {
    if (frame) return;
    if (!box) {
      box = document.createElement('div');
      const root = box.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = ':host{all:initial;position:fixed;inset:0;z-index:2147483645;pointer-events:none;overflow:hidden;contain:strict}canvas{position:absolute;left:0;top:0;width:100%;height:100%}';
      const canvas = document.createElement('canvas');
      root.append(style, canvas);
      context = canvas.getContext('2d');
    }
    const scale = Math.min(1.5, devicePixelRatio);
    context.canvas.width = Math.round(innerWidth * scale);
    context.canvas.height = Math.round(innerHeight * scale);
    context.setTransform(scale, 0, 0, scale, 0, 0);
    document.documentElement.append(box);
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  function tick(now) {
    const delta = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    if (trail.draw(context, innerWidth, innerHeight, delta)) { frame = requestAnimationFrame(tick); return; }
    frame = 0;
    box.remove();
  }
  addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || quiet.matches || state.kind === 'none') return;
    trail.move(event.clientX, event.clientY);
    if (trail.items.length) show();
  }, { capture: true, passive: true });
  addEventListener('pointerdown', (event) => {
    if (!state.click || quiet.matches || event.button !== 0) return;
    trail.burst(event.clientX, event.clientY);
    show();
  }, { capture: true, passive: true });
  document.documentElement.addEventListener('pointerleave', () => { trail.last = null; });

  function apply() {
    const items = trail.items;
    trail = new Trail(state.kind in TRAILS ? state.kind : 'spark');
    trail.items = items;
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) if (key in DEFAULTS) state[key] = newValue ?? DEFAULTS[key];
    apply();
  });
  chrome.storage.local.get(DEFAULTS).then((saved) => { Object.assign(state, saved); apply(); });
})();
