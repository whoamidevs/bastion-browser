'use strict';
// Копирка: на включённых сайтах обработчики страницы не узнают о копировании, вставке и правой кнопке.
(() => {
  const DEFAULTS = { all: false, sites: [] };
  const state = { ...DEFAULTS };
  // Рамка внутри страницы слушается сайта, на котором её открыли.
  const top = (() => {
    try { return new URL(location.ancestorOrigins?.length ? location.ancestorOrigins[location.ancestorOrigins.length - 1] : location.href).hostname; } catch { return location.hostname; }
  })().replace(/^www\./, '');
  let style = null;
  const on = () => state.all || state.sites.includes(top);

  function apply() {
    if (!on()) { style?.remove(); style = null; return; }
    if (style?.isConnected) return;
    style = document.createElement('style');
    style.textContent = '*,*::before,*::after{user-select:text!important;-webkit-user-select:text!important}::selection{background:#3478e5!important;color:#fff!important}';
    (document.head || document.documentElement).append(style);
  }
  // Скрипты расширений встают раньше скриптов страницы, поэтому дальше событие не идёт.
  // Само действие браузера остаётся: его никто не успел отменить.
  for (const type of ['copy', 'cut', 'paste', 'beforecopy', 'beforecut', 'beforepaste', 'contextmenu', 'selectstart', 'dragstart']) {
    addEventListener(type, (event) => { if (on()) event.stopImmediatePropagation(); }, true);
  }
  addEventListener('keydown', (event) => {
    if (on() && (event.ctrlKey || event.metaKey) && !event.altKey && ['KeyC', 'KeyX', 'KeyV', 'KeyA'].includes(event.code)) event.stopImmediatePropagation();
  }, true);

  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) if (key in DEFAULTS) state[key] = newValue ?? DEFAULTS[key];
    if (changes.ask && !document.hidden && window === window.top) chrome.storage.local.set({ page: { host: top, at: changes.ask.newValue } });
    apply();
  });
  chrome.storage.local.get(DEFAULTS).then((saved) => {
    Object.assign(state, saved);
    apply();
    document.addEventListener('DOMContentLoaded', apply);
  });
})();
