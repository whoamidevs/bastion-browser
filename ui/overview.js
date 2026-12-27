'use strict';
// Обзор вкладок: все вкладки окна (открытого пространства) сеткой с картинками страниц.
// Лежит на месте страницы: пока он открыт, нативный webview спрятан (setOverlay), а полоса
// вкладок и панель остаются под рукой. Картинки снимает Rust (src/tabs/thumbs.rs), пока
// страница на экране; у вкладки, которую ещё не смотрели, — крупный значок сайта.
function createOverview(ax) {
  const { esc } = ax;
  const box = document.getElementById('ovw');
  box.innerHTML = `<div class="ov-top"><label class="ov-find">${icon('search')}<input class="ov-in" type="text" spellcheck="false" autocomplete="off" maxlength="300" placeholder="Найти вкладку" aria-label="Найти вкладку"></label>
      <span class="ov-n" role="status"></span><button class="ib ov-x" title="Закрыть (Esc)" aria-label="Закрыть обзор">${icon('x')}</button></div>
    <div class="ov-scroll"><div class="ov-grid" role="listbox" aria-label="Вкладки"></div><div class="ov-none" hidden>Такой вкладки нет</div></div>`;
  const input = box.querySelector('.ov-in');
  const grid = box.querySelector('.ov-grid');
  const count = box.querySelector('.ov-n');
  const none = box.querySelector('.ov-none');

  // Карточки по id вкладки: живут между обновлениями, чтобы картинки не мигали.
  const cards = new Map();
  const shots = new Map();
  // Что показано, по порядку; последняя карточка без поиска — «Новая вкладка» (id 0).
  let ids = [];
  let sel = null;
  let activeAt = null;
  const isOpen = () => box.classList.contains('on');

  const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');
  const site = (url) => (/^https?:/.test(url) ? url.replace(/^https?:\/\/(www\.)?/, '').replace(/[/?#].*$/, '') : '');
  const nameOf = (t) => t.title || (t.url === ax.NEWTAB ? 'Новая вкладка' : t.url);
  const plural = (n) => {
    const a = n % 10, b = n % 100;
    return `${n} ${a === 1 && b !== 11 ? 'вкладка' : a > 1 && a < 5 && (b < 12 || b > 14) ? 'вкладки' : 'вкладок'}`;
  };

  function make(id) {
    const el = document.createElement('div');
    el.className = 'ov-card';
    el.id = `ovc${id}`;
    el.dataset.id = id;
    el.setAttribute('role', 'option');
    el.innerHTML = id
      ? `<div class="ov-pic"><span class="ov-big"></span><img class="ov-img" alt="" draggable="false" hidden><span class="ov-tags"></span></div>
        <div class="ov-cap"><span class="ov-fav"></span><span class="ov-t"></span><button class="tx ov-close" title="Закрыть вкладку" aria-label="Закрыть вкладку" tabindex="-1">${icon('x')}</button></div>`
      : `<div class="ov-pic ov-plus">${icon('plus')}</div><div class="ov-cap"><span class="ov-t">Новая вкладка</span></div>`;
    cards.set(id, el);
    return el;
  }

  // Меняем только то, что изменилось: innerHTML значка заново просил бы его у сайта.
  function put(el, key, html) {
    if (el.dataset.was === key) return;
    el.dataset.was = key;
    el.innerHTML = html;
  }

  function fill(el, t) {
    const fav = ax.favHtml(t.url);
    put(el.querySelector('.ov-fav'), fav, fav);
    put(el.querySelector('.ov-big'), fav, fav);
    const name = nameOf(t);
    const host = site(t.url);
    const cap = el.querySelector('.ov-t');
    cap.textContent = name;
    cap.title = host ? `${name}\n${host}` : name;
    el.classList.toggle('cur', t.id === ax.active());
    el.classList.toggle('zz', !!t.sleeping);
    const g = t.group != null && ax.groups().find((x) => x.id === t.group);
    if (g) el.dataset.gc = g.color; else delete el.dataset.gc;
    const tags = (g ? `<span class="ov-tag ov-g">${esc(g.name || 'Группа')}</span>` : '')
      + (t.pinned ? `<span class="ov-tag" title="Закреплена">${icon('lock')}</span>` : '')
      + (t.muted || t.audible ? `<span class="ov-tag" title="${t.muted ? 'Звук выключен' : 'Играет звук'}">${icon(t.muted ? 'mute' : 'vol')}</span>` : '')
      + (t.sleeping ? `<span class="ov-tag" title="Спит: проснётся, когда откроете">${icon('moon')}</span>` : '');
    put(el.querySelector('.ov-tags'), tags, tags);
    const img = el.querySelector('.ov-img');
    const src = (ax.shots() && shots.get(t.id)) || '';
    if ((img.dataset.src || '') === src) return;
    img.dataset.src = src;
    if (!src) { img.hidden = true; img.removeAttribute('src'); return; }
    // Прежняя картинка остаётся, пока новая не готова.
    const next = new Image();
    next.src = src;
    next.decode().then(() => {
      if (img.dataset.src !== src) return;
      img.src = next.src;
      img.hidden = false;
    }, () => {});
  }

  function render() {
    const ws = norm(input.value).split(/\s+/).filter(Boolean);
    const all = ax.tabs();
    const found = all.filter((t) => { const hay = norm(`${nameOf(t)} ${t.url}`); return ws.every((w) => hay.includes(w)); });
    const at = ids.indexOf(sel);
    ids = found.map((t) => t.id);
    if (!ws.length) ids.push(0);
    for (const [id, el] of cards) if (!ids.includes(id)) { el.remove(); if (id && !all.some((t) => t.id === id)) cards.delete(id); }
    ids.forEach((id, i) => {
      const el = cards.get(id) || make(id);
      if (id) fill(el, found[i]);
      if (grid.children[i] !== el) grid.insertBefore(el, grid.children[i] || null);
    });
    count.textContent = ws.length ? `${found.length} из ${all.length}` : plural(all.length);
    none.hidden = ids.length > 0;
    // Выбранную закрыли или отсеяли поиском — выбор у той, что встала на её место.
    if (!ids.includes(sel)) sel = ids[ws.length ? 0 : Math.min(Math.max(at, 0), Math.max(0, ids.length - 2))] ?? null;
    mark();
  }

  function mark(scroll = false) {
    for (const [id, el] of cards) { el.classList.toggle('on', id === sel); el.setAttribute('aria-selected', String(id === sel)); }
    const el = sel != null && cards.get(sel);
    if (!el) { input.removeAttribute('aria-activedescendant'); return; }
    input.setAttribute('aria-activedescendant', el.id);
    if (scroll) el.scrollIntoView({ block: 'nearest' });
  }

  // Стрелки: влево и вправо — по порядку, вверх и вниз — на ряд сетки.
  function step(key) {
    if (!ids.length) return;
    const at = Math.max(0, ids.indexOf(sel));
    const top = grid.children[0].offsetTop;
    const cols = Math.max(1, [...grid.children].filter((el) => el.offsetTop === top).length);
    const last = ids.length - 1;
    let to = at + { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -cols, ArrowDown: cols }[key];
    // Под карточкой ряд неполный: вниз — на последнюю в нём.
    if (key === 'ArrowDown' && to > last && Math.floor(last / cols) > Math.floor(at / cols)) to = last;
    if (to < 0 || to > last) return;
    sel = ids[to];
    mark(true);
  }

  // На месте страницы и панелей рядом с ней; вкладки сбоку остаются видны.
  function place() {
    const c = document.getElementById('content').getBoundingClientRect();
    const m = document.getElementById('main').getBoundingClientRect();
    const right = m.right - parseFloat(getComputedStyle(document.getElementById('main')).paddingRight || 0);
    Object.assign(box.style, { left: c.left + 'px', top: c.top + 'px', width: Math.max(0, right - c.left) + 'px', height: c.height + 'px' });
  }

  function open() {
    if (isOpen()) { close(true); return; }
    activeAt = ax.active();
    sel = activeAt;
    input.value = '';
    box.dataset.size = ax.size();
    place();
    render();
    // Раньше, чем setOverlay спрячет страницу: Rust ещё успеет её снять.
    ax.send({ cmd: 'overview', open: true });
    box.classList.add('on', 'anim');
    ax.button.setAttribute('aria-pressed', 'true');
    setTimeout(() => box.classList.remove('anim'), ax.ms(420) + 1300);
    ax.setOverlay('ovw', true);
    box.querySelector('.ov-scroll').scrollTop = 0;
    mark(true);
    input.focus({ preventScroll: true });
  }

  // `back` — закрыли, не выбрав вкладку: клавиатура — снова странице.
  function close(back = false) {
    if (!isOpen()) return;
    box.classList.remove('on', 'anim');
    ax.button.setAttribute('aria-pressed', 'false');
    input.blur();
    ax.setOverlay('ovw', false);
    ax.send({ cmd: 'overview', open: false });
    if (back) ax.back();
    // Картинки в памяти интерфейса не держим.
    cards.clear();
    shots.clear();
    grid.replaceChildren();
    ids = [];
  }

  function go(id) {
    if (id == null) return;
    if (!id) { ax.send({ cmd: 'new_tab' }); close(); return; }
    // Сначала вкладка, потом страница на экран: прежняя между ними не мелькнёт.
    if (id !== ax.active()) ax.send({ cmd: 'activate_tab', id });
    close(true);
  }
  const drop = (id) => { if (id) ax.send({ cmd: 'close_tab', id }); };

  // Клавиши, пока обзор открыт; true — клавиша наша. Сочетания браузера идут дальше.
  function key(e) {
    if (!isOpen() || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return false;
    if (e.key === 'Escape' && !e.shiftKey) { if (input.value) { input.value = ''; render(); } else close(true); }
    else if (e.key === 'Enter') go(sel);
    else if (e.key.startsWith('Arrow') && !e.shiftKey) step(e.key);
    else if (e.key === 'Delete' && !input.value) drop(sel);
    else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }

  input.addEventListener('input', () => { sel = null; render(); });
  // Щелчок по карточке не уводит клавиатуру из поля.
  box.addEventListener('mousedown', (e) => { if (e.target !== input) e.preventDefault(); });
  box.querySelector('.ov-x').addEventListener('click', () => close(true));
  grid.addEventListener('click', (e) => {
    const el = e.target.closest('.ov-card');
    if (!el) return;
    if (e.target.closest('.ov-close')) drop(+el.dataset.id); else go(+el.dataset.id);
  });
  grid.addEventListener('auxclick', (e) => {
    const el = e.button === 1 && e.target.closest('.ov-card');
    if (el) drop(+el.dataset.id);
  });
  addEventListener('focus', () => { if (isOpen()) input.focus({ preventScroll: true }); });
  new ResizeObserver(() => { if (isOpen()) place(); }).observe(document.getElementById('content'));

  return {
    open, close, isOpen, key,
    onThumbs(m) {
      if (!isOpen()) return;
      shots.clear();
      for (const it of m.items || []) shots.set(it.id, it.src);
      render();
    },
    // Вкладки поменялись. Перешли на другую — обзор больше не нужен; закрыли активную
    // прямо в обзоре — он остаётся.
    sync() {
      if (!isOpen()) return;
      const now = ax.active();
      if (now !== activeAt && ax.tabs().some((t) => t.id === activeAt)) { close(true); return; }
      activeAt = now;
      render();
    },
  };
}
