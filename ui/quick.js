'use strict';
// Быстрый поиск по всему (Ctrl+Shift+A): вкладки, закладки, история и настройки в одном
// окошке. Вкладки этого окна и настройки ищем здесь, закладки, историю и вкладки других
// окон — Rust (src/app/quick_search.rs). Страница под окошком не прячется: в ней вырез
// ровно по нему (LIVE в ui/app.js), и нативный webview страницы его не закрывает.
function createQuick(ax) {
  const { esc } = ax;
  const box = document.getElementById('qs');
  box.innerHTML = `<label class="qs-top">${icon('search')}<input class="qs-in" type="text" spellcheck="false" autocomplete="off" maxlength="300"
      placeholder="Вкладки, закладки, история, настройки" aria-label="Быстрый поиск" role="combobox" aria-expanded="true" aria-controls="qsList"><kbd>Esc</kbd></label>
    <div class="qs-list" id="qsList" role="listbox"></div>
    <div class="qs-foot"><span><kbd>↑</kbd><kbd>↓</kbd> выбрать</span><span><kbd>Enter</kbd> открыть</span><span><kbd>Alt</kbd><kbd>Enter</kbd> в новой вкладке</span></div>`;
  const input = box.querySelector('.qs-in');
  const list = box.querySelector('.qs-list');

  const GROUPS = { tab: 'Вкладки', bookmark: 'Закладки', history: 'История', recent: 'Недавно открывали', setting: 'Настройки', web: 'Интернет' };
  const LIMIT = { tab: 5, bookmark: 4, history: 5, recent: 4, setting: 4 };

  const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е');
  const words = (s) => norm(s).split(/\s+/).filter(Boolean);
  // Набрано не в той раскладке: «пшергиб» — «github», «gjxnf» — «почта».
  const EN = "qwertyuiop[]asdfghjkl;'zxcvbnm,.";
  const RU = 'йцукенгшщзхъфывапролджэячсмитьбю';
  function otherLayout(q) {
    const [from, to] = /[а-яё]/i.test(q) ? [RU, EN] : [EN, RU];
    return q.toLowerCase().replace(/ё/g, 'е').replace(/./g, (c) => { const i = from.indexOf(c); return i < 0 ? c : to[i]; });
  }

  let q = '';
  let alt = '';
  // Ответ Rust: пока не пришёл новый, прежний годится там, где подходит под набранное.
  let remote = { q: null, tabs: [], items: [] };
  let items = [];
  let sel = 0;
  // Выбирали стрелками или мышью: новый ответ не сбивает выбор.
  let moved = false;
  let timer = 0;
  let asked = -1000;
  let activeAt = null;
  let openedAt = 0;
  const isOpen = () => box.classList.contains('on');
  // От выреза в странице интерфейс на Linux может на миг потерять фокус (см. tabmenu.js).
  const settling = () => performance.now() - openedAt < 400;

  const bare = (url) => url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '');
  const has = (it, ws) => { const hay = norm(`${it.title} ${it.url}`); return ws.every((w) => hay.includes(w)); };
  // Подходит под набранное — в этой раскладке или в другой.
  const fits = (it) => has(it, words(q)) || (!!alt && has(it, words(alt)));

  function build() {
    const out = [];
    const take = (kind, found) => out.push(...found.slice(0, LIMIT[kind]).map((it) => ({ ...it, kind })));
    const here = ax.tabs();
    const tabs = here.map((t) => ({ id: t.id, title: t.title || (t.url === ax.NEWTAB ? 'Новая вкладка' : t.url), url: t.url, zz: t.sleeping }))
      .filter((t) => (q ? true : t.id !== ax.active()));
    const other = remote.tabs.map((t) => ({ ...t, note: 'в другом окне' }));
    // Закладка или запись истории уже открыта во вкладке — вкладки хватит.
    const seen = new Set();
    const fresh = (it) => { const k = bare(it.url); if (seen.has(k)) return false; seen.add(k); return true; };
    const open = [...tabs, ...other].filter((t) => !q || fits(t));
    take('tab', open);
    for (const t of here) if (!q) seen.add(bare(t.url));
    for (const t of open.slice(0, LIMIT.tab)) seen.add(bare(t.url));
    const pages = remote.items.filter((it) => !q || fits(it));
    if (q) take('bookmark', pages.filter((it) => it.kind === 'bookmark').filter(fresh));
    if (ax.history()) take(q ? 'history' : 'recent', pages.filter((it) => it.kind === 'history').filter(fresh));
    take('setting', ax.settings(q, LIMIT.setting));
    if (q) out.push({ kind: 'web', url: '', title: q, go: ax.looksLikeUrl(q) });
    items = out;
  }

  // Найденное слово — цветом акцента.
  function mark(text) {
    const low = norm(text);
    const hit = (ws) => {
      const spans = [];
      for (const w of ws) { const i = low.indexOf(w); if (i >= 0) spans.push([i, i + w.length]); }
      return spans.sort((a, b) => a[0] - b[0]);
    };
    let spans = hit(words(q));
    if (!spans.length && alt) spans = hit(words(alt));
    let html = '';
    let at = 0;
    for (const [from, to] of spans) {
      if (to <= at) continue;
      const a = Math.max(from, at);
      html += `${esc(text.slice(at, a))}<mark>${esc(text.slice(a, to))}</mark>`;
      at = to;
    }
    return html + esc(text.slice(at));
  }

  function row(it, i) {
    let ic, sub = '', tag = '';
    if (it.kind === 'setting') { ic = `<span class="qs-ic">${icon(it.icon)}</span>`; sub = it.section; tag = it.state; }
    else if (it.kind === 'web') { ic = `<span class="qs-ic">${icon(it.go ? 'globe' : 'search')}</span>`; sub = it.go ? 'Перейти по адресу' : `Искать: ${ax.engine()}`; }
    else {
      ic = ax.favHtml(it.url);
      sub = it.url.startsWith('bastion:') ? '' : bare(it.url);
      tag = it.note || (it.zz ? 'спит' : '');
    }
    return `<div class="qs-row" id="qsr${i}" data-i="${i}" role="option">${ic}<span class="qs-t">${it.kind === 'web' ? esc(it.title) : mark(it.title)}</span><span class="qs-s">${it.kind === 'setting' || it.kind === 'web' ? esc(sub) : mark(sub)}</span>${tag ? `<span class="qs-tag">${esc(tag)}</span>` : ''}</div>`;
  }

  const keyOf = (it) => it && `${it.kind}:${it.id ?? ''}:${it.url}:${it.title}`;
  function render() {
    const was = moved ? keyOf(items[sel]) : null;
    build();
    const at = was ? items.findIndex((it) => keyOf(it) === was) : 0;
    if (at < 0) moved = false;
    sel = Math.max(0, at);
    let html = '<i class="qs-hl" aria-hidden="true"></i>';
    items.forEach((it, i) => {
      if (it.kind !== items[i - 1]?.kind) html += `<div class="qs-h">${GROUPS[it.kind]}</div>`;
      html += row(it, i);
    });
    list.innerHTML = html;
    if (!moved) list.scrollTop = 0;
    select(sel, false);
  }

  // Подсветка одна на список и переезжает от строки к строке.
  function select(i, scroll = true) {
    sel = i;
    const hl = list.querySelector('.qs-hl');
    const rows = list.querySelectorAll('.qs-row');
    rows.forEach((r, n) => { r.classList.toggle('on', n === i); r.setAttribute('aria-selected', String(n === i)); });
    const r = rows[i];
    hl.hidden = !r;
    if (!r) { input.removeAttribute('aria-activedescendant'); return; }
    input.setAttribute('aria-activedescendant', r.id);
    Object.assign(hl.style, { transform: `translateY(${r.offsetTop}px)`, height: r.offsetHeight + 'px' });
    // К первой строке — вместе с заголовком её группы.
    if (scroll) { if (i === 0) list.scrollTop = 0; else r.scrollIntoView({ block: 'nearest' }); }
  }

  function update() {
    q = input.value.trim();
    alt = q ? otherLayout(q) : '';
    if (alt === norm(q)) alt = '';
    moved = false;
    clearTimeout(timer);
    // Буква после паузы уходит сразу; чаще 40 мс — только последняя.
    const ask = () => { asked = performance.now(); ax.send({ cmd: 'quick_search', q, alt }); };
    const wait = 40 - (performance.now() - asked);
    if (q && wait > 0) timer = setTimeout(ask, wait); else ask();
    render();
  }

  function place() {
    const w = Math.min(640, innerWidth - 24);
    const top = Math.max(12, Math.min(Math.round(innerHeight * 0.13), 130));
    Object.assign(box.style, { width: w + 'px', left: Math.round((innerWidth - w) / 2) + 'px', top: top + 'px' });
    box.style.setProperty('--qs-max', Math.max(120, Math.min(440, innerHeight - top - 112)) + 'px');
  }

  function open() {
    if (isOpen()) { close(true); return; }
    openedAt = performance.now();
    activeAt = ax.active();
    remote = { q: null, tabs: [], items: [] };
    input.value = '';
    place();
    update();
    box.classList.add('on', 'anim');
    setTimeout(() => box.classList.remove('anim'), ax.ms(420) + 50);
    ax.setOverlay('qs', true);
    // Подсветке нужны размеры строк: они есть только у показанного окошка.
    select(sel, false);
    input.focus({ preventScroll: true });
  }

  // `back` — закрыли с клавиатуры: вернуть её странице (или полю новой вкладки).
  function close(back = false) {
    if (!isOpen()) return;
    clearTimeout(timer);
    box.classList.remove('on', 'anim');
    input.blur();
    ax.setOverlay('qs', false);
    if (back) ax.back();
  }

  function run(it, newTab) {
    if (!it) return;
    close();
    if (it.kind === 'tab') ax.goTab(it.id);
    else if (it.kind === 'setting') it.open();
    else if (it.kind === 'web') ax.web(it.title, it.go, newTab);
    else ax.openUrl(it.url, newTab);
  }

  // Клавиши, пока окошко открыто; true — клавиша наша. Сочетания браузера идут дальше:
  // они закроют окошко сами.
  function key(e) {
    if (!isOpen()) return false;
    if (e.isComposing) return false;
    const n = items.length;
    if (e.key === 'Escape' && !e.shiftKey) close(true);
    else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) run(items[sel], e.altKey);
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.altKey && !e.ctrlKey && !e.metaKey && n) {
      moved = true;
      select((sel + (e.key === 'ArrowDown' ? 1 : -1) + n) % n);
    } else if (e.key === 'Tab' && !e.ctrlKey && !e.altKey && n) {
      moved = true;
      select((sel + (e.shiftKey ? -1 : 1) + n) % n);
    } else return false;
    e.preventDefault();
    e.stopPropagation();
    return true;
  }

  input.addEventListener('input', update);
  // Щелчок по окошку не уводит клавиатуру из поля.
  box.addEventListener('mousedown', (e) => { if (e.target !== input) e.preventDefault(); });
  list.addEventListener('click', (e) => {
    const r = e.target.closest('.qs-row');
    if (r) run(items[+r.dataset.i], e.altKey || e.ctrlKey || e.metaKey);
  });
  list.addEventListener('auxclick', (e) => {
    const r = e.button === 1 && e.target.closest('.qs-row');
    if (r) run(items[+r.dataset.i], true);
  });
  // Только настоящее движение мыши: список под неподвижным курсором выбор не меняет.
  list.addEventListener('pointermove', (e) => {
    if (!e.movementX && !e.movementY) return;
    const r = e.target.closest('.qs-row');
    if (r && +r.dataset.i !== sel) { moved = true; select(+r.dataset.i, false); }
  });
  document.addEventListener('pointerdown', (e) => { if (isOpen() && !box.contains(e.target)) close(); }, true);
  // Щёлкнули по странице или перешли в другую программу.
  addEventListener('blur', () => { if (isOpen() && !settling()) close(); });
  addEventListener('focus', () => { if (isOpen()) input.focus({ preventScroll: true }); });
  addEventListener('resize', () => { if (isOpen()) place(); });

  return {
    open, close, isOpen, key,
    onResults(m) {
      if (!isOpen() || m.q !== q) return;
      remote = { q: m.q, tabs: m.tabs || [], items: m.items || [] };
      render();
    },
    // Вкладки поменялись: перешли на другую — окошко больше не нужно, иначе обновить список.
    sync() {
      if (!isOpen()) return;
      if (ax.active() !== activeAt) close(); else render();
    },
  };
}
