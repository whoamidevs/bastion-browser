'use strict';
// Время: каждые несколько секунд прибавляет их сайту, на который смотрят.
(() => {
  const STEP = 5000;
  const IDLE = 60000;
  const KEEP = 60;
  const host = location.hostname.replace(/^www\./, '');
  let active = Date.now();
  let last = Date.now();
  let owed = 0;
  let paused = false;
  const day = (date = new Date()) => `day:${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const playing = () => [...document.querySelectorAll('video,audio')].some((m) => !m.paused && !m.muted && m.readyState > 2);

  for (const type of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'scroll', 'touchstart']) {
    addEventListener(type, () => { active = Date.now(); }, { capture: true, passive: true });
  }
  async function tick() {
    const now = Date.now();
    // Компьютер спал или вкладка замирала: это время не считаем.
    const passed = Math.min(now - last, STEP * 2);
    last = now;
    if (paused || document.hidden) return;
    if (!(document.hasFocus() && now - active < IDLE) && !playing()) return;
    owed += passed;
    if (owed < 1000) return;
    const seconds = Math.round(owed / 1000);
    owed = 0;
    const key = day();
    const { [key]: sites } = await chrome.storage.local.get({ [key]: {} });
    sites[host] = (sites[host] || 0) + seconds;
    await chrome.storage.local.set({ [key]: sites });
  }
  let timer = setInterval(() => tick().catch(() => clearInterval(timer)), STEP);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) return;
    last = active = Date.now();
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.paused) paused = !!changes.paused.newValue;
  });
  chrome.storage.local.get({ paused: false, cleaned: '' }).then(async (saved) => {
    paused = saved.paused;
    const today = day();
    if (saved.cleaned === today) return;
    const edge = day(new Date(Date.now() - KEEP * 86400000));
    const old = Object.keys(await chrome.storage.local.get(null)).filter((key) => key.startsWith('day:') && key < edge);
    await chrome.storage.local.remove(old);
    await chrome.storage.local.set({ cleaned: today });
  }).catch(() => {});
})();
