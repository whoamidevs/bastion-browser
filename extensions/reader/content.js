'use strict';
// Читалка: статья поверх страницы удобным шрифтом и чтение вслух с подсветкой абзаца.
(() => {
  if (window !== window.top) return;
  const DEFAULTS = { font: 'serif', size: 20, paper: 'auto', rate: 1 };
  const state = { ...DEFAULTS };
  let box = null;
  let ui = null;
  let back = null;

  const CSS = `
    :host{all:initial!important;position:fixed!important;inset:0!important;z-index:2147483646!important;width:100vw!important;height:100vh!important;max-width:none!important;max-height:none!important;margin:0!important;padding:0!important;border:0!important;background:none!important;display:block!important}
    *{box-sizing:border-box}
    .r{--bg:#fbfaf7;--t:#23221f;--m:#77736a;--l:#e6e2d8;--a:#b0531a;--h:#ffe3b8;position:absolute;inset:0;overflow-y:auto;overscroll-behavior:contain;background:var(--bg);color:var(--t);font-size:var(--size);line-height:1.62;outline:0}
    .r[data-paper=sepia]{--bg:#f3e7cf;--t:#40331f;--m:#8a7552;--l:#dfcfae;--a:#9a4a12;--h:#ffd58f}
    .r[data-paper=dark]{--bg:#17171a;--t:#d9d8d4;--m:#8f8e94;--l:#303036;--a:#ffb35c;--h:#54401f}
    @media (prefers-color-scheme:dark){.r[data-paper=auto]{--bg:#17171a;--t:#d9d8d4;--m:#8f8e94;--l:#303036;--a:#ffb35c;--h:#54401f}}
    .r[data-font=serif]{font-family:Georgia,"Times New Roman",serif}
    .r[data-font=sans]{font-family:"Segoe UI Variable Text","Segoe UI",system-ui,sans-serif}
    .bar{position:sticky;top:0;z-index:2;display:flex;align-items:center;gap:4px;padding:8px 14px;background:color-mix(in srgb,var(--bg) 94%,transparent);border-bottom:1px solid var(--l);font:500 14px/1 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif}
    .bar::after{content:"";position:absolute;left:0;bottom:-1px;height:2px;width:100%;background:var(--a);transform-origin:0 0;transform:scaleX(var(--done,0))}
    .bar span{flex:1}
    button{all:unset;box-sizing:border-box;display:inline-grid;place-items:center;min-width:34px;height:34px;padding:0 11px;border-radius:9px;color:var(--m);cursor:pointer;white-space:nowrap}
    button:hover{background:color-mix(in srgb,var(--t) 9%,transparent);color:var(--t)}
    button[aria-pressed=true]{background:color-mix(in srgb,var(--t) 11%,transparent);color:var(--t)}
    button:focus-visible{outline:2px solid var(--a)}
    .p{width:20px;min-width:20px;height:20px;margin:0 5px;padding:0;border-radius:50%;box-shadow:inset 0 0 0 1px rgb(128 128 128/.5)}
    .p[aria-pressed=true]{box-shadow:0 0 0 2px var(--bg),0 0 0 4px var(--a)}
    .p[data-v=auto]{background:linear-gradient(90deg,#fbfaf7 50%,#17171a 50%)!important}.p[data-v=light]{background:#fbfaf7!important}.p[data-v=sepia]{background:#ecd9b0!important}.p[data-v=dark]{background:#17171a!important}
    article{max-width:38em;margin:0 auto;padding:52px 28px 40vh;overflow-wrap:break-word}
    h1{margin:0 0 10px;font-size:1.9em;line-height:1.18;letter-spacing:-.015em;text-wrap:balance}
    .by{margin:0 0 2em;color:var(--m);font:14px/1.4 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif}
    h2,h3,h4,h5,h6{margin:1.7em 0 .5em;line-height:1.28;font-size:1.3em}h3{font-size:1.14em}h4,h5,h6{font-size:1em}
    p,ul,ol,blockquote,pre,figure,table,dl{margin:0 0 1.05em}
    li{margin:.3em 0}ul,ol{padding-left:1.4em}
    a{color:var(--a);text-decoration-thickness:1px;text-underline-offset:.18em}
    img{display:block;max-width:100%;height:auto;margin:1.4em auto;border-radius:8px}img.small{display:inline-block;margin:.2em .4em;vertical-align:middle}
    figcaption{margin-top:-.8em;color:var(--m);font-size:.78em;line-height:1.45;text-align:center}
    blockquote{padding-left:1em;border-left:3px solid var(--l);color:var(--m)}
    pre{overflow-x:auto;padding:14px 16px;border-radius:10px;background:color-mix(in srgb,var(--t) 6%,transparent);font-size:.78em;line-height:1.5}
    code,kbd{font-family:Consolas,monospace;font-size:.9em}pre code{font-size:1em}
    table{display:block;overflow-x:auto;border-collapse:collapse;font-size:.85em}td,th{padding:6px 10px;border:1px solid var(--l);text-align:left}
    hr{border:0;border-top:1px solid var(--l);margin:2em 0}
    .now{background:var(--h);border-radius:4px;box-shadow:0 0 0 6px var(--h)}
    .none{display:grid;place-content:center;gap:16px;justify-items:center;height:100%;text-align:center;font:17px/1.5 "Segoe UI",system-ui,sans-serif}.none button{color:var(--t);background:color-mix(in srgb,var(--t) 9%,transparent)}`;
  function node(tag, props = {}, ...children) {
    const made = Object.assign(document.createElement(tag), props);
    made.append(...children);
    return made;
  }

  // ---------- окно ----------
  function open() {
    if (box) return;
    const found = findArticle();
    // Голоса Windows отдаёт не сразу: просим заранее, пока человек не нажал «Вслух».
    speechSynthesis.getVoices();
    box = document.createElement('div');
    const root = box.attachShadow({ mode: 'closed' });
    const sheet = node('div', { className: 'r', tabIndex: -1 });
    root.append(node('style', { textContent: CSS }), sheet);
    ui = { sheet, choices: [], blocks: [] };
    if (found) article(sheet, found);
    else sheet.append(node('div', { className: 'none' }, 'Здесь не нашлось статьи: на странице слишком мало текста.', node('button', { textContent: 'Закрыть', onclick: close })));
    back = document.activeElement;
    document.documentElement.append(box);
    try { box.popover = 'manual'; box.showPopover(); } catch { /* хватит и z-index */ }
    paint();
    sheet.focus({ preventScroll: true });
  }
  function close() {
    if (!box) return;
    hush();
    box.remove();
    box = ui = null;
    back?.focus?.({ preventScroll: true });
  }
  function article(sheet, found) {
    const choice = (key, value, label, props = {}) => {
      const button = node('button', { textContent: label, onclick: () => set(key, value), ...props });
      button.dataset.v = value;
      ui.choices.push([button, key, value]);
      return button;
    };
    ui.say = node('button', { onclick: () => (voice.on ? pause() : speak()) });
    ui.stop = node('button', { textContent: 'Стоп', onclick: hush });
    ui.rate = node('button', { title: 'Скорость чтения', onclick: () => { const all = [0.8, 1, 1.25, 1.5, 2]; set('rate', all[(all.indexOf(state.rate) + 1) % all.length]); if (voice.on) say(voice.at); } });
    const bar = node('div', { className: 'bar' },
      choice('font', 'serif', 'С засечками'), choice('font', 'sans', 'Без засечек'),
      node('button', { textContent: 'А−', title: 'Мельче', onclick: () => set('size', Math.max(14, state.size - 2)) }),
      node('button', { textContent: 'А+', title: 'Крупнее', onclick: () => set('size', Math.min(34, state.size + 2)) }),
      choice('paper', 'auto', '', { className: 'p', title: 'Как в Bastion' }), choice('paper', 'light', '', { className: 'p', title: 'Белая бумага' }),
      choice('paper', 'sepia', '', { className: 'p', title: 'Тёплая бумага' }), choice('paper', 'dark', '', { className: 'p', title: 'Ночь' }),
      node('span'), ui.say, ui.rate, ui.stop, node('button', { textContent: 'Закрыть', title: 'Esc', onclick: close }));
    const text = node('article', {}, node('h1', { textContent: found.title }), node('p', { className: 'by', textContent: `${found.by} · ${found.minutes} мин чтения` }), found.body);
    sheet.append(bar, text);
    ui.bar = bar;
    ui.lang = found.lang;
    // Вслух читаем по абзацам. Пункт со списком внутри пропускаем: его пункты прочитаем сами.
    ui.blocks = [...text.querySelectorAll('h1,h2,h3,h4,h5,h6,p:not(.by),li,figcaption,dt,dd')].filter((block) => block.textContent.trim() && !block.querySelector('p,li'));
    sheet.addEventListener('scroll', () => bar.style.setProperty('--done', Math.min(1, sheet.scrollTop / Math.max(1, sheet.scrollHeight - sheet.clientHeight))), { passive: true });
    // Щелчок по абзацу во время чтения: читать отсюда.
    text.addEventListener('click', (event) => {
      if (!voice.on || event.target.closest('a')) return;
      const at = ui.blocks.findIndex((block) => block.contains(event.target));
      if (at >= 0) say(at);
    });
  }
  function paint() {
    if (!ui) return;
    const { sheet } = ui;
    sheet.dataset.font = state.font;
    sheet.dataset.paper = state.paper;
    sheet.style.setProperty('--size', `${state.size}px`);
    for (const [button, key, value] of ui.choices) button.setAttribute('aria-pressed', String(state[key] === value));
    if (!ui.say) return;
    ui.say.textContent = voice.on ? 'Пауза' : voice.at >= 0 ? 'Дальше' : 'Вслух';
    ui.rate.textContent = `${String(state.rate).replace('.', ',')}×`;
    ui.stop.style.display = ui.rate.style.display = voice.at >= 0 ? '' : 'none';
  }
  function set(key, value) {
    state[key] = value;
    paint();
    chrome.storage.local.set({ [key]: value }).catch(() => {});
  }

  // ---------- вслух ----------
  const voice = { on: false, at: -1, turn: 0 };
  /// Голос под язык текста. Кириллица важнее атрибута lang: его часто забывают поменять.
  function pick(text) {
    const lang = /[іїєґ]/i.test(text) ? 'uk' : /[а-яё]/i.test(text) ? 'ru' : ui.lang && ui.lang !== 'ru' ? ui.lang : 'en';
    const fit = speechSynthesis.getVoices().filter((v) => v.lang.toLowerCase().startsWith(lang));
    return { lang, found: fit.find((v) => /natural|online/i.test(v.name)) || fit.find((v) => v.default) || fit[0] };
  }
  /// Длинный абзац движок обрывает: режем по предложениям.
  function parts(text) {
    const out = [''];
    for (const piece of text.replace(/\s+/g, ' ').trim().match(/[^.!?…]+[.!?…]*\s*/g) || []) {
      if (out.at(-1).length + piece.length > 220 && out.at(-1)) out.push('');
      out[out.length - 1] += piece;
    }
    return out.filter((part) => part.trim());
  }
  function say(at) {
    speechSynthesis.cancel();
    for (const block of ui.blocks) block.classList.remove('now');
    const block = ui.blocks[at];
    if (!block) return hush();
    const turn = ++voice.turn;
    voice.at = at;
    voice.on = true;
    block.classList.add('now');
    const place = block.getBoundingClientRect();
    if (place.top < 70 || place.bottom > innerHeight - 40) block.scrollIntoView({ block: 'center', behavior: 'smooth' });
    const list = parts(block.textContent);
    if (!list.length) return say(at + 1);
    const { lang, found } = pick(block.textContent);
    list.forEach((part, i) => {
      const speech = new SpeechSynthesisUtterance(part);
      speech.lang = found?.lang || lang;
      if (found) speech.voice = found;
      speech.rate = state.rate;
      if (i === list.length - 1) speech.onend = () => { if (turn === voice.turn && voice.on) say(at + 1); };
      speech.onerror = (event) => {
        if (turn !== voice.turn || ['canceled', 'interrupted'].includes(event.error)) return;
        hush();
        if (ui) ui.say.textContent = 'Нет голоса для этого языка';
      };
      speechSynthesis.speak(speech);
    });
    paint();
  }
  const speak = () => say(Math.max(0, voice.at));
  function pause() {
    voice.turn++;
    voice.on = false;
    speechSynthesis.cancel();
    paint();
  }
  function hush() {
    if (voice.at < 0) return;
    pause();
    voice.at = -1;
    for (const block of ui.blocks) block.classList.remove('now');
    paint();
  }
  addEventListener('pagehide', () => { if (voice.on) speechSynthesis.cancel(); });

  // ---------- клавиши и окошко расширения ----------
  addEventListener('keydown', (event) => {
    const plain = !event.ctrlKey && !event.metaKey && !event.shiftKey;
    if (event.code === 'KeyR' && event.altKey && plain) {
      event.preventDefault();
      event.stopImmediatePropagation();
      if (box) close(); else open();
    } else if (box && event.key === 'Escape') {
      event.preventDefault();
      event.stopImmediatePropagation();
      close();
    } else if (box && !event.ctrlKey && !event.metaKey && !event.altKey) event.stopImmediatePropagation(); // страница под читалкой клавиш не слышит
  }, true);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) if (key in DEFAULTS) state[key] = newValue ?? DEFAULTS[key];
    paint();
    if (changes.ask && !document.hidden) {
      open();
      chrome.storage.local.set({ answer: changes.ask.newValue });
    }
  });
  chrome.storage.local.get(DEFAULTS).then((saved) => { Object.assign(state, saved); paint(); });
})();
