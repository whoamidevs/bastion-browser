'use strict';
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const REPO = 'whoamidevs/bastion-browser';
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------- темы: те же значения, что в PRESETS браузера (ui/app.js) ----------
{
  const THEMES = {
    graphite: ['Графит', 'dark', 265, 0.012, '#8b9cff'],
    paper: ['Бумага', 'light', 85, 0.006, '#2f6bff'],
    moss: ['Мох', 'dark', 155, 0.03, '#7fd1a0'],
    sand: ['Песок', 'light', 70, 0.035, '#c8553d'],
    void: ['Пустота', 'dark', 0, 0, '#ffffff', true],
    dusk: ['Сумерки', 'dark', 305, 0.04, '#d7a6ff'],
    ocean: ['Океан', 'dark', 230, 0.04, '#4cc2ff'],
    aurora: ['Сияние', 'dark', 190, 0.035, '#5eead4'],
    ember: ['Угли', 'dark', 35, 0.025, '#ff8a4c'],
    cherry: ['Вишня', 'dark', 10, 0.045, '#ff7088'],
    coffee: ['Кофе', 'dark', 65, 0.022, '#dcae7c'],
    midnight: ['Полночь', 'dark', 275, 0.055, '#f0b429'],
    neon: ['Неон', 'dark', 145, 0, '#39ff88', true],
    snow: ['Снег', 'light', 0, 0, '#1b1b1f'],
    mint: ['Мята', 'light', 165, 0.028, '#0b7a55'],
    sky: ['Небо', 'light', 235, 0.028, '#0a68c0'],
    lavender: ['Лаванда', 'light', 300, 0.03, '#7646d8'],
    sakura: ['Сакура', 'light', 0, 0.03, '#c92a62'],
  };
  const KEY = 'bastion-site-theme';
  const root = document.documentElement;

  // Чёрный или белый текст на акценте: что контрастнее.
  const inkOn = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    const l = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return (l + 0.05) / 0.05 > 1.05 / (l + 0.05) ? '#000' : '#fff';
  };

  const apply = (id) => {
    const [name, mode, hue, tint, accent, oled] = THEMES[id];
    root.dataset.mode = mode;
    root.toggleAttribute('data-oled', !!oled);
    root.style.setProperty('--h', hue);
    root.style.setProperty('--c', tint);
    root.style.setProperty('--acc', accent);
    root.style.setProperty('--acc-fg', inkOn(accent));
    $('#tname').textContent = name;
    $$('#towers button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.id === id));
  };

  $('#towers').innerHTML = Object.entries(THEMES).map(([id, [name, mode, hue, tint, accent, oled]]) => {
    const dark = mode === 'dark';
    const fill = oled ? '#000' : `oklch(${dark ? 0.2 : 0.955} ${tint} ${hue})`;
    return `<button type="button" data-id="${id}"><svg viewBox="62 65 132 132" aria-hidden="true"><path d="M76 183V79h32v28h40V79h32v104Z" fill="${fill}" stroke="${accent}" stroke-width="12" stroke-linejoin="round"/><circle cx="128" cy="151" r="17" fill="${accent}"/></svg>${name}</button>`;
  }).join('');
  $('#towers').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    apply(b.dataset.id);
    try { localStorage.setItem(KEY, b.dataset.id); } catch {}
  });

  let saved = null;
  try { saved = localStorage.getItem(KEY); } catch {}
  apply(Object.hasOwn(THEMES, saved ?? '') ? saved : 'graphite');
}

// ---------- часы в окне ----------
{
  const tick = () => {
    const now = new Date();
    $('#clock').textContent = now.toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
    const day = now.toLocaleDateString('ru', { weekday: 'long', day: 'numeric', month: 'long' });
    $('#date').textContent = day[0].toUpperCase() + day.slice(1);
  };
  tick();
  setInterval(tick, 10000);
}

// ---------- стена между страницей с рекламой и без ----------
{
  const box = $('#cmp');
  const range = $('#cmp-range');
  let touched = false;
  const set = (v) => {
    range.value = v;
    box.style.setProperty('--x', `${Math.min(97, Math.max(3, v))}%`);
  };
  const move = (e) => {
    const r = box.getBoundingClientRect();
    set(((e.clientX - r.left) / r.width) * 100);
  };
  box.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    touched = true;
    if (e.pointerType === 'mouse') e.preventDefault();
    box.setPointerCapture(e.pointerId);
    move(e);
  });
  box.addEventListener('pointermove', (e) => { if (box.hasPointerCapture(e.pointerId)) move(e); });
  range.addEventListener('input', () => { touched = true; set(+range.value); });

  // Один раз при открытии: стена выезжает слева и оттесняет рекламу.
  const END = 52;
  if (calm) set(END);
  else {
    let start;
    const step = (t) => {
      if (touched) return;
      start ??= t;
      const k = Math.min(1, Math.max(0, (t - start - 350) / 1300));
      set(3 + (END - 3) * (1 - (1 - k) ** 4));
      if (k < 1) requestAnimationFrame(step);
    };
    const imgs = [...box.querySelectorAll('img')];
    Promise.allSettled(imgs.map((i) => i.decode())).then(() => requestAnimationFrame(step));
  }
}

// ---------- пример быстрого поиска ----------
{
  const DATA = {
    'Вкладки': [['GitHub: whoamidevs/bastion-browser', 'github.com'], ['Музыка для работы', 'music.example'], ['Три дня у Синего озера', 'tropa.example']],
    'Закладки': [['GitHub Docs', 'docs.github.com'], ['Музыкальная школа, расписание', 'school.example'], ['Рецепт сырников', 'eda.example']],
    'История': [['Rust на GitHub', 'github.com/rust-lang/rust'], ['Тёмная тема: советы по цветам', 'design.example'], ['Прогноз погоды', 'pogoda.example']],
    'Настройки': [['Тема', 'Графит'], ['Мини-приложения', 'Telegram, Яндекс Музыка, YouTube Music'], ['Засыпание вкладок', 'через 5 минут'], ['Блокировать рекламу', 'включено']],
  };
  const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.`";
  const RU = 'йцукенгшщзхъфывапролджэячсмитьбюё';
  const swap = (s, a, b) => [...s].map((c) => b[a.indexOf(c)] ?? c).join('');
  const norm = (s) => s.toLowerCase().replaceAll('ё', 'е');
  const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const mark = (s, ws) => {
    for (const w of ws) {
      const i = norm(s).indexOf(w);
      if (i >= 0) return `${esc(s.slice(0, i))}<mark>${esc(s.slice(i, i + w.length))}</mark>${esc(s.slice(i + w.length))}`;
    }
    return esc(s);
  };
  const draw = () => {
    const raw = $('#q').value.trim().toLowerCase();
    const words = raw ? [...new Set([raw, swap(raw, RU, EN), swap(raw, EN, RU)].map(norm))] : [''];
    const html = Object.entries(DATA).map(([group, items]) => {
      const hit = items.filter((it) => words.some((w) => norm(it.join(' ')).includes(w))).slice(0, raw ? 3 : 2);
      return hit.length ? `<h4>${group}</h4>${hit.map(([t, u]) => `<div><b>${mark(t, raw ? words : [])}</b><span>${mark(u, raw ? words : [])}</span></div>`).join('')}` : '';
    }).join('');
    $('#qlist').innerHTML = html || `<h4>Интернет</h4><div><b>${esc(raw)}</b><span>Искать: DuckDuckGo</span></div>`;
  };
  $('#q').addEventListener('input', draw);
  $('#try').addEventListener('click', (e) => {
    if (e.target.tagName !== 'BUTTON') return;
    $('#q').value = e.target.textContent;
    draw();
  });
  draw();
}

// ---------- кнопки «Скопировать» ----------
$$('.code button').forEach((b) => b.addEventListener('click', async () => {
  const code = b.parentElement.querySelector('code');
  try {
    await navigator.clipboard.writeText(code.textContent);
    b.textContent = 'Скопировано';
  } catch {
    getSelection().selectAllChildren(code);
    b.textContent = 'Выделено, нажмите Ctrl+C';
  }
  setTimeout(() => { b.textContent = 'Скопировать'; }, 2000);
}));

// ---------- последний выпуск ----------
// Пока выпуска нет, кнопки ведут на страницу выпусков. Как только на GitHub
// появится выпуск с установщиком, они начнут скачивать сам файл.
(async () => {
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/latest`);
    if (!r.ok) return;
    const rel = await r.json();
    const file = rel.assets.find((a) => /^Bastion-Setup.*\.exe$/i.test(a.name));
    if (!file?.browser_download_url.startsWith(`https://github.com/${REPO}/`)) return;
    const mb = (file.size / 1048576).toFixed(1).replace('.', ',');
    $$('[data-download]').forEach((a) => { a.href = file.browser_download_url; });
    $$('[data-release]').forEach((p) => { p.textContent = `Версия ${rel.tag_name.replace(/^v/, '')}, ${mb} МБ, для Windows 10 и 11`; });
  } catch {}
})();
