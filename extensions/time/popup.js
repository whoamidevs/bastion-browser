'use strict';
const DAY = 86400000;
const key = (date) => `day:${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
const sum = (sites) => Object.values(sites).reduce((a, b) => a + b, 0);
function words(seconds) {
  const minutes = Math.round(seconds / 60);
  if (!minutes) return seconds ? 'меньше минуты' : '0 мин';
  const hours = Math.floor(minutes / 60);
  return [hours && `${hours} ч`, minutes % 60 && `${minutes % 60} мин`].filter(Boolean).join(' ');
}
// Полдень: при переводе часов сутки назад не попадут в тот же день.
const noon = new Date(new Date().setHours(12, 0, 0, 0)).getTime();
const days = Array.from({ length: 7 }, (_, i) => new Date(noon - (6 - i) * DAY));
let picked = 6;
let data = {};

async function read() {
  data = await chrome.storage.local.get(Object.fromEntries(days.map((date) => [key(date), {}])));
  draw();
}
function draw() {
  const totals = days.map((date) => sum(data[key(date)]));
  const most = Math.max(...totals, 1);
  const sites = Object.entries(data[key(days[picked])]).sort((a, b) => b[1] - a[1]);
  $('#day').textContent = picked === 6 ? 'Сегодня' : days[picked].toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#total').textContent = words(totals[picked]);
  const full = totals.slice(0, 6).filter(Boolean);
  $('#versus').textContent = full.length ? `Обычно ${words(full.reduce((a, b) => a + b, 0) / full.length)} в день` : 'Считаю с сегодняшнего дня';
  $('#week').replaceChildren(...days.map((date, i) => {
    const bar = el('i');
    bar.style.height = `${Math.round((totals[i] / most) * 74)}px`;
    const name = date.toLocaleDateString('ru-RU', { weekday: 'short' });
    const button = el('button', { title: words(totals[i]), onclick: () => { picked = i; draw(); } }, bar, name);
    button.setAttribute('aria-pressed', String(i === picked));
    button.setAttribute('aria-label', `${name}: ${words(totals[i])}`);
    return button;
  }));
  $('#empty').hidden = !!sites.length;
  $('#sites').hidden = !sites.length;
  $('#sites').replaceChildren(...sites.slice(0, 30).map(([name, seconds]) => {
    const bar = el('i');
    bar.style.width = `${(seconds / sites[0][1]) * 100}%`;
    return el('div', { className: 'site' }, el('div', {}, el('span', { title: name }, name), el('small', {}, words(seconds))), bar);
  }));
}
let sure = 0;
$('#wipe').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  clearTimeout(sure);
  if (button.textContent === 'Стереть') {
    button.textContent = 'Точно стереть?';
    sure = setTimeout(() => { button.textContent = 'Стереть'; }, 3000);
    return;
  }
  await chrome.storage.local.remove(Object.keys(await chrome.storage.local.get(null)).filter((name) => name.startsWith('day:')));
  button.textContent = 'Стереть';
  read();
});
chrome.storage.onChanged.addListener((changes) => { if (Object.keys(changes).some((name) => name.startsWith('day:'))) read(); });
settings({ paused: false });
read();
