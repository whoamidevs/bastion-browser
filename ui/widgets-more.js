'use strict';
// Ещё виджеты новой вкладки: ссылки, счётчики, привычки, секундомер, калькулятор и прочее.
// Устроены так же, как в widgets.js (там описано, что такое make, views и opts).
// k — помощники оттуда: esc, send, toast, clamp, two, plural, ringSvg, setData, rebuild, soon.
function moreWidgets(k) {
  const { esc, clamp, two, plural, ringSvg } = k;
  const dayKey = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
  const shift = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  const int = (v, d, lo, hi) => { const n = Math.round(+v); return clamp(Number.isFinite(n) && v !== '' && v != null ? n : d, lo, hi); };
  const text = (v, d) => String(v || '').trim() || d;

  // ---------- мысль дня ----------
  // Народные пословицы: без авторов и чужих прав.
  const SAYINGS = ['Глаза боятся, а руки делают', 'Дорогу осилит идущий', 'Тише едешь — дальше будешь', 'Терпение и труд всё перетрут', 'Семь раз отмерь, один раз отрежь', 'Без труда не вытащишь и рыбку из пруда', 'Утро вечера мудренее', 'Капля камень точит', 'Делу время, потехе час', 'Век живи, век учись', 'Лиха беда начало', 'Не ошибается тот, кто ничего не делает', 'Под лежачий камень вода не течёт', 'Конец — делу венец', 'Мир не без добрых людей', 'Нет худа без добра', 'За двумя зайцами погонишься — ни одного не поймаешь', 'Куй железо, пока горячо', 'Что посеешь, то и пожнёшь', 'Не откладывай на завтра то, что можно сделать сегодня', 'Повторение — мать учения', 'Смелость города берёт', 'Старый друг лучше новых двух', 'Маленькое дело лучше большого безделья', 'Не место красит человека, а человек место', 'Кто рано встаёт, того удача ждёт', 'Ум хорошо, а два лучше', 'Всякому овощу своё время', 'Мастер на все руки не от скуки', 'Дело мастера боится', 'Курочка по зёрнышку клюёт, да сыта бывает', 'Не боги горшки обжигают', 'Слово не воробей: вылетит — не поймаешь', 'В гостях хорошо, а дома лучше', 'Будет и на нашей улице праздник', 'Волков бояться — в лес не ходить', 'Готовь сани летом, а телегу зимой', 'Всё, что ни делается, — к лучшему', 'Лучше поздно, чем никогда', 'Москва не сразу строилась', 'Доброе слово и кошке приятно', 'Аппетит приходит во время еды', 'Язык до Киева доведёт', 'Кто ищет, тот всегда найдёт', 'Сделал дело — гуляй смело'];

  // ---------- калькулятор ----------
  // Свой разбор выражения: + − × ÷, степень, скобки и проценты. NaN — не выражение.
  function calc(src) {
    const s = String(src).replace(/\s+/g, '').replace(/,/g, '.').replace(/[×х·]/g, '*').replace(/[÷:]/g, '/').replace(/[−–]/g, '-');
    let i = 0;
    let deep = 0;
    const unary = () => {
      if (s[i] === '-') { i++; return -unary(); }
      if (s[i] === '+') { i++; return unary(); }
      let v;
      if (s[i] === '(') {
        // Скобок больше полусотни не бывает: это не выражение, а способ уронить разбор.
        if (++deep > 50) return NaN;
        i++;
        v = sum();
        deep--;
        if (s[i] === ')') i++; else if (i < s.length) return NaN;
      } else {
        const m = /^(\d+\.?\d*|\.\d+)/.exec(s.slice(i));
        if (!m) return NaN;
        i += m[0].length;
        v = +m[0];
      }
      while (s[i] === '%') { i++; v /= 100; }
      if (s[i] === '^') { i++; v **= unary(); }
      return v;
    };
    const mul = () => { let v = unary(); while (s[i] === '*' || s[i] === '/') { const op = s[i++]; const r = unary(); v = op === '*' ? v * r : v / r; } return v; };
    const sum = () => {
      let v = mul();
      while (s[i] === '+' || s[i] === '-') {
        const op = s[i++];
        const from = i;
        let r = mul();
        // «200 + 10%» — это десять процентов от двухсот.
        if (/^[\d.]+%$/.test(s.slice(from, i))) r *= v;
        v = op === '+' ? v + r : v - r;
      }
      return v;
    };
    if (!s || s.length > 200) return NaN;
    const v = sum();
    return i === s.length ? v : NaN;
  }
  const show = (v) => (Number.isFinite(v) ? String(+v.toPrecision(12)).replace('.', ',') : '');

  // ---------- луна ----------
  const MONTH = 29.530588853;
  // Доля лунного месяца от новолуния 6 января 2000 года, 18:14 UTC. Ошибка — часы: для фазы хватает.
  const moonAge = (d) => { const a = ((+d - Date.UTC(2000, 0, 6, 18, 14)) / 864e5 / MONTH) % 1; return a < 0 ? a + 1 : a; };
  const PHASES = ['Новолуние', 'Растущий серп', 'Первая четверть', 'Растущая луна', 'Полнолуние', 'Убывающая луна', 'Последняя четверть', 'Убывающий серп'];
  // moon.jpg — три квадрата рядом: видимая сторона Луны, уклон поверхности по горизонтали
  // и по вертикали. По уклонам считается свет, поэтому у границы тени видны кратеры.
  let moonMap;
  const moonReady = () => (moonMap ||= new Promise((done, fail) => { const im = new Image(); im.onload = () => done(im); im.onerror = fail; im.src = 'moon.jpg'; }));
  const moons = new Map();
  function moonDraw(im, a, n) {
    const key = `${n}:${a}`;
    if (moons.has(key)) return moons.get(key);
    const cv = Object.assign(document.createElement('canvas'), { width: n, height: n });
    const g = cv.getContext('2d', { willReadFrequently: true });
    g.imageSmoothingQuality = 'high';
    const side = im.naturalHeight;
    const [tone, dx, dy] = [0, 1, 2].map((i) => { g.drawImage(im, i * side, 0, side, side, 0, 0, n, n); return g.getImageData(0, 0, n, n).data; });
    const out = g.createImageData(n, n);
    const lx = Math.sin(a * 2 * Math.PI);
    const lz = -Math.cos(a * 2 * Math.PI);
    const r = n * 0.4925;
    for (let i = 0; i < n * n; i++) {
      const x = ((i % n) + 0.5 - n / 2) / r;
      const y = (Math.floor(i / n) + 0.5 - n / 2) / r;
      const rr = x * x + y * y;
      const edge = clamp((1 - Math.sqrt(rr)) * r + 0.5, 0, 1);
      if (!edge) continue;
      const z = Math.sqrt(Math.max(0, 1 - rr));
      const nx = x - (dx[i * 4] - 128) / 85;
      const ny = y - (dy[i * 4] - 128) / 85;
      const sun = Math.max(0, (nx * lx + z * lz) / Math.hypot(nx, ny, z)) * clamp((x * lx + z * lz) * 9 + 0.6, 0, 1);
      // Тёмная сторона не чёрная: её чуть подсвечивает Земля.
      const v = 255 * (tone[i * 4] / 190) ** 1.25 * (0.045 + 1.12 * (1 - Math.exp(-3.4 * sun)));
      out.data.set([v + 3, v * 0.98 + 4, v * 0.94 + 9, edge * 255], i * 4);
    }
    g.putImageData(out, 0, 0);
    if (moons.size > 40) moons.clear();
    moons.set(key, cv);
    return cv;
  }
  // Рисунки Луны на выбор: заливка светлой стороны, цвет тёмной, пятна.
  const MOON = { '': ['url(#wg-mn)', '#2a2f45'], flat: ['#f1ead6', '#2b3044', 1], glow: ['#fff', '#fff2'], grey: ['url(#wg-mgrey)', '#33363f', 2], gold: ['url(#wg-mgold)', '#3a2a12'], blue: ['url(#wg-mblue)', '#16264a'], pink: ['url(#wg-mpink)', '#3a1a3c'] };
  const SPOTS = [[-14, -12, 9], [15, 6, 6], [-6, 20, 7], [18, -20, 4], [-27, 9, 4], [5, -30, 3.4]];
  function moonHtml(a, p, n) {
    if (p === 'photo') return `<canvas class="w-moon" width="${n}" height="${n}" data-a="${a.toFixed(3)}" aria-hidden="true"></canvas>`;
    const svg = (inner) => `<svg class="w-moon" viewBox="-50 -50 100 100" aria-hidden="true">${inner}</svg>`;
    if (p === 'emoji') return svg(`<text text-anchor="middle" y="29" font-size="80">${['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'][Math.round(a * 8) % 8]}</text>`);
    // Половина диска и половина эллипса — граница тени. at + 0.5 даёт тёмную часть.
    const part = (at) => {
      const c = Math.cos(at * 2 * Math.PI);
      const right = at % 1 < 0.5;
      const rx = Math.round(Math.abs(c) * 450) / 10;
      return `M0 -45A45 45 0 0 ${right ? 1 : 0} 0 45A${rx} 45 0 0 ${(c > 0) === right ? 0 : 1} 0 -45Z`;
    };
    if (p === 'line') return svg(`<circle r="45" fill="none" stroke="currentColor" stroke-width="3.5"/><path d="${part(a)}" fill="currentColor"/>`);
    const [light, dark, spots] = MOON[p] || MOON[''];
    const dots = !spots ? '' : spots === 1 ? `<g opacity=".09">${SPOTS.slice(0, 4).map(([x, y, r]) => `<circle cx="${x}" cy="${y}" r="${r}"/>`).join('')}</g>` : SPOTS.map(([x, y, r]) => `<circle cx="${x + 0.7}" cy="${y + 1}" r="${r}" fill="#fff" opacity=".55"/><circle cx="${x}" cy="${y}" r="${r}" fill="#a3a8b5"/>`).join('');
    return svg(p === 'glow' ? `<circle r="45" fill="${dark}"/><path d="${part(a)}" fill="${light}"/>` : `<circle r="45" fill="${light}"/>${dots}<path d="${part(a + 0.5)}" fill="${dark}"/>`);
  }
  const moonPaint = (box) => box.querySelector('canvas.w-moon') && moonReady().then((im) => box.querySelectorAll('canvas.w-moon').forEach((c) => c.getContext('2d').drawImage(moonDraw(im, +c.dataset.a, c.width), 0, 0))).catch(() => { moonMap = null; });

  const watches = new Map();
  const clockText = (s) => (s >= 3600 ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}` : `${two(Math.floor(s / 60))}:${two(s % 60)}`);
  const die = (n) => `<svg class="w-die" viewBox="0 0 60 60" aria-hidden="true"><rect class="lo" x="2" y="3.5" width="56" height="55" rx="14"/><rect class="up" x="2" y="2" width="56" height="54.5" rx="14"/><rect class="hi" x="2" y="2" width="56" height="54.5" rx="14" fill="url(#wg-die)"/>${[[30, 30, n % 2], [16, 16, n > 1], [44, 44, n > 1], [44, 16, n > 3], [16, 44, n > 3], [16, 30, n === 6], [44, 30, n === 6]].filter((x) => x[2]).map(([x, y]) => `<g transform="translate(${x} ${y - 0.8})"><circle r="5.4"/><circle r="5.4" fill="url(#wg-pip)"/></g>`).join('')}</svg>`;

  return {
    links: {
      name: 'Ссылки', icon: 'clip', hue: '#0a84ff', note: 'Свой список ссылок', card: true, group: 'Под рукой',
      views: [['', 'Списком', 'l'], ['icons', 'Значками', 'm'], ['chips', 'Кнопками', 'm'], ['two', 'В два столбца', 'l']],
      opts: [{ k: 'title', type: 'text', label: 'Заголовок', ph: 'Ссылки', max: 40 }],
      make(body, item, preview) {
        body.classList.add('w-card', 'w-links');
        const list = () => {
          const own = Array.isArray(item.o.list) ? item.o.list.filter((x) => x && typeof x.u === 'string') : [];
          return own.length || !preview ? own : ['Почта', 'Карты', 'Музыка', 'Видео'].map((n) => ({ u: 'example.com', n }));
        };
        body.innerHTML = '<div class="w-h"><b></b></div><div class="w-list"></div><input type="text" maxlength="600" placeholder="Адрес и название" aria-label="Новая ссылка: адрес и через пробел название" spellcheck="false" autocomplete="off">';
        const box = body.querySelector('.w-list');
        const draw = () => {
          body.querySelector('.w-h b').textContent = text(item.o.title, 'Ссылки');
          box.innerHTML = list().map((x, i) => `<div class="w-ln"><button data-i="${i}" title="${esc(x.u)}"><i>${esc([...x.n][0] || '•')}</i><span>${esc(x.n)}</span></button><button class="w-rm" data-rm="${i}" title="Убрать" aria-label="Убрать «${esc(x.n)}»">${icon('x')}</button></div>`).join('');
        };
        const go = (e, tab) => {
          const x = list()[e.target.closest('[data-i]')?.dataset.i];
          if (x) k.send({ cmd: tab ? 'new_tab' : 'navigate', input: x.u });
        };
        box.addEventListener('click', (e) => {
          const rm = e.target.closest('[data-rm]');
          if (rm) { if (k.setData(item, { list: list().filter((_, i) => i !== +rm.dataset.rm) })) draw(); } else go(e, e.ctrlKey || e.metaKey);
        });
        box.addEventListener('auxclick', (e) => { if (e.button === 1) { e.preventDefault(); go(e, true); } });
        body.querySelector('input').addEventListener('keydown', (e) => {
          const [u, ...rest] = e.target.value.trim().split(/\s+/);
          if (e.key !== 'Enter' || e.isComposing || !u) return;
          e.preventDefault();
          // Только сайты: без точки это поисковый запрос, а не адрес.
          const full = /^https?:\/\//i.test(u) ? u : `https://${u}`;
          let host = '';
          try { host = new URL(full).hostname.replace(/^www\./, ''); } catch { /* не адрес */ }
          if (!/\.|^localhost$/.test(host)) { k.toast('Сначала адрес сайта, потом название: github.com Мой код'); return; }
          if (list().length >= 30) { k.toast('В списке уже 30 ссылок: уберите лишние'); return; }
          if (k.setData(item, { list: [...list(), { u: full, n: rest.join(' ').slice(0, 60) || host }] })) { e.target.value = ''; draw(); box.scrollTop = box.scrollHeight; }
        });
        draw();
        return {};
      },
    },
    habit: {
      name: 'Привычка', icon: 'flame', hue: '#ff6a2b', note: 'Отмечайте дни и держите серию', card: true, group: 'Дела',
      views: [['', 'Неделя', 'm'], ['month', 'Пять недель', 's'], ['streak', 'Серия', 's'], ['line', 'Строкой', 'p']],
      opts: [{ k: 'title', type: 'text', label: 'Что отмечаем', ph: 'Зарядка', max: 40 }],
      make(body, item, preview) {
        body.classList.add('w-card', 'w-habit');
        const days = () => new Set(Array.isArray(item.o.days) ? item.o.days.filter((x) => typeof x === 'string') : preview ? [1, 2, 3, 5, 6, 9, 10, 12, 13].map((n) => dayKey(shift(new Date(), -n))) : []);
        const draw = (now) => {
          const set = days();
          const { v } = item.o;
          let run = 0;
          // Сегодня ещё можно успеть: пустой сегодняшний день серию не рвёт.
          for (let i = set.has(dayKey(now)) ? 0 : 1; set.has(dayKey(shift(now, -i))); i++) run++;
          const cell = (d) => { const key = dayKey(d); const on = set.has(key); return `<button data-d="${key}" class="${on ? 'on' : ''}${key === dayKey(now) ? ' now' : ''}" aria-pressed="${on}"${d > now ? ' disabled' : ''} title="${d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}">${v === 'month' ? '' : on ? icon('check') : d.getDate()}</button>`; };
          const mon = shift(now, -((now.getDay() + 6) % 7));
          const from = v === 'month' ? shift(mon, -28) : mon;
          const grid = `<div class="w-days7">${v === 'month' ? '' : ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'].map((x) => `<small>${x}</small>`).join('')}${Array.from({ length: v === 'month' ? 35 : 7 }, (_, i) => cell(shift(from, i))).join('')}</div>`;
          const title = esc(text(item.o.title, 'Зарядка'));
          const done = set.has(dayKey(now));
          const mark = `<button class="w-mark${done ? ' on' : ''}" data-d="${dayKey(now)}" aria-pressed="${done}">${done ? 'Сегодня готово' : 'Отметить сегодня'}</button>`;
          if (v === 'streak') body.innerHTML = `<small>${title}</small><b class="w-big">${run}</b><span>${plural(run, 'день', 'дня', 'дней')} подряд</span>${mark}`;
          else if (v === 'line') body.innerHTML = `<b>${title}</b><span>${run} ${plural(run, 'день', 'дня', 'дней')}</span>${cell(now)}`;
          else body.innerHTML = `<div class="w-h"><b>${title}</b><small>${run} ${plural(run, 'день', 'дня', 'дней')}</small></div>${grid}`;
        };
        body.addEventListener('click', (e) => {
          const d = e.target.closest('[data-d]')?.dataset.d;
          if (!d) return;
          const set = days();
          if (!set.delete(d)) set.add(d);
          // Больше года подряд не показываем и не храним.
          if (k.setData(item, { days: [...set].sort().slice(-370) })) draw(new Date());
        });
        return { tick: draw };
      },
    },
    count: {
      name: 'Счётчик', icon: 'drop', hue: '#32ade6', note: 'Стаканы воды, подходы, страницы', card: true, group: 'Дела',
      views: [['', 'Кольцо', 's'], ['num', 'Число', 's'], ['cups', 'Кружочки', 'm'], ['bar', 'С полоской', 'm'], ['line', 'Строкой', 'p']],
      opts: [
        { k: 'title', type: 'text', label: 'Что считаем', ph: 'Вода', max: 40 },
        { k: 'goal', type: 'num', label: 'Цель', min: 1, max: 1000, d: 8 },
        { k: 'keep', type: 'check', label: 'Каждый день с нуля', not: true },
      ],
      make(body, item, preview) {
        body.classList.add('w-card', 'w-count');
        const goal = int(item.o.goal, 8, 1, 1000);
        const value = () => (preview && item.o.n == null ? Math.ceil(goal * 0.6) : !item.o.keep && item.o.day !== dayKey(new Date()) ? 0 : int(item.o.n, 0, 0, 99999));
        let drawn = '';
        const draw = () => {
          const n = value();
          const { v } = item.o;
          if (drawn === String(n)) return;
          drawn = String(n);
          const minus = `<button data-n="-1" title="Меньше" aria-label="Меньше">${icon('minus')}</button>`;
          const plus = `<button class="w-go" data-n="1" title="Больше" aria-label="Больше">${icon('plus')}</button>`;
          const cups = v === 'cups' ? `<div class="w-cups">${Array.from({ length: Math.min(goal, 24) }, (_, i) => `<button data-to="${i + 1}" class="${i < n ? 'on' : ''}" aria-label="${i + 1}"></button>`).join('')}</div>` : '';
          body.innerHTML = `${v ? '' : ringSvg(n / goal)}<small>${esc(text(item.o.title, 'Вода'))}</small><b>${n}<i>/${goal}</i></b>${cups}${v === 'bar' ? `<div class="w-prog"><i style="width:${Math.min(100, (n / goal) * 100)}%"></i></div>` : ''}<div class="w-acts">${minus}${plus}</div>`;
        };
        body.addEventListener('click', (e) => {
          const b = e.target.closest('[data-n],[data-to]');
          if (!b) return;
          const was = value();
          const to = b.dataset.to ? (+b.dataset.to === was ? was - 1 : +b.dataset.to) : was + +b.dataset.n;
          if (to < 0 || !k.setData(item, { n: Math.min(to, 99999), day: dayKey(new Date()) })) return;
          draw();
          body.querySelector(b.dataset.to ? `[data-to="${b.dataset.to}"]` : `[data-n="${b.dataset.n}"]`)?.focus({ preventScroll: true });
        });
        return { tick: draw };
      },
    },
    year: {
      name: 'Сколько прошло', icon: 'hourglass', hue: '#5e5ce6', note: 'Доля дня, недели, месяца или года', card: true, group: 'Время',
      views: [['', 'Кольцо', 's'], ['bar', 'С полоской', 'm'], ['dots', 'Точками', 'm'], ['all', 'Всё сразу', 'm'], ['line', 'Строкой', 'p']],
      opts: [{ k: 'of', type: 'seg', label: 'Чего', of: [['', 'Год'], ['m', 'Месяц'], ['w', 'Неделя'], ['d', 'День']] }],
      make(body, item) {
        body.classList.add('w-card', 'w-year');
        const SPAN = {
          '': ['Год', (d) => [new Date(d.getFullYear(), 0, 1), new Date(d.getFullYear() + 1, 0, 1)]],
          m: ['Месяц', (d) => [new Date(d.getFullYear(), d.getMonth(), 1), new Date(d.getFullYear(), d.getMonth() + 1, 1)]],
          w: ['Неделя', (d) => { const a = shift(d, -((d.getDay() + 6) % 7)); return [a, shift(a, 7)]; }],
          d: ['День', (d) => [shift(d, 0), shift(d, 1)]],
        };
        const part = (id, now) => { const [a, b] = SPAN[id][1](now); return (now - a) / (b - a); };
        const bar = (p) => `<div class="w-prog"><i style="width:${p * 100}%"></i></div>`;
        return {
          tick(now) {
            const id = Object.hasOwn(SPAN, item.o.of || '') ? item.o.of || '' : '';
            const p = part(id, now);
            const pc = Math.floor(p * 100);
            const name = id === '' ? `${now.getFullYear()} год` : SPAN[id][0];
            const { v } = item.o;
            if (v === 'all') body.innerHTML = ['d', 'w', 'm', ''].map((x) => { const q = part(x, now); return `<div class="w-lvl"><span>${SPAN[x][0]}</span>${bar(q)}<b>${Math.floor(q * 100)}%</b></div>`; }).join('');
            else if (v === 'dots') body.innerHTML = `<div class="w-h"><b>${name}</b><small>${pc}%</small></div><div class="w-dots">${Array.from({ length: 100 }, (_, i) => `<i class="${i < pc ? 'on' : i === pc ? 'now' : ''}"></i>`).join('')}</div>`;
            else if (!v) body.innerHTML = `${ringSvg(p)}<b>${pc}%</b><small>${name}</small>`;
            else body.innerHTML = `<div class="w-h"><b>${name}</b><small>прошло ${pc}%</small></div>${bar(p)}`;
          },
        };
      },
    },
    stop: {
      name: 'Секундомер', icon: 'stopwatch', hue: '#ff9f0a', note: 'Сколько времени прошло', card: true, group: 'Время',
      views: [['', 'Цифры', 's'], ['ring', 'Кольцо', 's'], ['big', 'Крупный', 'm'], ['line', 'Строкой', 'p']],
      make(body, item) {
        body.classList.add('w-card', 'w-timer');
        body.innerHTML = `${item.o.v === 'ring' ? ringSvg(0) : ''}<b></b><div class="w-acts"><button class="w-go"></button><button class="w-reset" title="Сбросить" aria-label="Сбросить">${icon('reload')}</button></div>`;
        const st = watches.get(item.id) || { had: 0, from: 0 };
        if (item.id !== '~') watches.set(item.id, st);
        const draw = () => {
          const s = Math.floor((st.had + (st.from ? Date.now() - st.from : 0)) / 1000);
          body.querySelector('b').textContent = clockText(s);
          body.querySelector('.w-ring .on')?.setAttribute('stroke-dasharray', `${((s % 60) / 60) * 100} 100`);
          const go = body.querySelector('.w-go');
          const label = st.from ? 'Пауза' : 'Пуск';
          if (go.title !== label) { go.title = label; go.setAttribute('aria-label', label); go.innerHTML = icon(st.from ? 'pause' : 'play'); }
        };
        body.querySelector('.w-go').addEventListener('click', () => {
          if (st.from) { st.had += Date.now() - st.from; st.from = 0; } else st.from = Date.now();
          draw();
          k.pace();
        });
        body.querySelector('.w-reset').addEventListener('click', () => { Object.assign(st, { had: 0, from: 0 }); draw(); });
        return { get every() { return st.from ? 1 : 60; }, tick: draw };
      },
    },
    calc: {
      name: 'Калькулятор', icon: 'calc', hue: '#48484a', note: 'Скобки, проценты и степени', card: true, group: 'Под рукой',
      views: [['', 'Круглые кнопки', 'c'], ['keys', 'Прямоугольные кнопки', 'c'], ['line', 'Строкой', 'p']],
      make(body) {
        body.classList.add('w-card', 'w-calc');
        const keys = ['C', '(', ')', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '0', ',', '%', '='];
        body.innerHTML = `<input type="text" maxlength="200" placeholder="0" aria-label="Выражение" inputmode="decimal" spellcheck="false" autocomplete="off"><output></output><div class="w-keys">${keys.map((x) => `<button data-c="${x}" class="${/[\d,]/.test(x) ? '' : x === '=' ? 'eq' : 'op'}"${x === 'C' ? ' title="Стереть" aria-label="Стереть"' : ''}>${x}</button>`).join('')}</div>`;
        const [field, out] = body.children;
        const draw = () => { const r = show(calc(field.value)); out.textContent = r && /[^\d.,\s]/.test(field.value) ? `= ${r}` : ''; };
        const equal = () => { const r = show(calc(field.value)); if (r) { field.value = r.replace('-', '−'); out.textContent = ''; } else if (field.value) out.textContent = 'Не получается посчитать'; };
        field.addEventListener('input', draw);
        field.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === '=') && !e.isComposing) { e.preventDefault(); equal(); } });
        // Кнопки фокус не забирают: печатать можно дальше.
        body.addEventListener('mousedown', (e) => { if (e.target.closest('[data-c]')) e.preventDefault(); });
        body.addEventListener('click', (e) => {
          const c = e.target.closest('[data-c]')?.dataset.c;
          if (!c) return;
          if (c === '=') { equal(); return; }
          if (c === 'C') field.value = ''; else if (field.value.length < 200) field.value += c;
          field.scrollLeft = field.scrollWidth;
          draw();
        });
        return {};
      },
    },
    moon: {
      name: 'Луна', icon: 'moon', hue: '#3a3f73', note: 'Какая сегодня фаза', card: true, group: 'Время',
      views: [['', 'Карточка', 's'], ['week', 'На неделю', 'm'], ['big', 'Крупная', 'l'], ['line', 'Строкой', 'p']],
      pics: () => [['', 'Гладкая'], ['flat', 'Простая'], ['grey', 'Кратеры'], ['glow', 'Белая'], ['gold', 'Золотая'], ['blue', 'Голубая'], ['pink', 'Розовая'], ['line', 'Контуром'], ['emoji', 'Эмодзи'], ['photo', 'Настоящая']],
      pic: (p) => moonHtml(0.36, p, 96),
      painted: moonPaint,
      make(body, item) {
        body.classList.add('w-card', 'w-lun');
        let shown = '';
        return {
          tick(now) {
            const a = moonAge(now);
            const name = PHASES[Math.round(a * 8) % 8];
            const lit = Math.round((1 - Math.cos(a * 2 * Math.PI)) * 50);
            const left = ((0.5 - a + 1) % 1) * MONTH;
            const date = new Date(+now + left * 864e5);
            const today = dayKey(date) === dayKey(now) || dayKey(new Date(+date - MONTH * 864e5)) === dayKey(now);
            const full = today ? 'сегодня ночью' : `${name === 'Полнолуние' && left > 3 ? 'следующее' : 'полнолуние'} ${date.toLocaleDateString('ru-RU', { day: 'numeric', month: item.o.v === 'big' ? 'long' : 'short' })}`;
            const { p } = item.o;
            const html = item.o.v === 'week'
              ? Array.from({ length: 7 }, (_, i) => { const d = new Date(+now + i * 864e5); return `<span><small>${i ? d.toLocaleDateString('ru-RU', { weekday: 'short' }) : 'сегодня'}</small>${moonHtml(moonAge(d), p, 96)}</span>`; }).join('')
              : `${moonHtml(a, p, { big: 460, line: 96 }[item.o.v] || 220)}<span><b>${name}</b><small>${full}</small>${item.o.v === 'big' ? `<small>освещена на ${lit}%</small>` : ''}</span>`;
            if (html === shown) return;
            shown = html;
            body.innerHTML = html;
            moonPaint(body);
          },
        };
      },
    },
    quote: {
      name: 'Мысль дня', icon: 'quote', hue: '#ac8e68', note: 'Пословица на каждый день', card: true, group: 'Украшения',
      views: [['', 'Карточка', 'm'], ['serif', 'Книжная', 'm'], ['mark', 'С чертой', 'm'], ['big', 'Крупная', 'l']],
      make(body) {
        body.classList.add('w-card', 'w-quote');
        body.innerHTML = '<p></p><button title="Другая" aria-label="Другая пословица"></button>';
        body.querySelector('button').innerHTML = icon('reload');
        let extra = 0;
        const draw = (now) => {
          const day = Math.floor(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) / 864e5);
          body.querySelector('p').textContent = SAYINGS[(day + extra) % SAYINGS.length];
        };
        body.querySelector('button').addEventListener('click', () => { extra += 7; draw(new Date()); });
        return { tick: draw };
      },
    },
    label: {
      name: 'Надпись', icon: 'font', hue: '#8e8e93', note: 'Любой текст прямо на фоне', group: 'Украшения',
      views: [['', 'Обычная'], ['bold', 'Жирная'], ['serif', 'С засечками'], ['mono', 'Моноширинная'], ['caps', 'Прописными'], ['pill', 'На плашке'], ['neon', 'Неон']],
      opts: [{ k: 'text', type: 'text', label: 'Текст', ph: 'Ваш текст', max: 120 }],
      make(body, item) {
        body.classList.add('w-label');
        body.textContent = text(item.o.text, 'Ваш текст');
        return {};
      },
    },
    luck: {
      name: 'Случай решит', icon: 'dice', hue: '#30b350', note: 'Кубик, монета, число, да или нет', card: true, group: 'Украшения',
      views: [['', 'Кубик'], ['two', 'Два кубика'], ['coin', 'Монета'], ['num', 'Число'], ['yes', 'Да или нет']],
      pics: (v) => (v === 'coin' ? [['', 'Золотая'], ['vol', 'Чеканная'], ['blue', 'Серебряная'], ['red', 'Медная'], ['dark', 'Чёрная'], ['line', 'Контуром']] : v === 'num' || v === 'yes' ? [] : [['', 'Белый'], ['vol', 'Объёмный'], ['dark', 'Чёрный'], ['red', 'Красный'], ['blue', 'Синий'], ['gold', 'Золотой'], ['line', 'Контуром']]),
      pic: (p, v) => (v === 'coin' ? '<b class="w-coin"></b>' : die(5)),
      opts: [{ k: 'max', type: 'num', label: 'Число: от 1 до', min: 2, max: 1000000, d: 100 }],
      make(body, item) {
        body.classList.add('w-card', 'w-luck');
        const max = int(item.o.max, 100, 2, 1000000);
        const { v } = item.o;
        const one = (n) => { const a = new Uint32Array(1); crypto.getRandomValues(a); return (a[0] % n) + 1; };
        const face = (first) => (v === 'coin' ? `<b class="w-coin"><span>${first ? '?' : one(2) === 1 ? 'Орёл' : 'Решка'}</span></b>` : v === 'num' ? `<b>${first ? '?' : one(max)}</b>` : v === 'yes' ? `<b>${first ? '?' : one(2) === 1 ? 'Да' : 'Нет'}</b>` : v === 'two' ? die(first ? 5 : one(6)) + die(first ? 2 : one(6)) : die(first ? 5 : one(6)));
        const what = { coin: 'Подбросить', num: 'Выбрать', yes: 'Спросить' }[v] || 'Бросить';
        body.innerHTML = `<div class="w-face" aria-live="polite">${face(true)}</div><button>${what}</button>`;
        const box = body.firstChild;
        body.lastChild.addEventListener('click', () => {
          box.innerHTML = face();
          box.classList.remove('roll');
          void box.offsetWidth;
          box.classList.add('roll');
        });
        return {};
      },
    },
    breath: {
      name: 'Дыхание', icon: 'wind', hue: '#2cc4b8', note: 'Минутка, чтобы выдохнуть', card: true, group: 'Украшения',
      views: [['', 'Цветок'], ['round', 'Круг'], ['square', 'Квадрат']],
      pics: () => [['', 'Мягкий'], ['vol', 'Объёмный'], ['aurora', 'Сияние'], ['sunset', 'Закат'], ['rings', 'Контуром'], ['solid', 'Ровный']],
      pic: (p, v) => `<span class="w-breath${v ? ` v-${v}` : ''}"><i>${!v ? '<u></u>'.repeat(6) : '<u></u>'}</i></span>`,
      opts: [{ k: 'r', type: 'seg', label: 'Ритм', of: [['', '4 и 6'], ['box', '4-4-4-4'], ['deep', '4-7-8']] }],
      make(body, item) {
        body.classList.add('w-card', 'w-breath');
        // Шаги: слово, секунды, раздут ли круг.
        const steps = { box: [['Вдох', 4, 1], ['Пауза', 4, 1], ['Выдох', 4, 0], ['Пауза', 4, 0]], deep: [['Вдох', 4, 1], ['Пауза', 7, 1], ['Выдох', 8, 0]] }[item.o.r] || [['Вдох', 4, 1], ['Выдох', 6, 0]];
        body.innerHTML = `<button title="Начать или остановить"><i>${!item.o.v ? '<u></u>'.repeat(6) : '<u></u>'}</i><b>Начать</b></button>`;
        const [ball, word] = body.firstChild.children;
        let t;
        const stop = () => { clearTimeout(t); t = 0; ball.style.transitionDuration = '.6s'; ball.classList.remove('in'); word.textContent = 'Начать'; };
        const step = (i) => {
          const [name, sec, big] = steps[i % steps.length];
          word.textContent = name;
          ball.style.transitionDuration = `${sec}s`;
          ball.classList.toggle('in', !!big);
          t = setTimeout(() => (body.offsetParent ? step(i + 1) : stop()), sec * 1000);
        };
        body.firstChild.addEventListener('click', () => (t ? stop() : step(0)));
        return { stop };
      },
    },
  };
}
