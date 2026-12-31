'use strict';
const IDEAS = ['youtube.com', 'vk.com', 'web.telegram.org', 'tiktok.com', 'instagram.com', 'twitch.tv', 'pikabu.ru', 'dzen.ru', 'reddit.com', 'x.com'];
const ROUND = 60000;
let app;

const today = () => new Date().toDateString();
/// Сколько минут фокуса набралось сегодня: и законченных, и той, что идёт.
function spent({ sessions, until }) {
  const now = Date.now();
  return Math.floor(sessions.filter((s) => new Date(s.from).toDateString() === today())
    .reduce((sum, s) => sum + Math.max(0, Math.min(s.to, now) - s.from), 0) / ROUND);
}
function clean(raw) {
  const text = raw.trim().toLowerCase();
  if (!text) return '';
  try {
    const { hostname } = new URL(/^https?:\/\//.test(text) ? text : `https://${text}`);
    return hostname.includes('.') || hostname === 'localhost' ? hostname.replace(/^www\./, '') : '';
  } catch { return ''; }
}

function draw(state) {
  const now = Date.now();
  const on = state.until > now;
  const total = on ? state.until - (state.sessions.at(-1)?.from ?? now) : state.minutes * ROUND;
  const left = on ? Math.ceil((state.until - now) / 1000) : state.minutes * 60;
  $('#left').textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
  $('#hint').textContent = on ? 'осталось' : 'минут';
  $('#hint').hidden = !on;
  $('#ring').style.strokeDashoffset = on ? 1 - (state.until - now) / total : 0;
  $('#setup').hidden = on;
  $('#go').textContent = on ? 'Закончить раньше' : 'Начать';
  $('#go').classList.toggle('main', !on);
  $('#go').disabled = !on && !state.sites.length;
  const minutes = spent(state);
  $('#today').textContent = minutes ? `Сегодня ${minutes} мин` : 'Сегодня ещё не начинали';
  const key = state.sites.join();
  if ($('#sites').dataset.key !== key) {
    $('#sites').dataset.key = key;
    $('#sites').replaceChildren(...state.sites.map((site) => el('div', { className: 'row' }, el('span', {}, site),
      el('button', { textContent: 'Убрать', onclick: () => app.set('sites', app.state.sites.filter((s) => s !== site)) }))));
    $('#chips').replaceChildren(...IDEAS.filter((site) => !state.sites.includes(site)).slice(0, 6)
      .map((site) => el('button', { textContent: `+ ${site}`, onclick: () => app.set('sites', [...app.state.sites, site]) })));
  }
}

$('#go').addEventListener('click', () => {
  const now = Date.now();
  const { state } = app;
  // Помним только сегодняшние подходы.
  const sessions = state.sessions.filter((s) => new Date(s.from).toDateString() === today());
  if (state.until > now) {
    if (sessions.length) sessions.at(-1).to = now;
    chrome.storage.local.set({ until: 0, pass: {}, sessions });
  } else {
    const until = now + state.minutes * ROUND;
    chrome.storage.local.set({ until, pass: {}, sessions: [...sessions, { from: now, to: until }] });
  }
});
$('#add').addEventListener('submit', (event) => {
  event.preventDefault();
  const site = clean($('#site').value);
  if (!site) { $('#site').select(); return; }
  if (!app.state.sites.includes(site)) app.set('sites', [...app.state.sites, site]);
  $('#site').value = '';
});
settings({ minutes: 25, until: 0, strict: false, sites: ['youtube.com', 'vk.com', 'tiktok.com'], sessions: [] }, draw)
  .then((made) => {
    app = made;
    // Список по умолчанию нужен и страницам.
    chrome.storage.local.set({ sites: app.state.sites });
    setInterval(() => draw(app.state), 1000);
  });
