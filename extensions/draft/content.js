'use strict';
// Черновик: запоминает текст в больших полях и предлагает вернуть его в пустое поле.
(() => {
  const DEFAULTS = { on: true, offer: true, off: [] };
  const LEAST = 12;
  const PAUSE = 700;
  const KEEP = 30 * 86400000;
  const MOST = 300;
  const state = { ...DEFAULTS };
  const host = location.hostname.replace(/^www\./, '');
  const page = location.origin === 'null' ? '' : location.origin + location.pathname;
  const SECRET = /pass|парол|card|cvv|cvc|карт[аы]|iban|otp|code|код|pin\b|token|secret|2fa|captcha/i;
  /// Поле → черновик, который сейчас пишется.
  const fields = new WeakMap();
  const waiting = new Map();
  let offer = null;

  const on = () => state.on && !!page && !state.off.includes(host);
  /// Поле под курсором: большое текстовое, строка или редактор сайта.
  function field(target) {
    if (!(target instanceof Element)) return null;
    if (target.isContentEditable) {
      let node = target;
      while (node.parentElement?.isContentEditable) node = node.parentElement;
      return node;
    }
    const line = target instanceof HTMLInputElement && target.type === 'text';
    if (!line && !(target instanceof HTMLTextAreaElement)) return null;
    // Пароль могли показать «глазом»: тогда поле уже text, но имя и подсказка его выдают.
    const names = [target.name, target.id, target.placeholder, target.autocomplete, target.getAttribute('aria-label')].join(' ');
    return SECRET.test(names) || /^(cc-|one-time|new-p|current-p)/.test(target.autocomplete) ? null : target;
  }
  const read = (node) => ('value' in node ? node.value : node.innerText).replace(/\u200b/g, '').trimEnd();
  function name(node) {
    if (node.id) return `#${node.id}`;
    if (node.name) return node.name;
    const same = [...document.querySelectorAll(node.isContentEditable ? '[contenteditable]' : node.nodeName)];
    return `${node.nodeName}${same.indexOf(node)}`;
  }

  // ---------- запись ----------
  function save(node) {
    clearTimeout(waiting.get(node));
    waiting.delete(node);
    if (!on()) return;
    const text = read(node);
    const draft = fields.get(node);
    if (!text) {
      // Поле опустело само: сообщение ушло. Текст остаётся в списке, но возвращать его не предлагаем.
      if (draft) { fields.delete(node); chrome.storage.local.set({ [draft.key]: { ...draft.data, sent: true } }).catch(() => {}); }
      return;
    }
    if (text.length < LEAST && !draft) return;
    const now = Date.now();
    const key = draft?.key || `draft:${now}:${Math.random().toString(36).slice(2, 7)}`;
    const data = { text, page, field: name(node), title: document.title || host, at: now, sent: false };
    fields.set(node, { key, data });
    chrome.storage.local.set({ [key]: data }).catch(() => {});
  }
  addEventListener('input', (event) => {
    const node = field(event.composedPath()[0]);
    if (!node) return;
    if (offer?.node === node) forget();
    clearTimeout(waiting.get(node));
    // Поле очистили: узнать об этом надо сразу, пока не написали новое.
    if (!read(node)) return save(node);
    waiting.set(node, setTimeout(() => save(node), PAUSE));
  }, true);
  const flush = () => { for (const node of [...waiting.keys()]) save(node); };
  addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  addEventListener('submit', (event) => {
    if (!(event.target instanceof HTMLFormElement)) return;
    for (const node of event.target.elements) {
      if (!fields.has(node) && !waiting.has(node)) continue;
      save(node);
      const draft = fields.get(node);
      if (draft) chrome.storage.local.set({ [draft.key]: { ...draft.data, sent: true } }).catch(() => {});
    }
  }, true);
  // Чат очищает поле без события input. Смотрим после Enter и щелчка.
  const check = () => setTimeout(() => {
    const node = field(document.activeElement);
    if (node && fields.has(node) && !read(node)) save(node);
  }, 250);
  addEventListener('keyup', (event) => { if (event.key === 'Enter') check(); }, true);
  addEventListener('click', check, true);

  // ---------- вернуть ----------
  const seen = new WeakSet();
  addEventListener('focusin', async (event) => {
    const node = field(event.composedPath()[0]);
    if (!node || seen.has(node) || !on() || !state.offer || read(node)) return;
    seen.add(node);
    const all = await chrome.storage.local.get(null).catch(() => ({}));
    const found = Object.entries(all)
      .filter(([key, d]) => key.startsWith('draft:') && !d.sent && d.page === page && d.field === name(node))
      .sort((a, b) => b[1].at - a[1].at)[0];
    if (found && node.isConnected && !read(node)) suggest(node, ...found);
  }, true);

  const CSS = `
    :host{all:initial;position:fixed;left:0;top:0;z-index:2147483647}
    div{display:flex;align-items:center;gap:2px;padding:4px;border-radius:12px;background:rgb(24 24 28/.92);box-shadow:0 4px 18px rgb(0 0 0/.3),inset 0 0 0 1px rgb(255 255 255/.1);font:500 13px/1 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;color:#fff;white-space:nowrap}
    button{all:unset;padding:8px 10px;border-radius:9px;cursor:pointer}
    button:hover{background:rgb(255 255 255/.14)}
    button:first-child{max-width:320px;overflow:hidden;text-overflow:ellipsis}
    small{margin-left:8px;font-size:12px;color:#b9b9c4}`;
  function suggest(node, key, data) {
    forget();
    const box = document.createElement('div');
    const root = box.attachShadow({ mode: 'closed' });
    const make = (tag, text = '') => Object.assign(document.createElement(tag), { textContent: text });
    const [style, bar, yes, no, peek] = [make('style', CSS), make('div'), make('button', 'Вернуть черновик'), make('button', '✕'), make('small', data.text.replace(/\s+/g, ' ').slice(0, 40))];
    no.title = 'Не нужно';
    yes.append(peek);
    bar.append(yes, no);
    root.append(style, bar);
    // Поле не должно терять курсор от щелчка по подсказке.
    bar.addEventListener('mousedown', (event) => event.preventDefault());
    yes.addEventListener('click', () => { forget(); put(node, data.text); fields.set(node, { key, data }); });
    no.addEventListener('click', forget);
    document.documentElement.append(box);
    const place = () => {
      if (!node.isConnected) return forget();
      const field = node.getBoundingClientRect();
      const mine = bar.getBoundingClientRect();
      const above = field.top - mine.height - 8;
      const y = field.bottom + mine.height + 12 < innerHeight ? field.bottom + 8 : Math.max(8, above);
      box.style.transform = `translate(${Math.min(Math.max(8, field.left), innerWidth - mine.width - 8)}px,${y}px)`;
    };
    place();
    addEventListener('scroll', place, { capture: true, passive: true });
    addEventListener('resize', place);
    offer = { node, box, stop: () => { removeEventListener('scroll', place, { capture: true }); removeEventListener('resize', place); } };
  }
  function forget() {
    offer?.stop();
    offer?.box.remove();
    offer = null;
  }
  addEventListener('focusout', (event) => { if (offer && event.composedPath()[0] === offer.node) setTimeout(() => { if (offer && !offer.node.matches(':focus')) forget(); }, 200); }, true);
  /// Как будто текст напечатали: иначе React и другие не заметят его в поле.
  function put(node, text) {
    node.focus();
    if (document.execCommand('insertText', false, text) && read(node)) return;
    if (!('value' in node)) return;
    const { set } = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(node), 'value');
    set.call(node, text);
    node.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
  }

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) if (key in DEFAULTS) state[key] = newValue ?? DEFAULTS[key];
  });
  chrome.storage.local.get({ ...DEFAULTS, cleaned: 0 }).then(async ({ cleaned, ...saved }) => {
    Object.assign(state, saved);
    // Раз в сутки убираем старое.
    if (window !== window.top || Date.now() - cleaned < 86400000) return;
    const all = Object.entries(await chrome.storage.local.get(null)).filter(([key]) => key.startsWith('draft:')).sort((a, b) => b[1].at - a[1].at);
    await chrome.storage.local.remove(all.filter(([, d], i) => i >= MOST || d.at < Date.now() - KEEP).map(([key]) => key));
    await chrome.storage.local.set({ cleaned: Date.now() });
  }).catch(() => {});
})();
