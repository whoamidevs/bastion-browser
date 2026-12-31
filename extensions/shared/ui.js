'use strict';
// Общее для окошек расширений Bastion: элементы без innerHTML и настройки в chrome.storage.
const $ = (selector, root = document) => root.querySelector(selector);

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (key in node) node[key] = value; else node.setAttribute(key, value);
  }
  node.append(...children);
  return node;
}

/// Настройки: значения по умолчанию, поверх них сохранённые.
/// Элементы с data-key сами показывают и меняют свою настройку.
async function settings(defaults, changed = () => {}) {
  const state = await chrome.storage.local.get(defaults);
  const show = () => {
    for (const node of document.querySelectorAll('[data-key]')) {
      const value = state[node.dataset.key];
      if (node.type === 'checkbox') node.checked = value;
      else if (node.classList.contains('seg')) {
        for (const button of node.children) button.setAttribute('aria-pressed', String(button.dataset.v === String(value)));
      } else if (document.activeElement !== node) node.value = value;
    }
    changed(state);
  };
  const set = (key, value) => {
    state[key] = value;
    show();
    return chrome.storage.local.set({ [key]: value });
  };
  for (const node of document.querySelectorAll('[data-key]')) {
    const { key } = node.dataset;
    const number = typeof defaults[key] === 'number';
    if (node.classList.contains('seg')) {
      node.addEventListener('click', (event) => {
        const button = event.target.closest('button');
        if (button) set(key, number ? Number(button.dataset.v) : button.dataset.v);
      });
    } else {
      node.addEventListener(node.type === 'text' ? 'change' : 'input', () => {
        set(key, node.type === 'checkbox' ? node.checked : number ? Number(node.value) : node.value);
      });
    }
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) if (key in defaults) state[key] = newValue ?? defaults[key];
    show();
  });
  show();
  return { state, set };
}
