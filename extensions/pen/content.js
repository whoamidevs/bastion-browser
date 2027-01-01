'use strict';
// Карандаш: рисунок лежит в координатах страницы и прокручивается вместе с ней.
(() => {
  if (window !== window.top) return;
  const DEFAULTS = { tool: 'pen', color: '#ff3b5c', width: 5 };
  const COLORS = ['#ff3b5c', '#ff9f0a', '#ffd60a', '#30c55b', '#2f8cff', '#a05cff', '#111111', '#ffffff'];
  const WIDTHS = [3, 5, 10];
  const TOOLS = {
    hand: ['Листать', 'Рисунок остаётся, страница снова ваша', 'M9 11V5.500a1.500 1.500 0 0 1 3 0V10m0-5.500a1.500 1.500 0 0 1 3 0V10m0-3.500a1.500 1.500 0 0 1 3 0V14c0 4-2.500 7-6 7-3 0-4.500-1.500-6-4l-2-3.500c-.8-1.500 1-2.500 2-1.300L9 14'],
    pen: ['Карандаш', '', 'M4 20l1-4.500L16.500 4a2 2 0 0 1 3 0l.5.500a2 2 0 0 1 0 3L8.500 19z'],
    marker: ['Маркер', '', 'M9 14 17 4l4 3-8 10zm0 0-2 4h5l1-1M4 21h16'],
    arrow: ['Стрелка', '', 'M5 19 19 5m-9 0h9v9'],
    rect: ['Рамка', '', 'M4 6h16v12H4z'],
    oval: ['Овал', '', 'M12 6c5 0 8.500 2.700 8.500 6S17 18 12 18s-8.500-2.700-8.500-6S7 6 12 6z'],
    erase: ['Ластик', 'Проведите по линии, чтобы стереть её', 'M8 20 3.500 15.500 14 5l6 6-9 9zm0 0h12M8.500 10.500l6 6'],
  };
  const NS = 'http://www.w3.org/2000/svg';
  const state = { ...DEFAULTS };
  let box = null;
  let ui = null;
  let done = [];
  let undone = [];

  const CSS = `
    :host{all:initial!important;position:absolute!important;inset:0 auto auto 0!important;width:0!important;height:0!important;margin:0!important;padding:0!important;border:0!important;overflow:visible!important;z-index:2147483646!important;display:block!important}
    .ink{position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none;fill:none;stroke-linecap:round;stroke-linejoin:round}
    .pad{position:fixed;inset:0;cursor:crosshair;touch-action:none}
    .pad[data-tool=hand]{display:none}.pad[data-tool=erase]{cursor:cell}
    .bar{position:fixed;left:50%;bottom:22px;display:flex;align-items:center;gap:2px;padding:6px;border-radius:17px;background:rgb(26 26 31/.94);box-shadow:0 8px 30px rgb(0 0 0/.35),inset 0 0 0 1px rgb(255 255 255/.1);transform:translateX(-50%);user-select:none}
    button{all:unset;box-sizing:border-box;display:grid;place-items:center;width:36px;height:36px;border-radius:11px;color:#d9d9e2;cursor:pointer}
    button:hover{background:rgb(255 255 255/.12)}
    button:focus-visible{outline:2px solid #8b9cff}
    button[aria-pressed=true]{background:#fff;color:#17171c}
    button:disabled{opacity:.35;cursor:default;background:none}
    svg.i{width:21px;height:21px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
    .c{width:26px}.c i{width:17px;height:17px;border-radius:50%;background:var(--c);box-shadow:0 0 0 1px rgb(255 255 255/.25)}
    .c[aria-pressed=true]{background:none}.c[aria-pressed=true] i{box-shadow:0 0 0 2px #1a1a1f,0 0 0 4px #fff}
    .w{width:28px}.w i{width:var(--w);height:var(--w);border-radius:50%;background:currentColor}
    hr{width:1px;height:22px;margin:0 5px;border:0;background:rgb(255 255 255/.16)}
    @media (max-width:640px){.bar{flex-wrap:wrap;justify-content:center;width:min(96vw,380px)}}`;
  const make = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const svg = (tag, props) => {
    const node = document.createElementNS(NS, tag);
    for (const [key, value] of Object.entries(props)) node.setAttribute(key, value);
    return node;
  };
  const icon = (d) => { const node = svg('svg', { class: 'i', viewBox: '0 0 24 24' }); node.append(svg('path', { d })); return node; };

  function open() {
    if (box) { set('tool', state.tool === 'hand' ? 'pen' : state.tool); return; }
    if (state.tool === 'hand') state.tool = 'pen';
    done = [];
    undone = [];
    box = document.createElement('div');
    const root = box.attachShadow({ mode: 'closed' });
    const choices = [];
    const choice = (key, value, props, content) => {
      const button = make('button', { onclick: () => set(key, value), ...props }, content);
      choices.push([button, key, value]);
      return button;
    };
    const dot = (name, value) => { const i = make('i'); i.style.setProperty(name, value); return i; };
    ui = {
      choices,
      ink: svg('svg', { class: 'ink' }),
      pad: make('div', { className: 'pad' }),
      undo: make('button', { title: 'Отменить (Ctrl+Z)', onclick: undo }, icon('M9 7 4 12l5 5M4 12h10a5 5 0 0 1 0 10h-2')),
      clear: make('button', { title: 'Стереть всё', onclick: clear }, icon('M4 7h16M9 7V4h6v3M6.500 7l1 13h9l1-13')),
    };
    const bar = make('div', { className: 'bar' },
      ...Object.entries(TOOLS).map(([key, [title, hint, d]]) => choice('tool', key, { title: hint ? `${title}: ${hint}` : title }, icon(d))),
      make('hr'),
      ...COLORS.map((color) => choice('color', color, { className: 'c', title: 'Цвет' }, dot('--c', color))),
      make('hr'),
      ...WIDTHS.map((width, i) => choice('width', width, { className: 'w', title: ['Тонко', 'Обычно', 'Толсто'][i] }, dot('--w', `${[5, 9, 14][i]}px`))),
      make('hr'), ui.undo, ui.clear,
      make('button', { title: 'Закрыть (Esc)', onclick: close }, icon('M6 6l12 12M18 6 6 18')));
    root.append(make('style', { textContent: CSS }), ui.ink, ui.pad, bar);
    ui.pad.addEventListener('pointerdown', down);
    ui.pad.addEventListener('pointermove', move);
    ui.pad.addEventListener('pointerup', up);
    ui.pad.addEventListener('pointercancel', up);
    document.documentElement.append(box);
    // Верхний слой: цвета не меняет ни фильтр «Ночи», ни сам сайт.
    try { box.popover = 'manual'; box.showPopover(); } catch { /* хватит и z-index */ }
    paint();
  }
  function close() {
    box?.remove();
    box = ui = null;
  }
  function paint() {
    if (!ui) return;
    ui.pad.dataset.tool = state.tool;
    for (const [button, key, value] of ui.choices) button.setAttribute('aria-pressed', String(state[key] === value));
    ui.undo.disabled = !done.length;
    ui.clear.disabled = !ui.ink.childElementCount;
  }
  function set(key, value) {
    state[key] = value;
    // Выбрали цвет или толщину — значит, хотят рисовать.
    if (key !== 'tool' && ['hand', 'erase'].includes(state.tool)) state.tool = 'pen';
    paint();
    chrome.storage.local.set({ color: state.color, width: state.width, tool: state.tool }).catch(() => {});
  }

  // ---------- линии ----------
  /// Точка в координатах рисунка: сайт мог сдвинуть корень страницы отступом.
  function point(event) {
    const base = box.getBoundingClientRect();
    return [Math.round((event.clientX - base.left) * 10) / 10, Math.round((event.clientY - base.top) * 10) / 10];
  }
  /// Плавная линия: кривые через середины отрезков.
  function smooth(points) {
    if (points.length < 3) { const [a, b = a] = points; return `M${a}L${b[0] + 0.01} ${b[1]}`; }
    let d = `M${points[0]}`;
    for (let i = 1; i < points.length - 1; i++) d += `Q${points[i]} ${(points[i][0] + points[i + 1][0]) / 2} ${(points[i][1] + points[i + 1][1]) / 2}`;
    return `${d}L${points.at(-1)}`;
  }
  function shape(tool, points, width, even) {
    const [x1, y1] = points[0];
    let [x2, y2] = points.at(-1);
    if (tool === 'arrow') {
      const angle = Math.atan2(y2 - y1, x2 - x1);
      const size = Math.min(12 + width * 2.4, Math.hypot(x2 - x1, y2 - y1) * 0.6);
      const wing = (turn) => `${x2 - size * Math.cos(angle + turn)} ${y2 - size * Math.sin(angle + turn)}`;
      return `M${x1} ${y1}L${x2} ${y2}M${wing(0.5)}L${x2} ${y2}L${wing(-0.5)}`;
    }
    if (tool !== 'rect' && tool !== 'oval') return smooth(points);
    if (even) {
      const side = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
      x2 = x1 + side * (Math.sign(x2 - x1) || 1);
      y2 = y1 + side * (Math.sign(y2 - y1) || 1);
    }
    if (tool === 'rect') return `M${x1} ${y1}H${x2}V${y2}H${x1}Z`;
    const [rx, ry] = [Math.abs(x2 - x1) / 2, Math.abs(y2 - y1) / 2];
    const [left, middle] = [Math.min(x1, x2), (y1 + y2) / 2];
    return `M${left} ${middle}a${rx} ${ry} 0 1 0 ${rx * 2} 0a${rx} ${ry} 0 1 0 ${-rx * 2} 0`;
  }
  let line = null;
  function down(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    ui.pad.setPointerCapture(event.pointerId);
    const { tool } = state;
    if (tool === 'erase') { line = { tool, gone: [], from: point(event) }; erase(event); return; }
    const wide = tool === 'marker';
    line = { tool, points: [point(event)], width: wide ? state.width * 4 : state.width };
    line.node = svg('path', { stroke: state.color, 'stroke-width': line.width, 'stroke-opacity': wide ? 0.42 : 1 });
    // Белое и чёрное видно на любом фоне, рисунку тень не мешает.
    if (!wide) line.node.style.filter = 'drop-shadow(0 1px 1.5px rgb(0 0 0/.35))';
    line.node.setAttribute('d', shape(tool, line.points, line.width));
    ui.ink.append(line.node);
  }
  function move(event) {
    if (!line) return;
    if (line.tool === 'erase') return erase(event);
    for (const part of event.getCoalescedEvents?.() || [event]) {
      const next = point(part);
      const last = line.points.at(-1);
      if (Math.hypot(next[0] - last[0], next[1] - last[1]) > 1.5) line.points.push(next);
    }
    line.node.setAttribute('d', shape(line.tool, line.points, line.width, event.shiftKey));
  }
  function up() {
    if (!line) return;
    const ended = line;
    line = null;
    if (ended.tool === 'erase') { if (ended.gone.length) act({ gone: ended.gone }); return; }
    // Случайный щелчок фигурой ничего не рисует.
    if (ended.points.length < 2 && !['pen', 'marker'].includes(ended.tool)) { ended.node.remove(); return; }
    act({ added: ended.node });
  }
  function erase(event) {
    const to = point(event);
    const { from } = line;
    const steps = Math.max(1, Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / 4));
    for (let i = 0; i <= steps; i++) {
      const spot = new DOMPoint(from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps);
      for (const node of [...ui.ink.children]) {
        const width = Number(node.getAttribute('stroke-width'));
        node.style.strokeWidth = Math.max(16, width);
        const hit = node.isPointInStroke(spot);
        node.style.strokeWidth = '';
        if (hit) { line.gone.push([node, node.nextSibling]); node.remove(); }
      }
    }
    line.from = to;
  }
  function act(step) { done.push(step); undone = []; paint(); }
  function undo() {
    const step = done.pop();
    if (!step) return;
    if (step.added) step.added.remove();
    else for (const [node, before] of [...step.gone].reverse()) ui.ink.insertBefore(node, before?.parentNode === ui.ink ? before : null);
    undone.push(step);
    paint();
  }
  function redo() {
    const step = undone.pop();
    if (!step) return;
    if (step.added) ui.ink.append(step.added); else for (const [node] of step.gone) node.remove();
    done.push(step);
    paint();
  }
  function clear() {
    const gone = [...ui.ink.children].map((node) => [node, node.nextSibling]);
    if (!gone.length) return;
    ui.ink.replaceChildren();
    act({ gone });
  }

  addEventListener('keydown', (event) => {
    const { code } = event;
    if (code === 'KeyP' && event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      event.preventDefault();
      if (box) close(); else open();
      return;
    }
    if (!box) return;
    const command = event.ctrlKey || event.metaKey;
    if (event.key === 'Escape') close();
    else if (state.tool !== 'hand' && command && code === 'KeyZ') { if (event.shiftKey) redo(); else undo(); } else if (state.tool !== 'hand' && command && code === 'KeyY') redo();
    else return;
    event.preventDefault();
    event.stopImmediatePropagation();
  }, true);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.ask || document.hidden) return;
    open();
    chrome.storage.local.set({ answer: changes.ask.newValue });
  });
  chrome.storage.local.get(DEFAULTS).then((saved) => { if (saved.tool in TOOLS) Object.assign(state, saved); });
})();
