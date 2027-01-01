'use strict';
// Настройки читает страница YouTube: она сама слушает chrome.storage.sync.
const DEFAULTS = { coloredBar: false, coloredThumbs: false, showTooltipPercentage: false, hideClutterButtons: false, colorTheme: 'classic', numberDisplayFormat: 'compactShort' };
const COLORS = { classic: ['lime', 'red'], accessible: ['dodgerblue', 'gold'], neon: ['aqua', 'magenta'] };
const nodes = document.querySelectorAll('[data-sync]');
let state;

function draw() {
  for (const node of nodes) {
    const value = state[node.dataset.sync];
    if (node.type === 'checkbox') node.checked = value;
    else for (const button of node.children) button.setAttribute('aria-pressed', String(button.dataset.v === value));
  }
  const [like, dislike] = COLORS[state.colorTheme] || COLORS.classic;
  const { style } = $('.demo');
  const paint = (name, color, on) => (on ? style.setProperty(name, color) : style.removeProperty(name));
  paint('--like', like, state.coloredBar);
  paint('--dislike', dislike, state.coloredBar);
  paint('--up', like, state.coloredThumbs);
  paint('--down', dislike, state.coloredThumbs);
}
function set(key, value) {
  state[key] = value;
  draw();
  chrome.storage.sync.set({ [key]: value });
}
for (const node of nodes) {
  const key = node.dataset.sync;
  if (node.type === 'checkbox') node.addEventListener('change', () => set(key, node.checked));
  else node.addEventListener('click', ({ target }) => target.dataset.v && set(key, target.dataset.v));
}
chrome.storage.sync.get(Object.keys(DEFAULTS)).then((saved) => {
  state = { ...DEFAULTS };
  for (const [key, value] of Object.entries(saved)) if (value) state[key] = value;
  draw();
});
