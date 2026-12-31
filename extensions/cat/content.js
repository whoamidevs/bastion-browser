'use strict';
// Кот гуляет по нижнему краю окна. Щелчкам по странице не мешает: ловит мышь только он сам.
(() => {
  if (!(document.body instanceof HTMLElement)) return;
  const DEFAULTS = { on: true, coat: 'ginger', name: '', size: 3, mood: 'calm', x: 0.7 };
  const FLOOR = 0;
  const SPEED = { walk: 34, run: 150 };
  const quiet = matchMedia('(prefers-reduced-motion: reduce)');
  const state = { ...DEFAULTS };
  let box = null;
  let canvas = null;
  let context = null;
  let name = null;
  let frame = 0;
  // Где кот и что делает; x — левый край, y — высота над полом.
  const cat = { x: 0, y: 0, fall: 0, left: false, pose: 'sit', until: 0, goal: null, step: 0, stepAt: 0, held: null, pets: 0 };
  let mouse = null;

  const width = () => (CAT_W + 2) * state.size;
  const room = () => Math.max(0, document.documentElement.clientWidth - width());

  function build() {
    box = document.createElement('div');
    const root = box.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      :host{all:initial;position:fixed;z-index:2147483646;left:0;bottom:0;pointer-events:none}
      canvas{display:block;pointer-events:auto;cursor:grab;touch-action:none;image-rendering:pixelated}
      canvas.held{cursor:grabbing}
      b{position:absolute;left:50%;bottom:100%;transform:translateX(-50%);padding:2px 8px;border-radius:8px;background:rgb(24 24 28/.82);color:#fff;font:600 12px/1.4 "Segoe UI",system-ui,sans-serif;white-space:nowrap;opacity:0;transition:opacity .2s}
      canvas:hover+b:not(:empty){opacity:1}
      i{position:absolute;bottom:86%;font:normal 700 15px/1 "Segoe UI",system-ui,sans-serif;pointer-events:none;animation:up 1.3s ease-out both}
      @keyframes up{from{opacity:0;transform:translateY(6px) scale(.6)}25%{opacity:1}to{opacity:0;transform:translateY(-30px)}}`;
    canvas = document.createElement('canvas');
    name = document.createElement('b');
    root.append(style, canvas, name);
    context = canvas.getContext('2d');
    box.root = root;
    canvas.addEventListener('pointermove', pet);
    canvas.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      event.preventDefault();
      event.stopPropagation();
      canvas.setPointerCapture(event.pointerId);
      const rect = canvas.getBoundingClientRect();
      cat.held = { dx: event.clientX - rect.left, dy: rect.bottom - event.clientY, moved: false };
    });
    const drop = () => {
      if (!cat.held) return;
      if (!cat.held.moved) { cat.held = null; love(); return; }
      cat.held = null;
      cat.fall = 0;
      canvas.classList.remove('held');
      rest('sit', 2500);
    };
    canvas.addEventListener('pointerup', drop);
    canvas.addEventListener('pointercancel', drop);
    canvas.addEventListener('click', (event) => event.stopPropagation());
    document.documentElement.append(box);
    cat.x = state.x * room();
    rest('sit', 1500);
  }
  function apply() {
    if (!state.on) {
      box?.remove();
      box = null;
      cancelAnimationFrame(frame);
      frame = 0;
      return;
    }
    if (!box) build();
    const size = Math.max(1, Math.round(state.size * devicePixelRatio));
    canvas.width = (CAT_W + 2) * size;
    canvas.height = (CAT_H + 2) * size;
    canvas.style.width = `${canvas.width / devicePixelRatio}px`;
    canvas.style.height = `${canvas.height / devicePixelRatio}px`;
    canvas.dot = size;
    name.textContent = state.name;
    paint();
    if (!frame) frame = requestAnimationFrame(tick);
  }

  function float(text, color) {
    if (!box || quiet.matches) return;
    const mark = document.createElement('i');
    mark.textContent = text;
    mark.style.color = color;
    mark.style.left = `${35 + Math.random() * 35}%`;
    mark.addEventListener('animationend', () => mark.remove());
    box.root.append(mark);
  }
  function love() {
    cat.pets = 0;
    rest('happy', 2600);
    for (let i = 0; i < 3; i++) setTimeout(() => float('♥', '#ff5d7a'), i * 180);
  }
  // Погладить — поводить по коту мышью, не нажимая.
  function pet(event) {
    if (cat.held) {
      if (!cat.held.moved && Math.hypot(event.movementX, event.movementY) < 2) return;
      cat.held.moved = true;
      canvas.classList.add('held');
      cat.x = Math.min(Math.max(0, event.clientX - cat.held.dx), room());
      cat.y = Math.min(Math.max(0, innerHeight - event.clientY - cat.held.dy), innerHeight - (CAT_H + 2) * state.size);
      cat.pose = 'held';
      return;
    }
    cat.pets += Math.abs(event.movementX) + Math.abs(event.movementY);
    if (cat.pets > 130 && cat.pose !== 'happy') love();
  }

  function rest(pose, time) {
    cat.pose = pose;
    cat.goal = null;
    cat.step = 0;
    cat.until = performance.now() + time;
  }
  function decide() {
    const dice = Math.random();
    const lazy = { lazy: 0.75, calm: 0.45, wild: 0.12 }[state.mood] ?? 0.45;
    if (quiet.matches || dice < lazy * 0.55) return rest('sleep', 15000 + Math.random() * 25000);
    if (dice < lazy) return rest('sit', 4000 + Math.random() * 8000);
    const run = state.mood === 'wild' ? Math.random() < 0.6 : Math.random() < 0.12;
    const after = mouse !== null && Math.random() < (state.mood === 'wild' ? 0.6 : 0.3);
    cat.goal = after ? Math.min(Math.max(0, mouse - width() / 2), room()) : Math.random() * room();
    cat.pose = run ? 'run' : 'walk';
    cat.left = cat.goal < cat.x;
  }

  let last = 0;
  let painted = '';
  function paint() {
    // Кадры меняются редко: одинаковый заново не рисуем.
    const key = [cat.pose, cat.step, cat.left, state.coat, canvas.dot].join();
    if (key !== painted || !state.on) {
      painted = key;
      drawCat(context, cat.pose, cat.step, state.coat, canvas.dot, cat.left);
    }
    box.style.transform = `translate(${Math.round(cat.x)}px,${-Math.round(cat.y + FLOOR)}px)`;
  }
  function tick(now) {
    frame = requestAnimationFrame(tick);
    const delta = Math.min(0.1, (now - last) / 1000);
    // Спящему и сидящему коту хватает нескольких проверок в секунду.
    const moving = cat.goal !== null || cat.held || cat.y > 0;
    if (!moving && now - last < 120) return;
    last = now;
    if (!cat.held) {
      if (cat.y > 0) {
        cat.fall += 1500 * delta;
        cat.y = Math.max(0, cat.y - cat.fall * delta);
      } else if (cat.goal !== null) {
        const way = SPEED[cat.pose] * (state.size / 3) * delta;
        if (Math.abs(cat.goal - cat.x) <= way) { cat.x = cat.goal; rest('sit', 1500 + Math.random() * 4000); }
        else cat.x += cat.goal < cat.x ? -way : way;
      } else if (now > cat.until) decide();
      cat.x = Math.min(cat.x, room());
    }
    const pace = { walk: 150, run: 70, sleep: 1100, held: 260, happy: 220, sit: 420 }[cat.pose];
    if (now - cat.stepAt > pace) {
      cat.stepAt = now;
      cat.step++;
      if (cat.pose === 'sleep' && cat.step % 3 === 0) float('z', '#8b9cff');
    }
    paint();
  }

  document.addEventListener('pointermove', (event) => { mouse = event.clientX; }, { capture: true, passive: true });
  // На следующей странице кот там же, где был.
  addEventListener('pagehide', () => { if (box) chrome.storage.local.set({ x: room() ? cat.x / room() : 0 }).catch(() => {}); });
  addEventListener('resize', () => { if (box) apply(); });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    const keys = Object.keys(changes).filter((key) => key in DEFAULTS && key !== 'x');
    for (const key of keys) state[key] = changes[key].newValue ?? DEFAULTS[key];
    if (keys.length) apply();
  });
  chrome.storage.local.get(DEFAULTS).then((saved) => { Object.assign(state, saved); apply(); });
})();
