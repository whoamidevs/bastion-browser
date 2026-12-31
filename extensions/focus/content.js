'use strict';
// Фокус: пока идёт время, сайты из списка закрыты спокойным экраном.
(() => {
  const PAUSE = 60000;
  const WAIT = 10;
  const state = { until: 0, sites: [], strict: false, pass: {} };
  const host = location.hostname.replace(/^www\./, '');
  let box = null;
  let ui = null;
  let shownAt = 0;
  let timer = 0;

  const site = () => state.sites.find((s) => host === s || host.endsWith(`.${s}`));
  function check() {
    clearTimeout(timer);
    const now = Date.now();
    const name = site();
    if (!name || state.until <= now) return hide();
    const pass = state.pass[name] || 0;
    if (pass > now) {
      hide();
      timer = setTimeout(check, Math.min(pass, state.until) - now + 50);
      return;
    }
    show();
    tick();
    timer = setTimeout(check, 1000 - (now % 1000));
  }

  const CSS = `
    :host{all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;background:none!important;display:block!important}
    .f{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;background:radial-gradient(120% 90% at 50% 0,#274060,#141a2b 60%,#0d101b);color:#f1f4fb;font:16px/1.45 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;text-align:center;user-select:none;cursor:default}
    .c{position:relative;display:grid;place-items:center;width:232px;height:232px;margin-bottom:26px}
    .c::before,.c::after{content:"";position:absolute;inset:0;border-radius:50%;background:rgb(139 188 255/.14);animation:b 9s ease-in-out infinite}
    .c::after{inset:26px;background:rgb(139 188 255/.2);animation-delay:.25s}
    @keyframes b{0%,100%{transform:scale(.8)}45%,55%{transform:scale(1.08)}}
    @media (prefers-reduced-motion:reduce){.c::before,.c::after{animation:none}}
    time{position:relative;z-index:1;font-size:46px;font-weight:600;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
    b{font-size:24px;font-weight:600}
    p{max-width:420px;margin:0;color:#b4bfd6}
    button{all:unset;margin-top:26px;padding:10px 18px;border-radius:12px;background:rgb(255 255 255/.1);font-size:14px;font-weight:500;cursor:pointer}
    button:hover{background:rgb(255 255 255/.17)}
    button:focus-visible{outline:2px solid #8bbcff}
    button[disabled]{opacity:.55;cursor:default}`;
  const node = (tag, text = '', className = '') => Object.assign(document.createElement(tag), { textContent: text, className });
  function show() {
    // Плеер мог начать играть уже под экраном.
    for (const media of document.querySelectorAll('video,audio')) if (!media.paused) media.pause();
    if (box) { if (!box.isConnected) attach(); return; }
    shownAt = Date.now();
    box = document.createElement('div');
    const root = box.attachShadow({ mode: 'closed' });
    const circle = node('div', '', 'c');
    ui = { time: node('time'), open: node('button') };
    circle.append(ui.time);
    const screen = node('div', '', 'f');
    screen.append(circle, node('b', 'Сейчас время фокуса'), node('p', `${site()} подождёт. Вдохните, пока круг растёт, и выдохните, пока сжимается.`), ui.open);
    ui.open.addEventListener('click', () => {
      if (ui.open.disabled) return;
      chrome.storage.local.set({ pass: { [site()]: Date.now() + PAUSE } });
    });
    root.append(node('style', CSS), screen);
    attach();
  }
  function attach() {
    document.documentElement.append(box);
    // Верхний слой: выше меню и окошек самого сайта.
    try { box.popover = 'manual'; box.showPopover(); } catch { /* страница ещё не готова — хватит z-index */ }
  }
  function hide() {
    box?.remove();
    box = ui = null;
  }
  function tick() {
    const left = Math.max(0, Math.ceil((state.until - Date.now()) / 1000));
    ui.time.textContent = left >= 3600
      ? `${Math.floor(left / 3600)}:${String(Math.floor(left / 60) % 60).padStart(2, '0')}:${String(left % 60).padStart(2, '0')}`
      : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
    ui.open.style.display = state.strict ? 'none' : '';
    const wait = Math.ceil(WAIT - (Date.now() - shownAt) / 1000);
    ui.open.disabled = wait > 0;
    ui.open.textContent = wait > 0 ? `Открыть на минуту можно через ${wait} с` : 'Открыть на минуту';
  }
  // Клавиши под экраном странице не достаются (кроме сочетаний самого браузера).
  addEventListener('keydown', (event) => {
    if (!box || event.composedPath().includes(box) || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === 'Tab') { event.preventDefault(); ui.open.focus(); return; }
    event.stopImmediatePropagation();
    if (!/^F\d/.test(event.key)) event.preventDefault();
  }, true);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) if (key in state) state[key] = newValue ?? { until: 0, sites: [], strict: false, pass: {} }[key];
    check();
  });
  chrome.storage.local.get(state).then((saved) => { Object.assign(state, saved); check(); });
})();
