'use strict';
// Ночь: светлая страница перекрашивается фильтром, а картинки и видео возвращаются к своим цветам.
(() => {
  const DEFAULTS = { on: true, when: 'always', power: 'soft', off: [] };
  const MEMORY = 400;
  const state = { ...DEFAULTS };
  const host = location.hostname.replace(/^www\./, '');
  const system = matchMedia('(prefers-color-scheme: dark)');
  /// Какой сайт сам по себе: true — светлый. Помним, чтобы в следующий раз не мигнул.
  let known = {};
  let light = null;
  let style = null;
  let ready = false;

  const MEDIA = 'img,video,canvas,iframe,embed,object,svg image,[style*="background-image"],[style*="url("]';
  const CSS = (power) => {
    const [page, back] = { soft: ['invert(.9) hue-rotate(180deg)', 'invert(1) hue-rotate(180deg) contrast(1.1)'], deep: ['invert(1) hue-rotate(180deg)', 'invert(1) hue-rotate(180deg)'] }[power];
    return `
      html{background:#fff!important;filter:${page}!important;color-scheme:light!important}
      :is(${MEDIA}),html>:not(head,body){filter:${back}!important}
      :is(${MEDIA}) :is(${MEDIA}){filter:none!important}
      :fullscreen,:fullscreen :is(${MEDIA}){filter:none!important}
      dialog:modal{filter:${page}!important}`;
  };

  function wanted() {
    if (!state.on || state.off.includes(host)) return false;
    if (state.when === 'theme') return system.matches;
    if (state.when === 'night') { const hour = new Date().getHours(); return hour >= 20 || hour < 7; }
    return true;
  }
  function apply() {
    const show = wanted() && light === true;
    if (!show) { style?.remove(); style = null; return; }
    if (!style) style = document.createElement('style');
    const css = CSS(state.power === 'deep' ? 'deep' : 'soft');
    if (style.textContent !== css) style.textContent = css;
    if (!style.isConnected) (document.head || document.documentElement).append(style);
  }

  // ---------- светлая страница или уже тёмная ----------
  // Фильтр не меняет вычисленные цвета, поэтому смотреть можно и когда он включён.
  function color(node) {
    const found = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(getComputedStyle(node).backgroundColor);
    if (!found || (found[4] !== undefined && Number(found[4]) < 0.5)) return null;
    return (0.299 * found[1] + 0.587 * found[2] + 0.114 * found[3]) / 255;
  }
  function look() {
    if (!document.body) return;
    let sum = 0;
    let count = 0;
    // Свой белый фон мешает понять, какой он у сайта.
    const ours = style?.sheet;
    if (ours) ours.disabled = true;
    const dark = getComputedStyle(document.documentElement).colorScheme.includes('dark') && system.matches;
    const base = color(document.body) ?? color(document.documentElement) ?? (dark ? 0 : 1);
    for (const x of [0.1, 0.5, 0.9]) {
      for (const y of [0.15, 0.5, 0.85]) {
        const under = document.elementsFromPoint(innerWidth * x, innerHeight * y);
        let value = null;
        for (const node of under) {
          if (node.matches('img,video,canvas,iframe')) { value = undefined; break; }
          value = color(node);
          if (value !== null) break;
        }
        if (value === undefined) continue;
        sum += value ?? base;
        count++;
      }
    }
    if (ours) ours.disabled = false;
    const now = (count ? sum / count : base) > 0.5;
    if (now === light && known[host] === now) return;
    light = now;
    remember();
    apply();
  }
  function remember() {
    if (known[host] === light) return;
    chrome.storage.local.get({ known: {} }).then((saved) => {
      known = saved.known;
      delete known[host];
      known[host] = light;
      const names = Object.keys(known);
      for (const name of names.slice(0, Math.max(0, names.length - MEMORY))) delete known[name];
      return chrome.storage.local.set({ known });
    }).catch(() => {});
  }
  function start() {
    ready = true;
    look();
    // Стили и темы сайтов приезжают позже разметки.
    addEventListener('load', () => { look(); setTimeout(look, 1200); setTimeout(look, 4000); });
    if (document.readyState === 'complete') setTimeout(look, 1200);
    // Сайт переключил тему сам.
    let timer = 0;
    const later = () => { clearTimeout(timer); timer = setTimeout(look, 300); };
    for (const node of [document.documentElement, document.body]) {
      new MutationObserver(later).observe(node, { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-color-mode', 'theme', 'dark'] });
    }
  }

  function toggleHere() {
    const off = state.off.includes(host) ? state.off.filter((s) => s !== host) : [...state.off, host];
    chrome.storage.local.set({ off });
  }
  addEventListener('keydown', (event) => {
    if (event.code !== 'KeyN' || !event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    toggleHere();
  }, true);
  system.addEventListener('change', () => { apply(); setTimeout(look, 300); });
  // Вечер мог наступить, пока вкладка была в фоне.
  document.addEventListener('visibilitychange', () => { if (!document.hidden) apply(); });
  setInterval(() => { if (state.when === 'night' && !document.hidden) apply(); }, 60000);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) if (key in DEFAULTS) state[key] = newValue ?? DEFAULTS[key];
    if (changes.ask && !document.hidden) chrome.storage.local.set({ page: { host, light, at: changes.ask.newValue } });
    if (ready) apply();
  });
  chrome.storage.local.get({ ...DEFAULTS, known: {} }).then(({ known: saved, ...rest }) => {
    Object.assign(state, rest);
    known = saved;
    light = known[host] ?? null;
    apply();
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  });
})();
