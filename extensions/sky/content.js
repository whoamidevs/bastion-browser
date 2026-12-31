'use strict';
// Атмосфера: полотно поверх страницы, сквозь которое проходят все щелчки.
(() => {
  if (!(document.body instanceof HTMLElement)) return;
  const DEFAULTS = { kind: 'snow', garland: false, amount: 1, off: [] };
  const FRAME = 1000 / 30;
  const quiet = matchMedia('(prefers-reduced-motion: reduce)');
  const host = location.hostname.replace(/^www\./, '');
  const state = { ...DEFAULTS };
  let box = null;
  let context = null;
  let lights = null;
  let scene = null;
  let frame = 0;
  let last = 0;

  function canvas(root) {
    const node = document.createElement('canvas');
    root.append(node);
    return node.getContext('2d');
  }
  function fit(c, width, height) {
    // На плотных экранах рисуем не крупнее 1,5 точки: снегу хватает, а видеокарте легче.
    const scale = Math.min(1.5, devicePixelRatio);
    c.canvas.width = Math.round(width * scale);
    c.canvas.height = Math.round(height * scale);
    c.canvas.style.width = `${width}px`;
    c.canvas.style.height = `${height}px`;
    c.setTransform(scale, 0, 0, scale, 0, 0);
  }
  function apply() {
    const hidden = state.off.includes(host) || (state.kind === 'none' && !state.garland);
    if (hidden) {
      box?.remove();
      box = scene = null;
      cancelAnimationFrame(frame);
      frame = 0;
      return;
    }
    if (!box) {
      box = document.createElement('div');
      const root = box.attachShadow({ mode: 'closed' });
      const style = document.createElement('style');
      style.textContent = ':host{all:initial;position:fixed;inset:0;z-index:2147483645;pointer-events:none;overflow:hidden;contain:strict}canvas{position:absolute;left:0;top:0}';
      root.append(style);
      context = canvas(root);
      lights = canvas(root);
      document.documentElement.append(box);
    }
    const [width, height] = [innerWidth, innerHeight];
    fit(context, width, height);
    fit(lights, width, 64);
    scene = SKY[state.kind]?.n ? new SkyScene(state.kind, width, height, state.amount) : null;
    // «Меньше движения» в системе: стоп-кадр вместо падения.
    draw(performance.now());
    if (!frame && !quiet.matches) frame = requestAnimationFrame(tick);
  }
  function draw(now) {
    const time = now / 1000;
    scene?.draw(context, time);
    lights.clearRect(0, 0, innerWidth, 64);
    if (state.garland) drawGarland(lights, innerWidth, time);
  }
  // В фоновой вкладке requestAnimationFrame сам не зовётся.
  function tick(now) {
    frame = requestAnimationFrame(tick);
    if (now - last < FRAME - 2) return;
    const delta = Math.min(0.1, (now - last) / 1000);
    last = now;
    scene?.move(delta, now / 1000);
    draw(now);
  }

  let resized = 0;
  addEventListener('resize', () => {
    clearTimeout(resized);
    resized = setTimeout(() => { if (box) apply(); }, 200);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) if (key in DEFAULTS) state[key] = newValue ?? DEFAULTS[key];
    apply();
  });
  chrome.storage.local.get(DEFAULTS).then((saved) => { Object.assign(state, saved); apply(); });
})();
