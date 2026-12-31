'use strict';
// Маркер: выделения рисует CSS Highlight API, поэтому разметка страницы не меняется.
// Место выделения помним цитатой и соседним текстом: страница может немного измениться.
(() => {
  if (!globalThis.CSS?.highlights || !(document.body instanceof HTMLElement)) return;
  const COLORS = { yellow: ['Жёлтый', '#ffd54a'], green: ['Зелёный', '#8be28b'], blue: ['Голубой', '#8ecbff'], pink: ['Розовый', '#ffa3c7'] };
  const CONTEXT = 32;
  const MAX = 5000;
  let bubble = true;
  let page = '';
  let items = [];
  /// id выделения → Range на странице.
  const ranges = new Map();

  const address = () => location.href.split('#')[0];
  const keyOf = (url) => `page:${url}`;

  const sheet = document.createElement('style');
  sheet.textContent = Object.entries(COLORS)
    .map(([name, [, color]]) => `::highlight(bastion-${name}){background-color:${color};color:#17171c}`).join('');
  const paint = {};
  for (const name of Object.keys(COLORS)) {
    paint[name] = new Highlight();
    CSS.highlights.set(`bastion-${name}`, paint[name]);
  }

  // ---------- текст страницы ----------
  function readText() {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, (node) => (
      /^(SCRIPT|STYLE|NOSCRIPT|TEXTAREA|TEMPLATE)$/.test(node.parentNode.nodeName) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT));
    const nodes = [];
    let text = '';
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      nodes.push([text.length, node]);
      text += node.data;
    }
    return { text, nodes };
  }
  function point({ nodes }, offset, end) {
    let low = 0;
    let high = nodes.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (end ? nodes[mid][0] < offset : nodes[mid][0] <= offset) low = mid; else high = mid - 1;
    }
    const [start, node] = nodes[low];
    return [node, Math.min(offset - start, node.data.length)];
  }
  const common = (a, b, back) => {
    let n = 0;
    while (n < a.length && n < b.length && (back ? a.at(-1 - n) === b.at(-1 - n) : a[n] === b[n])) n++;
    return n;
  };
  /// Самое похожее по соседям место цитаты.
  function locate(content, item) {
    let best = -1;
    let score = -1;
    for (let at = content.text.indexOf(item.text); at >= 0; at = content.text.indexOf(item.text, at + 1)) {
      const now = common(content.text.slice(Math.max(0, at - CONTEXT), at), item.before, true)
        + common(content.text.slice(at + item.text.length, at + item.text.length + CONTEXT), item.after, false);
      if (now > score) { best = at; score = now; }
    }
    if (best < 0) return null;
    const range = document.createRange();
    range.setStart(...point(content, best, false));
    range.setEnd(...point(content, best + item.text.length, true));
    return range;
  }
  function offsetOf({ nodes }, container, offset) {
    const mark = document.createRange();
    mark.setStart(container, offset);
    for (const [start, node] of nodes) {
      if (node === container) return start + offset;
      if (mark.comparePoint(node, 0) >= 0) return start;
    }
    const last = nodes.at(-1);
    return last ? last[0] + last[1].data.length : 0;
  }

  function redraw() {
    for (const highlight of Object.values(paint)) highlight.clear();
    for (const item of items) {
      const range = ranges.get(item.id);
      if (range) paint[item.color]?.add(range);
    }
  }
  /// true — нашлись все.
  function restore() {
    const missing = items.filter((item) => {
      const range = ranges.get(item.id);
      return !range || !range.startContainer.isConnected || range.collapsed;
    });
    if (missing.length) {
      const content = readText();
      for (const item of missing) {
        const range = locate(content, item);
        if (range) ranges.set(item.id, range); else ranges.delete(item.id);
      }
    }
    if (items.length && !sheet.isConnected) (document.head || document.documentElement).append(sheet);
    redraw();
    return items.every((item) => ranges.has(item.id));
  }
  // Страница дорисовывает текст сама: ищем недостающее, пока она меняется, но не вечно.
  let watcher = null;
  let retry = 0;
  function watch() {
    watcher?.disconnect();
    if (!items.length || restore()) return;
    const until = Date.now() + 20000;
    watcher = new MutationObserver(() => {
      if (retry) return;
      retry = setTimeout(() => {
        retry = 0;
        if (restore() || Date.now() > until) watcher.disconnect();
      }, 600);
    });
    watcher.observe(document.body, { childList: true, subtree: true });
  }

  async function load() {
    const url = address();
    page = url;
    const key = keyOf(url);
    const saved = (await chrome.storage.local.get(key))[key];
    if (page !== url) return;
    items = saved?.items || [];
    ranges.clear();
    close();
    watch();
  }
  /// Свои записи: их же потом сообщает onChanged, а заметку тем временем дописывают.
  const sent = [];
  function save() {
    const key = keyOf(page);
    sent.push(JSON.stringify(items));
    if (!items.length) return chrome.storage.local.remove(key);
    return chrome.storage.local.set({ [key]: { title: document.title || page, at: Date.now(), items } });
  }

  // ---------- окошко ----------
  let box = null;
  let panel = null;
  const CSS_TEXT = `
    :host{all:initial;position:absolute;z-index:2147483647;left:0;top:0}
    .p{position:absolute;display:flex;flex-direction:column;gap:8px;padding:7px;border-radius:14px;background:#26262c;color:#f3f3f7;box-shadow:0 8px 28px rgb(0 0 0/.35),inset 0 0 0 1px rgb(255 255 255/.1);font:13px/1.4 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;animation:in .16s ease-out}
    @keyframes in{from{opacity:0;transform:translateY(4px)}}
    @media (prefers-reduced-motion:reduce){.p{animation:none}}
    .r{display:flex;align-items:center;gap:4px}
    button{all:unset;box-sizing:border-box;cursor:pointer;border-radius:9px}
    button:focus-visible{outline:2px solid #8b9cff}
    .c{display:grid;place-items:center;width:30px;height:30px}
    .c::before{content:"";width:20px;height:20px;border-radius:50%;background:var(--c);transition:transform .12s}
    .c:hover::before{transform:scale(1.18)}
    .c.on::before{box-shadow:0 0 0 2px #26262c,0 0 0 4px var(--c)}
    .t{padding:5px 10px;font-weight:500}
    .t:hover{background:rgb(255 255 255/.12)}
    .g{flex:1}
    textarea{all:unset;box-sizing:border-box;width:268px;height:76px;padding:8px 10px;border-radius:9px;background:rgb(255 255 255/.08);white-space:pre-wrap;overflow:auto;cursor:text}
    textarea::placeholder{color:#a0a0ad}`;
  function open(rect, build) {
    close();
    box = document.createElement('div');
    const root = box.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = CSS_TEXT;
    panel = document.createElement('div');
    panel.className = 'p';
    build(panel);
    root.append(style, panel);
    // Горячие клавиши сайта не должны ловить то, что пишут в заметке.
    for (const type of ['keydown', 'keyup', 'keypress', 'mouseup', 'mousedown', 'click']) {
      box.addEventListener(type, (event) => { if (event.key !== 'Escape') event.stopPropagation(); });
    }
    document.documentElement.append(box);
    // Высоту и сдвиг документа меряем самим окошком: у html бывают свои отступы.
    const zero = box.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = panel;
    const x = Math.min(Math.max(8, rect.left + rect.width / 2 - w / 2), innerWidth - w - 16);
    const y = rect.bottom + 10 + h < innerHeight || rect.top < h + 14 ? rect.bottom + 10 : rect.top - h - 10;
    panel.style.left = `${x - zero.left}px`;
    panel.style.top = `${y - zero.top}px`;
  }
  function close() {
    box?.remove();
    box = panel = null;
  }
  const button = (className, text, title, act) => {
    const b = document.createElement('button');
    b.className = className; b.textContent = text; b.title = title;
    b.addEventListener('click', act);
    return b;
  };
  const dots = (chosen, act) => Object.entries(COLORS).map(([name, [title, color]]) => {
    const dot = button(name === chosen ? 'c on' : 'c', '', title, () => act(name));
    dot.style.setProperty('--c', color);
    return dot;
  });
  const row = (...children) => {
    const r = document.createElement('div');
    r.className = 'r';
    r.append(...children);
    return r;
  };

  function add(selected, color) {
    const content = readText();
    let start = offsetOf(content, selected.startContainer, selected.startOffset);
    let end = offsetOf(content, selected.endContainer, selected.endOffset);
    while (start < end && /\s/.test(content.text[start])) start++;
    while (end > start && /\s/.test(content.text[end - 1])) end--;
    if (start >= end) return close();
    const item = {
      id: crypto.randomUUID?.() || `${Date.now()}-${Math.random()}`,
      text: content.text.slice(start, Math.min(end, start + MAX)),
      before: content.text.slice(Math.max(0, start - CONTEXT), start),
      after: content.text.slice(end, end + CONTEXT),
      color, note: '', at: Date.now(),
    };
    items.push(item);
    getSelection().removeAllRanges();
    restore();
    save();
    close();
  }
  function edit(item, rect) {
    open(rect, (p) => {
      const note = document.createElement('textarea');
      note.placeholder = 'Заметка';
      note.value = item.note;
      note.addEventListener('input', () => { item.note = note.value; save(); });
      p.append(note, row(
        ...dots(item.color, (color) => { item.color = color; redraw(); save(); edit(item, rect); }),
        Object.assign(document.createElement('span'), { className: 'g' }),
        button('t', 'Удалить', 'Убрать выделение', () => {
          items = items.filter((other) => other !== item);
          ranges.delete(item.id);
          redraw();
          save();
          close();
        }),
      ));
    });
  }

  function hit(x, y) {
    for (const item of items) {
      const range = ranges.get(item.id);
      if (!range) continue;
      const rect = Array.from(range.getClientRects()).find((r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom);
      if (rect) return [item, rect];
    }
    return null;
  }
  const inside = (event) => box && event.composedPath().includes(box);

  document.addEventListener('mousedown', (event) => { if (!inside(event)) close(); }, true);
  document.addEventListener('mouseup', (event) => {
    if (!bubble || event.button !== 0 || inside(event)) return;
    // Выделение браузер обновляет после этого события.
    setTimeout(() => {
      const selection = getSelection();
      if (!selection.rangeCount || selection.isCollapsed || !selection.toString().trim()) return;
      const range = selection.getRangeAt(0).cloneRange();
      const parent = range.commonAncestorContainer;
      const element = parent instanceof Element ? parent : parent.parentElement;
      if (!element || !document.body.contains(element) || element.isContentEditable || element.closest('input,textarea')) return;
      const rects = range.getClientRects();
      if (rects.length) open(rects[rects.length - 1], (p) => p.append(row(...dots('', (color) => add(range, color)))));
    });
  }, true);
  document.addEventListener('click', (event) => {
    if (inside(event) || !items.length || !getSelection().isCollapsed) return;
    if (event.target instanceof Element && event.target.closest('a,button,input,textarea,select')) return;
    const found = hit(event.clientX, event.clientY);
    if (found) edit(...found);
  });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && box) close(); }, true);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    if (changes.bubble) bubble = changes.bubble.newValue ?? true;
    const change = changes[keyOf(page)];
    if (!change) return;
    const fresh = change.newValue?.items || [];
    const own = sent.indexOf(JSON.stringify(fresh));
    if (own >= 0) { sent.splice(0, own + 1); return; }
    items = fresh;
    for (const id of ranges.keys()) if (!items.some((item) => item.id === id)) ranges.delete(id);
    watch();
  });
  // Сайты-приложения меняют адрес без загрузки страницы.
  setInterval(() => { if (!document.hidden && address() !== page) load(); }, 1000);
  chrome.storage.local.get({ bubble: true }).then((saved) => { bubble = saved.bubble; });
  load();
})();
