'use strict';
// Настройка панели: что на ней стоит, в каком порядке и как выглядит. Открывается из меню
// панели (правый щелчок по пустому месту), из «Настройки → Раскладка» и с окошком «#bkp»
// под панелью. Пока окошко открыто, панель — в правке: её кнопки, вкладки и адресную строку
// таскают мышью, лишнее стаскивают вниз или убирают крестиком, новое берут из окошка.
//
// Панель — список A.bar: 'tabs' и 'omni' стоят всегда, остальное — кнопки из ITEMS и
// промежутки 'sp:N' и 'ln:N' (их может быть несколько). null — панель как всегда. По рядам
// список раскладывает place() в app.js, вид задают data-атрибуты окна (ui/barkit.css).
function createBarKit(ax) {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const app = $('#app');
  const icon = ax.icon;

  // ---------- что бывает на панели ----------
  // el — кнопка, которая уже есть в интерфейсе; act — новая кнопка с этим действием.
  const ITEMS = {
    back: { t: 'Назад', ic: 'back', el: ['[data-act=back]'] },
    forward: { t: 'Вперёд', ic: 'fwd', el: ['[data-act=forward]'] },
    reload: { t: 'Обновить', ic: 'reload', el: ['[data-act=reload]'] },
    dl: { t: 'Загрузки', ic: 'download', el: ['#dlBtn'], note: 'Появляется, когда что-то скачивается' },
    ext: { t: 'Расширения', ic: 'puzzle', el: ['#extensionActions', '#extensionsBtn'], note: 'Кнопка и значки установленных расширений', on: () => ax.system().platform === 'windows' },
    net: { t: 'Прокси', ic: 'net', el: ['#netBtn'], note: 'Щит виден при включённом прокси, WARP или Tor' },
    apps: { t: 'Мини-приложения', ic: 'sideApps', el: ['#waBtn'] },
    ai: { t: 'ИИ', ic: 'sparkles', el: ['#aiBtn'], note: 'Панель открывается и по Ctrl+K' },
    set: { t: 'Настройки', ic: 'sliders', el: ['#setBtn'], note: 'Открываются и по Ctrl+,' },
    newtab: { t: 'Новая вкладка', ic: 'plus', act: 'new_tab', k: 'Ctrl+T' },
    history: { t: 'История', ic: 'clock', act: 'history', k: 'Ctrl+H' },
    marks: { t: 'Панель закладок', ic: 'star', act: 'bookmarks_bar', k: 'Ctrl+Shift+B' },
    quick: { t: 'Быстрый поиск', ic: 'search', act: 'quick_search', k: 'Ctrl+Shift+A' },
    find: { t: 'Найти на странице', ic: 'eye', act: 'find', k: 'Ctrl+F' },
    restore: { t: 'Закрытая вкладка', ic: 'undo', act: 'restore_tab', k: 'Ctrl+Shift+T' },
    copy: { t: 'Копировать адрес', ic: 'copy', run: copyUrl },
    mute: { t: 'Звук вкладки', ic: 'vol', act: 'mute', k: 'Ctrl+M' },
    zoomout: { t: 'Мельче', ic: 'zoomOut', act: 'zoom_out', k: 'Ctrl+−' },
    zoomin: { t: 'Крупнее', ic: 'zoomIn', act: 'zoom_in', k: 'Ctrl++' },
    full: { t: 'Во весь экран', ic: 'monitor', act: 'fullscreen', k: 'F11' },
    print: { t: 'Печать', ic: 'file', act: 'print', k: 'Ctrl+P' },
    theme: { t: 'Тёмная или светлая', ic: 'moon', run: flipTheme },
    incog: { t: 'Окно инкогнито', ic: 'incognito', act: 'new_incognito_window', k: 'Ctrl+Shift+N' },
    win: { t: 'Новое окно', ic: 'windows', act: 'new_window', k: 'Ctrl+N' },
    tasks: { t: 'Диспетчер задач', ic: 'cpu', act: 'task_manager', k: 'Shift+Esc' },
  };
  const BIG = { tabs: { t: 'Вкладки', ic: 'layout' }, omni: { t: 'Адресная строка', ic: 'search' } };
  const GAPS = { sp: { t: 'Промежуток', ic: 'arrowR' }, ln: { t: 'Черта', ic: 'split' } };
  const GAP = /^(sp|ln):\d{1,6}$/;
  const MAX_GAPS = 12;
  const infoOf = (id) => ITEMS[id] || BIG[id] || GAPS[id.split(':')[0]];
  // Кнопки внутри адресной строки, которые можно спрятать.
  const INNER = {
    ab: { t: 'Щит рекламы', ic: 'shield' },
    tr: { t: 'Перевод', ic: 'translate' },
    awake: { t: 'Не усыплять', ic: 'cup' },
    pw: { t: 'Пароли', ic: 'key' },
    star: { t: 'Закладка', ic: 'star' },
    ds: { t: 'Двойной поиск', ic: 'spark' },
  };

  function copyUrl() {
    const url = ax.activeTab()?.url;
    if (!/^https?:/.test(url || '')) { ax.toast('Здесь нечего копировать'); return; }
    ax.copyText(url);
    ax.toast('Адрес скопирован');
  }
  function flipTheme() {
    ax.A.mode = document.documentElement.dataset.mode === 'dark' ? 'light' : 'dark';
    ax.A.preset = 'custom';
    ax.changed();
  }

  // Только знакомое и каждое один раз; вкладки и адресная строка есть всегда.
  function clean(list) {
    const seen = new Set();
    let gaps = 0;
    const out = list.filter((id) => {
      if (typeof id !== 'string' || seen.has(id)) return false;
      const gap = GAP.test(id);
      if (!gap && !Object.hasOwn(ITEMS, id) && !Object.hasOwn(BIG, id)) return false;
      if (gap && ++gaps > MAX_GAPS) return false;
      seen.add(id);
      return true;
    });
    if (!seen.has('tabs')) out.unshift('tabs');
    if (!seen.has('omni')) out.splice(out.indexOf('tabs') + 1, 0, 'omni');
    return out;
  }

  // ---------- кнопки по рядам (зовёт place() в app.js) ----------
  const made = new Map();
  function make(id) {
    let el = made.get(id);
    if (el) return el;
    const kind = id.split(':')[0];
    if (GAPS[kind]) {
      el = document.createElement('i');
      el.className = `bk-${kind}`;
      if (kind === 'sp') el.dataset.drag = '';
    } else {
      const it = ITEMS[id];
      el = document.createElement('button');
      el.className = 'ib';
      el.innerHTML = icon(it.ic);
      el.title = it.k ? `${it.t} (${it.k})` : it.t;
      el.setAttribute('aria-label', it.t);
      el.addEventListener('click', () => (it.run ? it.run() : ax.act(it.act)));
    }
    el.dataset.bk = id;
    made.set(id, el);
    return el;
  }
  // Старые кнопки находим один раз: потом они переезжают из ряда в ряд.
  for (const [id, it] of Object.entries(ITEMS)) {
    if (!it.el) continue;
    it.els = it.el.map((s) => $(s));
    for (const el of it.els) el.dataset.bk = id;
  }
  $('#tabs').dataset.bk = 'tabs';
  $('#omni').dataset.bk = 'omni';

  function dress(runs) {
    const boxes = [$('#nav'), $('#mid'), $('#acts')];
    const used = new Set(runs.flat());
    runs.forEach((run, i) => {
      boxes[i].append(...run.flatMap((id) => ITEMS[id]?.els || [make(id)]));
      if (i < 2) boxes[i].hidden = !run.length;
    });
    // Убранные кнопки остаются невидимыми в правом ряду: у них открываются их окошки
    // (загрузки по Ctrl+J, карточка прокси).
    for (const [id, it] of Object.entries(ITEMS)) {
      if (!it.els) continue;
      for (const el of it.els) el.classList.toggle('gone', !used.has(id));
      if (!used.has(id)) boxes[2].append(...it.els);
    }
    for (const [id, el] of made) if (!used.has(id)) { el.remove(); made.delete(id); }
  }

  // ---------- вид ----------
  const one = (v, all) => (all.some(([k]) => k === v) ? v : all[0][0]);
  const LOOKS = {
    barSize: [['m', 'Обычная'], ['s', 'Компактная'], ['l', 'Крупная']],
    tabShape: [['card', 'Карточки'], ['pill', 'Капсулы'], ['folder', 'Корешки'], ['line', 'Линия'], ['outline', 'Контур'], ['plain', 'Только текст']],
    omniShape: [['fill', 'Заливка'], ['pill', 'Капсула'], ['outline', 'Контур'], ['line', 'Линия'], ['clear', 'Без фона']],
    btnShape: [['plain', 'Обычные'], ['round', 'Круглые'], ['tile', 'Плитки'], ['capsule', 'В капсуле']],
    winLook: [['win', 'Как в Windows'], ['slim', 'Маленькие'], ['dots', 'Цветные кружки']],
    winSide: [['right', 'Справа'], ['left', 'Слева']],
    omniAlign: [['center', 'По центру'], ['left', 'Слева']],
    bmLook: [['full', 'Значок и название'], ['icons', 'Только значки'], ['text', 'Только названия']],
  };
  const ATTR = { barSize: 'bkSize', tabShape: 'bkTabs', omniShape: 'bkOmni', btnShape: 'bkBtns', winLook: 'bkWin', winSide: 'bkWinside', omniAlign: 'bkAlign', bmLook: 'bkBm' };
  const within = (v, lo, hi, d) => (v !== null && v !== '' && Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
  function look() {
    const { A } = ax;
    for (const [k, attr] of Object.entries(ATTR)) {
      const v = one(A[k], LOOKS[k]);
      if (v === LOOKS[k][0][0]) delete app.dataset[attr]; else app.dataset[attr] = v;
    }
    app.toggleAttribute('data-bk-bmc', A.bmCenter === true);
    const hide = Array.isArray(A.barHide) ? A.barHide.filter((x) => Object.hasOwn(INNER, x)) : [];
    if (hide.length) app.dataset.bkHide = hide.join(' '); else delete app.dataset.bkHide;
    const tw = Math.round(within(A.tabWidth, 100, 320, 190));
    if (tw === 190) app.style.removeProperty('--tab-w'); else app.style.setProperty('--tab-w', `${tw}px`);
    // 30 — ширина адресной строки, какой она была всегда.
    const ow = Math.round(within(A.omniWidth, 15, 60, 30));
    app.toggleAttribute('data-bk-ow', ow !== 30);
    app.style.setProperty('--omni-w', ow);
  }

  // ---------- готовые варианты ----------
  const LOOK_KEYS = ['layout', 'barPos', 'barSize', 'tabShape', 'tabWidth', 'tabTitles', 'omniShape', 'omniWidth', 'omniAlign', 'btnShape', 'winLook', 'winSide', 'bookmarksBar', 'bmLook', 'bmCenter', 'barHide', 'sideOmniLow', 'sideFree'];
  const KEYS = [...LOOK_KEYS, 'bar', 'barOrder', 'actsOrder', 'showNav', 'showAiBtn', 'showNetBtn', 'overviewBtn'];
  const PRESETS = [
    { id: 'classic', t: 'Как было', set: {}, bar: null },
    { id: 'mac', t: 'Как на Mac', set: { layout: 'two', tabShape: 'card', omniShape: 'pill', btnShape: 'round', winLook: 'dots', winSide: 'left', barSize: 'l', bmCenter: true }, bar: ['back', 'forward', 'omni', 'reload', 'dl', 'net', 'ext', 'ai', 'set', 'tabs'] },
    { id: 'chrome', t: 'Две строки', set: { layout: 'two', tabShape: 'folder', omniShape: 'pill', omniAlign: 'left', omniWidth: 60, btnShape: 'round' }, bar: ['back', 'forward', 'reload', 'omni', 'ext', 'dl', 'net', 'apps', 'ai', 'set', 'tabs'] },
    { id: 'mini', t: 'Минимум', set: { barSize: 's', tabShape: 'plain', omniShape: 'clear', omniWidth: 20, winLook: 'slim', bookmarksBar: false, barHide: ['tr', 'awake', 'ds'] }, bar: ['back', 'tabs', 'omni', 'dl', 'net', 'set'] },
    { id: 'caps', t: 'Капсулы', set: { tabShape: 'pill', omniShape: 'pill', btnShape: 'capsule' }, bar: ['back', 'forward', 'reload', 'tabs', 'omni', 'dl', 'ext', 'net', 'apps', 'ai', 'set'] },
    { id: 'center', t: 'Адрес первым', set: { omniShape: 'fill', omniWidth: 25, tabShape: 'line' }, bar: ['back', 'forward', 'reload', 'omni', 'tabs', 'dl', 'ext', 'net', 'apps', 'ai', 'set'] },
    { id: 'all', t: 'Всё под рукой', set: { layout: 'two', omniWidth: 60, btnShape: 'tile' }, bar: ['back', 'forward', 'reload', 'restore', 'omni', 'copy', 'quick', 'history', 'marks', 'ln:1', 'dl', 'ext', 'net', 'apps', 'ai', 'ln:2', 'theme', 'tasks', 'set', 'tabs'] },
    { id: 'down', t: 'Внизу окна', set: { barPos: 'bottom', tabShape: 'pill', omniShape: 'pill', btnShape: 'round' }, bar: ['back', 'forward', 'reload', 'omni', 'tabs', 'dl', 'ext', 'net', 'apps', 'ai', 'set'] },
    { id: 'side', t: 'Сбоку', set: { layout: 'side', tabShape: 'card', btnShape: 'plain' }, bar: ['back', 'forward', 'reload', 'tabs', 'omni', 'dl', 'ext', 'net', 'apps', 'ai', 'set'] },
  ];
  // Рисунок варианта: точки — кнопки, полоски — вкладки, длинная полоса — адресная строка.
  function mini(p) {
    const v = { ...Object.fromEntries(LOOK_KEYS.map((k) => [k, ax.DEFAULTS[k]])), ...p.set };
    const list = p.bar || ax.derived();
    const draw = (id) => (id === 'tabs' ? `<u class="t v-${v.tabShape}"><b></b><b></b><b></b></u>` : id === 'omni' ? `<u class="o v-${v.omniShape}"></u>` : GAP.test(id) ? '<s></s>' : '<i></i>');
    const wc = `<u class="w v-${v.winLook} v-${v.winSide}"><i></i><i></i><i></i></u>`;
    const row = (html) => `<span>${v.winSide === 'left' ? wc + html : html + wc}</span>`;
    const but = list.filter((x) => x !== 'tabs');
    const rows = v.layout === 'two' ? row(draw('tabs')) + `<span>${but.map(draw).join('')}</span>`
      : v.layout === 'side' ? `<span>${draw('omni')}</span><span>${draw('tabs')}</span><span>${but.filter((x) => x !== 'omni').map(draw).join('')}</span>` : row(list.map(draw).join(''));
    return `<span class="bk-mini v-${v.layout} v-${v.barPos}"><span class="r">${rows}</span><em></em></span>`;
  }

  // ---------- окошко ----------
  const box = document.createElement('div');
  box.className = 'dlp bkp';
  box.id = 'bkp';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-label', 'Настройка панели');
  box.innerHTML = `<div class="bk-head"><span class="seg" role="tablist">${[['items', 'Кнопки'], ['look', 'Вид'], ['ready', 'Готовые']].map(([v, t]) => `<button data-tab="${v}" role="tab">${t}</button>`).join('')}</span>
    <span class="grow"></span><button class="btn ghost" data-b="undo" title="Отменить (Ctrl+Z)" aria-label="Отменить">${icon('undo')}</button><button class="btn ghost" data-b="reset">Как было</button><button class="btn primary" data-b="done">Готово</button></div>
    <div class="bk-body"></div>`;
  const body = $('.bk-body', box);
  const rm = document.createElement('button');
  rm.className = 'bk-x';
  rm.title = 'Убрать с панели';
  rm.setAttribute('aria-label', 'Убрать с панели');
  rm.innerHTML = icon('minus');
  const mark = document.createElement('i');
  mark.className = 'bk-mark';
  const ghost = document.createElement('div');
  ghost.className = 'bk-ghost';
  app.append(box, rm, mark, ghost);

  const isOpen = () => box.classList.contains('on');
  let tab = 'items';
  let undo = [];
  let lastTag = '';

  const chip = (attr, id, it, on, note = '') => `<button class="bk-i${on ? ' on' : ''}" ${attr}="${id}" aria-pressed="${on}"${note ? ` title="${ax.esc(note)}"` : ''}><span>${icon(it.ic)}</span><b>${it.t}</b><em>${icon(on ? 'check' : 'plus')}</em></button>`;
  const PIC = {
    tabShape: (v) => `<u class="t v-${v}"><b></b><b></b></u>`,
    omniShape: (v) => `<u class="o v-${v}"></u>`,
    btnShape: (v) => `<u class="n v-${v}"><i></i><i></i><i></i></u>`,
    winLook: (v) => `<u class="w v-${v}"><i></i><i></i><i></i></u>`,
  };
  const cards = (k) => `<div class="bk-cards">${LOOKS[k].map(([v, t]) => `<button data-set="${k}" data-v="${v}"><span class="bk-pic">${PIC[k](v)}</span>${t}</button>`).join('')}</div>`;
  const row = (t, html) => `<div class="bk-row"><span>${t}</span>${html}</div>`;
  const seg = (k, opts = LOOKS[k]) => `<span class="seg">${opts.map(([v, t]) => `<button data-set="${k}" data-v="${v}">${t}</button>`).join('')}</span>`;
  const rng = (k, min, max, step, t) => `<input type="range" min="${min}" max="${max}" step="${step}" data-rng="${k}" aria-label="${t}">`;
  const tg = (k, t) => `<input type="checkbox" class="tg" data-tg="${k}" aria-label="${t}">`;

  function drawItems() {
    const list = ax.list();
    const has = new Set(list);
    const side = ax.A.layout === 'side';
    body.innerHTML = `<p class="bk-note">Перетащите кнопку на панель или просто щёлкните по ней. То, что уже на панели, можно таскать прямо там${side ? '' : ', вкладки и адресную строку тоже'}, а убрать — стащив сюда.</p>
      <div class="bk-grid">${Object.entries(ITEMS).filter(([, it]) => !it.on || it.on()).map(([id, it]) => chip('data-id', id, it, has.has(id), it.note)).join('')}
      ${Object.entries(GAPS).map(([id, it]) => `<button class="bk-i gap" data-id="${id}" title="Можно поставить несколько"><span><i class="bk-${id}"></i></span><b>${it.t}</b><em>${icon('plus')}</em></button>`).join('')}</div>
      <h5>Кнопки в адресной строке</h5>
      <div class="bk-grid">${Object.entries(INNER).map(([id, it]) => chip('data-in', id, it, !(ax.A.barHide || []).includes(id))).join('')}</div>
      ${ax.A.overview === false ? '' : `<h5>Рядом с вкладками</h5><div class="bk-grid">${chip('data-ov', 1, { t: 'Обзор вкладок', ic: 'grid' }, ax.A.overviewBtn !== false, 'Обзор открывается и сочетанием клавиш')}</div>`}`;
  }
  function drawLook() {
    body.innerHTML = `<h5>Где панель</h5>${row('Раскладка', seg('layout', [['one', 'Одна строка'], ['two', 'Две строки'], ['side', 'Сбоку']]))}
      <div data-not="side">${row('Место', seg('barPos', [['top', 'Сверху'], ['bottom', 'Снизу']]))}</div>
      ${row('Размер', seg('barSize', [['s', 'Компактная'], ['m', 'Обычная'], ['l', 'Крупная']]))}
      <h5 id="bkTabs">Вкладки</h5>${cards('tabShape')}<div data-not="side">${row('Ширина вкладки', rng('tabWidth', 100, 320, 10, 'Ширина вкладки'))}</div>
      <h5 id="bkOmni">Адресная строка</h5>${cards('omniShape')}<div data-not="side">${row('Ширина', rng('omniWidth', 15, 60, 1, 'Ширина адресной строки'))}</div>${row('Адрес', seg('omniAlign'))}
      <h5>Кнопки</h5>${cards('btnShape')}
      <h5>Кнопки окна</h5>${cards('winLook')}<div data-not="side">${row('С какой стороны', seg('winSide'))}</div>
      <h5>Панель закладок</h5>${row('Показывать', tg('bookmarksBar', 'Показывать панель закладок'))}${row('Закладки', seg('bmLook'))}${row('По центру', tg('bmCenter', 'Закладки по центру'))}`;
  }
  const readyHtml = () => `<div class="bk-ready">${PRESETS.map((p) => `<button data-ready="${p.id}">${mini(p)}<b>${p.t}</b></button>`).join('')}</div>`;
  function drawReady() {
    body.innerHTML = `<p class="bk-note">Вариант меняет кнопки, их порядок и вид панели. Цвета и тема остаются вашими.</p>${readyHtml()}`;
  }
  let drawn = '';
  function sync() {
    if (!isOpen()) return;
    $$('[data-tab]', box).forEach((b) => { b.classList.toggle('on', b.dataset.tab === tab); b.setAttribute('aria-selected', String(b.dataset.tab === tab)); });
    $('[data-b=undo]', box).disabled = !undo.length;
    // Кнопки перерисовываем, только когда поменялся их набор, — с фокусом на прежней.
    const key = tab + (tab === 'items' ? JSON.stringify([ax.list(), ax.A.barHide, ax.A.layout, ax.A.overview, ax.A.overviewBtn]) : '');
    if (key !== drawn) {
      const same = drawn.startsWith(tab);
      const f = same && body.contains(document.activeElement) ? document.activeElement : null;
      const back = f && (f.dataset.id ? `[data-id="${f.dataset.id}"]` : f.dataset.in ? `[data-in="${f.dataset.in}"]` : f.dataset.ov ? '[data-ov]' : '');
      const top = same ? body.scrollTop : 0;
      drawn = key;
      ({ items: drawItems, look: drawLook, ready: drawReady })[tab]();
      body.scrollTop = top;
      if (back) $(back, body)?.focus({ preventScroll: true });
    }
    const val = (k) => (LOOKS[k] ? one(ax.A[k], LOOKS[k]) : ax.A[k]);
    $$('[data-set]', body).forEach((b) => { const on = b.dataset.v === String(val(b.dataset.set)); b.classList.toggle('on', on); b.setAttribute('aria-pressed', String(on)); });
    $$('[data-rng]', body).forEach((r) => {
      if (document.activeElement !== r) r.value = within(ax.A[r.dataset.rng], +r.min, +r.max, ax.DEFAULTS[r.dataset.rng]);
      r.style.setProperty('--fill', `${((r.value - r.min) / (r.max - r.min)) * 100}%`);
    });
    $$('[data-tg]', body).forEach((c) => { c.checked = ax.A[c.dataset.tg] === true; });
    $$('[data-not=side]', body).forEach((d) => { d.hidden = ax.A.layout === 'side'; });
    rm.classList.remove('on');
    place();
  }

  // Под панелью, снизу — над ней; вкладки сбоку — справа от панели.
  function place() {
    const { A } = ax;
    const c = $('#content').getBoundingClientRect();
    const w = Math.min(720, innerWidth - 16);
    const side = A.layout === 'side';
    const down = ax.barDown();
    // Нижний край панели, а не верх страницы: на вкладке настроек он тот же.
    const bars = ['#row1', '#row2', '#bmbar'].map((s) => $(s).getBoundingClientRect()).filter((r) => r.height && r.width);
    const top = side ? 8 : down ? 8 : Math.max(...bars.map((r) => r.bottom)) + 6;
    const low = side || !down ? innerHeight - 8 : Math.min(...bars.map((r) => r.top)) - 6;
    const from = side ? $('#side').getBoundingClientRect().right + 8 : 8;
    const width = Math.min(w, innerWidth - 8 - from);
    box.style.width = `${Math.round(width)}px`;
    box.style.maxHeight = `${Math.round(Math.max(160, low - top))}px`;
    const x = side ? Math.max(from, c.left + 8) : (innerWidth - width) / 2;
    box.style.left = `${Math.round(Math.min(x, innerWidth - 8 - width))}px`;
    box.style.top = `${Math.round(down ? Math.max(8, low - box.offsetHeight) : top)}px`;
  }

  function open(what) {
    if (typeof what === 'string') tab = what;
    if (!isOpen()) {
      undo = [];
      lastTag = '';
      drawn = '';
      document.activeElement?.blur?.();
      box.classList.add('on');
      app.classList.add('bar-edit');
      app.classList.toggle('bk-noext', !ITEMS.ext.on());
      ax.setOverlay('bk', true);
      ax.reveal();
    }
    sync();
  }
  function close() {
    if (!isOpen()) return;
    cancel();
    if (box.contains(document.activeElement)) document.activeElement.blur();
    box.classList.remove('on');
    app.classList.remove('bar-edit');
    rm.classList.remove('on');
    ax.setOverlay('bk', false);
  }

  // ---------- правки ----------
  // Подряд идущие правки одного (tag — ползунок) отменяются одним шагом.
  function push(tag = '') {
    if (tag && tag === lastTag) return;
    lastTag = tag;
    undo.push(JSON.stringify(Object.fromEntries(KEYS.map((k) => [k, ax.A[k]]))));
    if (undo.length > 60) undo.shift();
  }
  function back() {
    const was = undo.pop();
    lastTag = '';
    if (!was) return;
    Object.assign(ax.A, JSON.parse(was));
    ax.changed();
  }
  function setList(list) {
    push();
    ax.setList(list);
    ax.changed();
  }
  const freshGap = (kind) => {
    const list = ax.list();
    let n = 1;
    while (list.includes(`${kind}:${n}`)) n++;
    return `${kind}:${n}`;
  };
  const gapsFull = () => ax.list().filter((x) => GAP.test(x)).length >= MAX_GAPS;
  function toggle(id) {
    const list = ax.list();
    if (list.includes(id)) { setList(list.filter((x) => x !== id)); return; }
    if (GAPS[id]) {
      if (gapsFull()) { ax.toast('Промежутков уже хватает'); return; }
      id = freshGap(id);
    }
    // Новое — перед «Настройками», если они последние, иначе в конец.
    const at = list[list.length - 1] === 'set' ? list.length - 1 : list.length;
    setList([...list.slice(0, at), id, ...list.slice(at)]);
  }
  // Стрелки на кнопке в окошке двигают её по панели.
  function nudge(id, by) {
    const list = ax.list();
    const i = list.indexOf(id);
    if (i < 0 || i + by < 0 || i + by >= list.length) return;
    [list[i], list[i + by]] = [list[i + by], list[i]];
    setList(list);
  }
  // Стоит ли сейчас ровно этот вариант.
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  function isNow(p) {
    const want = { ...ax.DEFAULTS, ...p.set };
    return LOOK_KEYS.every((k) => same(ax.A[k], want[k])) && same(ax.list(), clean(p.bar || ax.derived()));
  }
  function apply(p) {
    push();
    for (const k of LOOK_KEYS) ax.A[k] = structuredClone(ax.DEFAULTS[k]);
    Object.assign(ax.A, structuredClone(p.set));
    if (!p.bar) for (const k of ['barOrder', 'actsOrder', 'showNav', 'showAiBtn', 'showNetBtn']) ax.A[k] = structuredClone(ax.DEFAULTS[k]);
    ax.setList(p.bar && [...p.bar]);
    ax.changed();
  }
  function set(k, v) {
    if (String(ax.A[k]) === v) return;
    push();
    ax.A[k] = v;
    if (k === 'layout' && v !== 'side') ax.A.sideFree = false;
    ax.changed();
    ax.reveal();
  }

  box.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    const d = b.dataset;
    if (d.tab) { tab = d.tab; sync(); } else if (d.b === 'done') close();
    else if (d.b === 'undo') back();
    else if (d.b === 'reset') apply(PRESETS[0]);
    else if (d.ready) apply(PRESETS.find((p) => p.id === d.ready));
    else if (d.set) set(d.set, d.v);
    else if (d.in) {
      const hide = new Set(ax.A.barHide || []);
      push();
      if (!hide.delete(d.in)) hide.add(d.in);
      ax.A.barHide = [...hide];
      ax.changed();
    } else if (d.ov) {
      push();
      ax.A.overviewBtn = ax.A.overviewBtn === false;
      ax.changed();
    } else if (d.id && !e.detail) toggle(d.id); // с клавиатуры; мышью — в pointerup
  });
  box.addEventListener('input', (e) => {
    const k = e.target.dataset.rng;
    if (!k) return;
    push(k);
    ax.A[k] = +e.target.value;
    ax.changed();
  });
  box.addEventListener('change', (e) => {
    if (e.target.dataset.rng) { lastTag = ''; return; }
    const k = e.target.dataset.tg;
    if (!k) return;
    push();
    ax.A[k] = e.target.checked;
    ax.changed();
  });
  box.addEventListener('keydown', (e) => {
    const id = e.target.dataset?.id;
    if (id && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); nudge(id, e.key === 'ArrowLeft' ? -1 : 1); }
  });
  rm.addEventListener('click', () => { const { id } = rm.dataset; rm.classList.remove('on'); toggle(id); });

  // ---------- мышь ----------
  const ROWS = '#row1,#row2,#side';
  const inBar = (t) => !!t?.closest?.(`${ROWS},#bmbar`) && !t.closest('#wc');
  const itemAt = (t) => (inBar(t) ? t.closest('[data-bk]') : null);
  const fixed = (id) => id === 'tabs' && ax.A.layout === 'two';
  let drag = null;

  // Кнопки, вкладки и адресная строка, мимо которых можно встать, — без той, что тащат.
  function targets(id) {
    const side = ax.A.layout === 'side';
    const all = $$('#row1 [data-bk], #row2 [data-bk], #side [data-bk]').filter((el) => {
      const k = el.dataset.bk;
      if (k === id || el.matches('.gone,.fold') || (side ? !!BIG[k] !== !!BIG[id] : fixed(k))) return false;
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0;
    });
    return all.map((el) => ({ id: el.dataset.bk, r: el.getBoundingClientRect() }));
  }
  function overBar(x, y) {
    return $$(ROWS).some((el) => {
      const r = el.getBoundingClientRect();
      return r.width && r.height && x >= r.left - 12 && x <= r.right + 12 && y >= r.top - 12 && y <= r.bottom + 12;
    });
  }
  // Ближайший сосед и с какой стороны от него встать.
  function aim(id, x, y) {
    if (!overBar(x, y)) return null;
    const tall = ax.A.layout === 'side' && !!BIG[id];
    let best = null;
    for (const t of targets(id)) {
      const dx = Math.max(t.r.left - x, 0, x - t.r.right);
      const dy = Math.max(t.r.top - y, 0, y - t.r.bottom);
      // В чужой ряд — только если мышь в нём: по высоте промах дороже.
      const d = dx + dy * 4;
      if (!best || d < best.d) best = { ...t, d };
    }
    if (!best) return { id: null, after: true };
    const after = tall ? y > best.r.top + best.r.height / 2 : x > best.r.left + best.r.width / 2;
    return { id: best.id, after, r: best.r, tall };
  }
  function showMark(at) {
    mark.classList.toggle('on', !!at?.r);
    if (!at?.r) return;
    const { r } = at;
    Object.assign(mark.style, at.tall
      ? { left: `${r.left}px`, top: `${(at.after ? r.bottom : r.top) - 1.5}px`, width: `${r.width}px`, height: '3px' }
      : { left: `${(at.after ? r.right + 1 : r.left - 1) - 1.5}px`, top: `${r.top + 2}px`, width: '3px', height: `${r.height - 4}px` });
  }
  function begin(id, e, isNew) {
    drag = { id, isNew, chip: !!e.target.closest('.bk-i'), x: e.clientX, y: e.clientY, p: e.pointerId, on: false, at: null };
    // Мышь — окошку: оно на месте, пока кнопки панели переезжают.
    try { box.setPointerCapture(e.pointerId); } catch { /* уже отпустили */ }
  }
  function cancel() {
    if (drag && box.hasPointerCapture?.(drag.p)) box.releasePointerCapture(drag.p);
    drag = null;
    app.classList.remove('bk-drag');
    ghost.classList.remove('on');
    showMark(null);
  }
  function drop(d) {
    const list = ax.list();
    if (!d.at) {
      if (!d.isNew && !BIG[d.id]) setList(list.filter((x) => x !== d.id));
      return;
    }
    if (ax.A.layout === 'side' && BIG[d.id]) {
      // Сбоку вкладки и адресная строка меняются местами сами, порядок кнопок ни при чём.
      const low = (d.id === 'omni') === d.at.after;
      if (low !== (ax.A.sideOmniLow === true)) { push(); ax.setList(list); ax.A.sideOmniLow = low; ax.changed(); }
      return;
    }
    const rest = list.filter((x) => x !== d.id);
    const i = d.at.id ? rest.indexOf(d.at.id) + (d.at.after ? 1 : 0) : rest.length;
    let { id } = d;
    if (GAPS[id]) {
      if (gapsFull()) { ax.toast('Промежутков уже хватает'); return; }
      id = freshGap(id);
    }
    rest.splice(i, 0, id);
    if (rest.join() !== list.join()) setList(rest);
  }

  addEventListener('pointerdown', (e) => {
    if (!isOpen() || e.button !== 0) return;
    const c = e.target.closest?.('#bkp .bk-i[data-id]');
    if (c) { begin(c.dataset.id, e, !ax.list().includes(c.dataset.id)); return; }
    if (!inBar(e.target)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    const id = itemAt(e.target)?.dataset.bk;
    if (id) begin(id, e, false);
  }, true);
  box.addEventListener('pointermove', (e) => {
    const d = drag;
    if (!d || e.pointerId !== d.p) return;
    if (!d.on) {
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
      if (fixed(d.id)) return;
      d.on = true;
      const it = infoOf(d.id);
      ghost.innerHTML = `${icon(it.ic)}<span>${it.t}</span>`;
      ghost.classList.add('on');
      app.classList.add('bk-drag');
      rm.classList.remove('on');
    }
    d.at = aim(d.id, e.clientX, e.clientY);
    showMark(d.at);
    ghost.classList.toggle('out', !d.at && !d.isNew && !BIG[d.id]);
    // Сбоку от мыши, а не под ней: ниже панели — страница, она поверх интерфейса и подпись бы закрыла.
    const gx = e.clientX + 14 + ghost.offsetWidth > innerWidth - 4 ? e.clientX - 14 - ghost.offsetWidth : e.clientX + 14;
    const gy = Math.max(2, Math.min(e.clientY - ghost.offsetHeight / 2, innerHeight - ghost.offsetHeight - 4));
    ghost.style.translate = `${Math.round(gx)}px ${Math.round(gy)}px`;
  });
  box.addEventListener('pointerup', (e) => {
    const d = drag;
    if (!d || e.pointerId !== d.p) return;
    cancel();
    if (d.on) { drop(d); return; }
    // Просто щёлкнули: в окошке — поставить или убрать, по панели — показать, где это
    // настраивают (вкладки и адресная строка — их вид, кнопка — она же в списке).
    if (d.chip) { toggle(d.id); return; }
    if (BIG[d.id]) {
      tab = 'look';
      sync();
      $(d.id === 'tabs' ? '#bkTabs' : '#bkOmni', body).scrollIntoView({ block: 'start' });
    } else {
      tab = 'items';
      sync();
      $(`[data-id="${d.id.split(':')[0]}"]`, body)?.scrollIntoView({ block: 'nearest' });
    }
  });
  box.addEventListener('pointercancel', cancel);
  // Пока панель в правке, её кнопки и вкладки ничего не делают.
  for (const type of ['mousedown', 'click', 'dblclick', 'auxclick', 'contextmenu']) {
    addEventListener(type, (e) => {
      if (!isOpen() || !inBar(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    }, true);
  }
  // Крестик у кнопки под мышью.
  document.addEventListener('mousemove', (e) => {
    if (!isOpen() || drag || e.target === rm || rm.contains(e.target)) return;
    const el = itemAt(e.target);
    const id = el?.dataset.bk;
    const r = el && !BIG[id] ? el.getBoundingClientRect() : null;
    rm.classList.toggle('on', !!r?.width);
    if (!r?.width) return;
    rm.dataset.id = id;
    Object.assign(rm.style, { left: `${r.right - 9}px`, top: `${Math.max(1, r.top - 5)}px` });
  }, true);
  addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    if (e.key === 'Escape') { e.preventDefault(); e.stopImmediatePropagation(); if (drag) cancel(); else close(); } else if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.code === 'KeyZ') { e.preventDefault(); e.stopImmediatePropagation(); back(); }
  }, true);
  addEventListener('resize', () => { if (isOpen()) place(); });

  // Готовые варианты в приветствии (ui/settings.js): те же карточки и та же отмена.
  const ready = {
    html: readyHtml,
    pick(id) { const p = PRESETS.find((x) => x.id === id); if (p && !isNow(p)) apply(p); },
    now: () => PRESETS.find(isNow)?.id || '',
    undo: back,
    canUndo: () => undo.length > 0,
  };
  return { clean, dress, look, open, close, isOpen, sync, ready };
}
