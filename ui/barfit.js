'use strict';
// Кнопки на панели (ряды #nav, #mid и #acts, см. ui/barkit.js) в узком окне. Место в ряду делится так: кнопки окна
// — всегда целиком; вкладки ужимаются до TABS_MIN, адресная
// строка — до своих значков и FIELD_MIN под адрес; остальное — кнопкам. Что в это
// место не влезло, уходит в меню «»» в конце панели, как у панели закладок: сначала
// промежутки (их просто нет), потом плашки («Что нового», «Обновить», «Вам ответили»…),
// значки расширений, остальные кнопки справа налево и последними — «Назад, Вперёд, Обновить».
// Значков расширений на панели не больше, чем влезает в EXT_MAX (и в четверть окна),
// остальные — тоже в «»». Вкладки сбоку: кнопкам — вся ширина боковой панели.
//
// Свёрнутая кнопка (.fold) остаётся в своём ряду — невидимой, на месте «»»: окошки, которые
// открываются у своей кнопки (загрузки, WARP, обновление, расширение), встают у «»», а
// пункт меню просто нажимает её (click()). Кнопки окна от этого никогда не уезжают за
// край и не перекрываются.
function createBarFit(ax) {
  const $ = (s, r = document) => r.querySelector(s);
  const acts = $('#acts');
  const RUNS = [$('#nav'), $('#mid'), acts];
  const more = $('#moreBtn');
  const omni = $('#omni');
  const TABS_MIN = 120;
  const FIELD_MIN = 80;
  const EXT_MAX = 188;

  const menu = document.createElement('div');
  menu.className = 'dlp tabm actm';
  menu.id = 'actm';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Ещё кнопки панели');
  document.getElementById('app').append(menu);

  // Спрятанная (hidden) кнопка в правке панели видна (ui/barkit.css), поэтому — по display.
  const shown = (el) => getComputedStyle(el).display !== 'none';
  // Что стоит в рядах, по порядку; значки расширений — каждый сам по себе. Убранные с панели
  // (.gone) места не занимают. Сбоку в «»» уходят только кнопки внизу панели.
  const runsNow = () => RUNS.filter((r) => r.parentElement === acts.parentElement && shown(r));
  function items() {
    const out = [];
    for (const el of runsNow().flatMap((r) => Array.from(r.children))) {
      if (el === more || el.classList.contains('gone') || !shown(el)) continue;
      if (el.id === 'extensionActions') out.push(...Array.from(el.children).filter(shown));
      else out.push(el);
    }
    return out;
  }
  // -1 — промежутки, 0 — плашки, 1 — значки расширений, 2 — остальные кнопки, 3 — навигация.
  const tier = (el) => (el.matches('.bk-sp,.bk-ln') ? -1 : el.classList.contains('upd') ? 0 : el.classList.contains('extension-action') ? 1 : el.dataset.act ? 3 : 2);
  // Минимум адресной строки: её значки (щит, звезда, двойной поиск…) и FIELD_MIN под адрес,
  // но не больше её обычной ширины: в одну строку с вкладками она шире не становится
  // (flex-grow 0). В фокусе строка раздаётся — берём ширину без фокуса.
  let basis = 0;
  function omniMin() {
    const cs = getComputedStyle(omni);
    let w = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0) + FIELD_MIN;
    for (const c of omni.children) {
      if (c.classList.contains('omni-field')) {
        const f = getComputedStyle(c);
        w += (parseFloat(f.marginLeft) || 0) + (parseFloat(f.marginRight) || 0);
      } else if (shown(c)) w += c.offsetWidth;
    }
    if (cs.flexGrow !== '0') return w;
    if (!omni.classList.contains('focus')) basis = parseFloat(cs.flexBasis) || 0;
    return basis > 0 ? Math.min(w, basis) : w;
  }
  // Свёрнутая кнопка своего размера не теряет: меряем её как есть.
  function outer(el) {
    const cs = getComputedStyle(el);
    return el.offsetWidth + (parseFloat(cs.marginLeft) || 0) + (parseFloat(cs.marginRight) || 0);
  }

  // Сколько места в ряду у кнопок справа, если вкладки и адресная строка ужаты до
  // минимума. fixed — всё остальное в ряду вместе с промежутками между частями.
  function room() {
    const row = acts.parentElement;
    const cs = getComputedStyle(row);
    const inner = row.clientWidth - (parseFloat(cs.paddingLeft) || 0) - (parseFloat(cs.paddingRight) || 0);
    if (cs.flexDirection.startsWith('column')) return { free: inner, inner, fixed: 0, tabs: false, omni: false };
    const gap = parseFloat(cs.columnGap) || 0;
    const kids = Array.from(row.children).filter((c) => shown(c) && !/absolute|fixed/.test(getComputedStyle(c).position));
    let fixed = gap * Math.max(0, kids.length - 1);
    let mins = 0;
    const has = { tabs: false, omni: 0 };
    for (const c of kids) {
      if (RUNS.includes(c)) { const p = getComputedStyle(c); fixed += (parseFloat(p.paddingLeft) || 0) + (parseFloat(p.paddingRight) || 0); continue; }
      if (c.id === 'tabs') { has.tabs = true; mins += TABS_MIN; } else if (c === omni) { has.omni = omniMin(); mins += has.omni; } else fixed += c.offsetWidth;
    }
    return { free: inner - fixed - mins, inner, fixed, ...has };
  }

  let folded = [];
  let fitting = false;
  function fit() {
    if (fitting || !acts.parentElement || !shown(acts.parentElement)) return;
    fitting = true;
    try { apply(); } finally { fitting = false; }
    // Свои же правки классов наблюдателю не нужны.
    watch.takeRecords();
  }
  function apply() {
    const list = items();
    const gap = parseFloat(getComputedStyle(acts).columnGap) || 0;
    const w = new Map(list.map((el) => [el, outer(el)]));
    const moreW = more.offsetWidth || list.find((el) => tier(el) === 2)?.offsetWidth || 28;
    const fold = new Set();
    const real = () => [...fold].some((el) => tier(el) >= 0);
    const width = () => {
      let sum = 0;
      let n = 1 - runsNow().length;
      for (const el of list) if (!fold.has(el)) { sum += w.get(el); n++; }
      if (real()) { sum += moreW; n++; }
      return sum + gap * Math.max(0, n - 1);
    };
    // Значки расширений: сколько влезает в свою полосу.
    const exts = list.filter((el) => tier(el) === 1);
    let extW = exts.reduce((s, el) => s + w.get(el), 0) + gap * Math.max(0, exts.length - 1);
    const cap = Math.min(EXT_MAX, innerWidth / 4);
    for (let i = exts.length - 1; i >= 0 && extW > cap + 0.5; i--) { fold.add(exts[i]); extW -= w.get(exts[i]) + gap; }
    const r = room();
    const order = [-1, 0, 1, 2, 3].flatMap((t) => list.filter((el) => tier(el) === t).reverse());
    for (const el of order) {
      if (width() <= r.free + 0.5) break;
      fold.add(el);
    }
    for (const el of list) el.classList.toggle('fold', fold.has(el));
    folded = list.filter((el) => fold.has(el) && tier(el) >= 0);
    more.hidden = !folded.length;
    for (const r of RUNS) r.classList.toggle('void', !(r === acts && folded.length) && !list.some((el) => r.contains(el) && !fold.has(el)));
    // Свёрнутые и убранные кнопки стоят на месте «»», а без него — у правого края ряда.
    const last = folded.length ? more : list.filter((el) => acts.contains(el) && !fold.has(el)).pop() || acts;
    const host = acts.parentElement.getBoundingClientRect();
    const at = last.getBoundingClientRect();
    const pos = { '--fold-r': `${Math.round(host.right - at.right)}px`, '--fold-y': `${Math.round(at.top + at.height / 2 - host.top)}px` };
    for (const [k, v] of Object.entries(pos)) if (acts.parentElement.style.getPropertyValue(k) !== v) acts.parentElement.style.setProperty(k, v);
    if (folded.length) {
      more.classList.toggle('dot', folded.some((el) => tier(el) === 0));
      const title = `Ещё ${folded.length}`;
      if (more.title !== title) more.title = title;
    }
    // Адресная строка в одну строку с вкладками сама не сжимается (flex: none): ей —
    // что осталось, когда вкладкам оставлен их минимум. Окно уже всех минимумов —
    // ужимаются обе, пропорционально.
    let max = '';
    if (r.tabs && r.omni) {
      const left = r.inner - r.fixed - width();
      max = `${Math.max(0, Math.round(left >= TABS_MIN + r.omni ? left - TABS_MIN : (left * r.omni) / (TABS_MIN + r.omni)))}px`;
    }
    if (omni.style.getPropertyValue('--omni-max') !== max) {
      if (max) omni.style.setProperty('--omni-max', max); else omni.style.removeProperty('--omni-max');
    }
    if (isOpen()) { if (folded.length) { render(); place(); } else close(); }
  }

  // Кнопка, плашка или значок появились, пропали или сменили надпись — посчитать заново
  // до отрисовки (наблюдатель срабатывает раньше кадра): кнопки окна не дёргаются.
  const watch = new MutationObserver(fit);
  for (const r of RUNS) watch.observe(r, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['hidden', 'class', 'disabled', 'aria-pressed', 'title'] });
  // Классы окна: без «Назад/Вперёд», без кнопки ИИ и т. п.
  watch.observe(document.getElementById('app'), { attributes: true, attributeFilter: ['class', 'data-layout', 'data-bar', 'data-bk-size', 'data-bk-btns', 'data-bk-win', 'data-bk-hide', 'data-bk-ow'] });
  // Значки в адресной строке: от них зависит её минимум.
  watch.observe(omni, { subtree: true, attributes: true, attributeFilter: ['hidden'] });
  addEventListener('resize', fit);
  document.fonts?.ready.then(fit);

  // ---------- меню «»» ----------
  const KNOWN = {
    dlBtn: { t: 'Загрузки', k: 'Ctrl+J' },
    extensionsBtn: { t: 'Расширения' },
    netBtn: { t: 'Прокси', check: (el) => el.getAttribute('aria-pressed') === 'true' },
    aiBtn: { t: 'AI Mode', k: 'Ctrl+K', check: (el) => el.classList.contains('on') },
    setBtn: { t: 'Настройки', k: 'Ctrl+,' },
  };
  function picture(el) {
    const img = el.querySelector('img');
    if (img) return `<img src="${ax.esc(img.getAttribute('src'))}" alt="">`;
    const holder = el.matches('[data-i]') ? el : el.querySelector('[data-i]') || el;
    return holder.querySelector('svg')?.outerHTML || '';
  }
  let shownKey = '';
  let sel = -1;
  function render() {
    const html = folded.map((el, i) => {
      const known = KNOWN[el.id];
      const text = known?.t || el.textContent.trim() || el.getAttribute('aria-label') || el.title.split('\n')[0];
      const checkable = !!known?.check;
      const on = checkable && known.check(el);
      // Включено — галочка, иначе сочетание клавиш.
      const tail = on ? `<span class="tm-ok">${icon('check')}</span>` : known?.k ? `<span class="tm-k">${known.k}</span>` : '';
      // Подсказка кнопки — если в ней больше, чем в пункте (состояние прокси, версия обновления).
      const tip = el.title && !el.title.startsWith(text) ? ` title="${ax.esc(el.title)}"` : '';
      // Плашки — отдельно от кнопок.
      const sep = i && tier(folded[i - 1]) === 0 && tier(el) !== 0 ? '<i class="tm-sep" role="separator"></i>' : '';
      return `${sep}<button class="tm-i${tier(el) === 0 ? ' acc' : ''}" data-n="${i}" role="${checkable ? 'menuitemcheckbox' : 'menuitem'}"${checkable ? ` aria-checked="${on}"` : ''}${el.disabled ? ' disabled' : ''}${tip}>`
        + `<span class="tm-ic">${picture(el)}</span><span class="tm-t">${ax.esc(text)}</span>${tail}</button>`;
    }).join('');
    if (html === shownKey) return;
    shownKey = html;
    menu.innerHTML = html;
    highlight();
  }

  const isOpen = () => menu.classList.contains('on');
  // Под «»» (над ним, если панель внизу окна или места внизу нет), по его правому краю;
  // вкладки сбоку — по левому.
  function place() {
    const r = more.getBoundingClientRect();
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const side = ax.layout() === 'side';
    const up = ax.barDown() || r.bottom + 4 + h > innerHeight - 8;
    const x = side ? r.left : r.right - w;
    const left = Math.max(8, Math.min(x, innerWidth - 8 - w));
    menu.classList.toggle('up', up);
    menu.style.transformOrigin = `${up ? 'bottom' : 'top'} ${side ? 'left' : 'right'}`;
    Object.assign(menu.style, { left: `${Math.round(left)}px`, top: `${Math.round(Math.max(8, up ? r.top - 4 - h : r.bottom + 4))}px` });
  }

  // Как у меню вкладки: пока в странице прорезается вырез, на Linux интерфейс может на
  // миг потерять фокус — первые доли секунды такие события меню не закрывают.
  let openedAt = 0;
  const settling = () => performance.now() - openedAt < 400;
  function open() {
    if (!folded.length) return;
    openedAt = performance.now();
    shownKey = '';
    sel = -1;
    render();
    menu.classList.add('on', 'anim');
    setTimeout(() => menu.classList.remove('anim'), ax.ms(400) + 50);
    place();
    more.classList.add('on');
    more.setAttribute('aria-expanded', 'true');
    ax.setOverlay('actm', true);
  }
  function close() {
    if (!isOpen()) return;
    if (menu.contains(document.activeElement)) document.activeElement.blur();
    menu.classList.remove('on');
    more.classList.remove('on');
    more.setAttribute('aria-expanded', 'false');
    ax.setOverlay('actm', false);
  }
  // Пункт меню нажимает саму кнопку: её окошко откроется у «»».
  function run(i) {
    const el = folded[i];
    close();
    if (el && !el.disabled) el.click();
  }

  const enabled = () => Array.from(menu.querySelectorAll('.tm-i:not([disabled])'));
  function highlight() {
    enabled().forEach((b, i) => b.classList.toggle('on', i === sel));
  }

  more.addEventListener('click', () => (isOpen() ? close() : open()));
  // Фокус остаётся, где был (адресная строка не теряет набранное).
  more.addEventListener('mousedown', (e) => e.preventDefault());
  menu.addEventListener('mousedown', (e) => e.preventDefault());
  menu.addEventListener('click', (e) => {
    const b = e.target.closest('.tm-i');
    if (b && !b.disabled) run(+b.dataset.n);
  });
  menu.addEventListener('mousemove', (e) => {
    const b = e.target.closest('.tm-i');
    const i = b ? enabled().indexOf(b) : -1;
    if (i !== sel) { sel = i; highlight(); }
  });
  menu.addEventListener('mouseleave', () => { sel = -1; highlight(); });
  document.addEventListener('mousedown', (e) => {
    if (isOpen() && !e.target.closest('#actm, #moreBtn')) close();
  }, true);
  addEventListener('resize', () => { if (!settling()) close(); });
  addEventListener('blur', () => { if (!settling()) close(); });
  // Клавиатура — как в меню вкладки: стрелки и Enter, Esc закрывает, остальное закрывает
  // меню и делает своё дело.
  document.addEventListener('keydown', (e) => {
    if (!isOpen()) return;
    const stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    const list = enabled();
    if (e.key === 'Escape') { stop(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      stop();
      if (!list.length) return;
      const n = list.length;
      sel = e.key === 'ArrowDown' ? (sel + 1) % n : sel < 0 ? n - 1 : (sel - 1 + n) % n;
      highlight();
    } else if ((e.key === 'Enter' || e.key === ' ') && list[sel]) { stop(); run(+list[sel].dataset.n); }
    else if (e.key === 'Tab') stop();
    else if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) close();
  }, true);

  return { fit, close, isOpen };
}
