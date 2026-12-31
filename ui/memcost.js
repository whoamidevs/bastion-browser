'use strict';
// Сколько оперативной памяти берёт каждая функция: подпись под строками настроек и список в
// «Настройки → Память». Числа — замер на Windows (.github/memory-features, запуск «Память
// функций на Windows»): чистый профиль с одной изменённой настройкой против такого же без
// неё, частная память всех процессов Bastion, медиана шести кругов (у мини-приложения — трёх). «Сейчас» — живое, из
// того же замера, что и диспетчер задач (src/taskman).
function createMemCost(ax, h) {
  const { sheet } = h;
  const $ = (s, r = document) => r.querySelector(s);

  // Меньше этого от случайного разброса не отличить.
  const NOISE = 5;
  const level = (mb) => (mb < NOISE ? 0 : mb < 30 ? 1 : mb < 80 ? 2 : 3);
  const ZERO = 'Память почти не расходует';

  const part = (name) => (v) => (v.parts || []).find((p) => p.part === name)?.memory || 0;
  const wall = (kind) => (A) => A.bgKind === kind;
  // at — строка настроек; mb — сколько добавляет; on — включена ли сейчас (нет — открывают по
  // надобности); live — сколько берёт сейчас, из живого замера; text — подпись строки вместо
  // обычной; free — что написать, когда числа нет. Без name — только подпись, в списке её нет.
  const COSTS = [
    { at: '[data-bkey=live_tabs]', mb: 37, name: 'Фоновая вкладка', note: 'Каждая загруженная, обычный сайт. Тяжёлые берут в несколько раз больше, спящие — ничего',
      text: 'Память: ≈ 37 МБ на каждую вкладку с обычным сайтом, тяжёлые берут в несколько раз больше',
      live: (v) => (v.tabs || []).reduce((n, t) => n + t.memory, 0), nowWord: 'сейчас все' },
    { at: '[data-bkey=web_apps_on]', mb: 110, name: 'Мини-приложение', note: 'Пока открыто или играет в фоне. Простая страница. С большой таблицей вышло 190 МБ',
      text: 'Память: от 110 МБ, пока приложение открыто. Закрытое и уснувшее не занимает ничего', live: part('web_apps') },
    { at: '[data-key=aiWidth]', mb: 76, name: 'Панель ИИ', note: 'Пока открыта. Закрытая выгружается через то же время, что и вкладки', text: 'Память: ≈ 76 МБ, пока панель открыта', live: part('ai') },
    { at: '#torSwitch', mb: 56, name: 'Tor', note: 'Программа Tor и её связь с сетью', on: (A, B) => !!B.tor, live: part('tor') },
    { at: '[data-key=bgKind]', mb: 28, name: 'Живые обои', note: 'Рисованная сцена на новой вкладке', on: wall('live'),
      text: 'Память: живые обои ≈ 14–28 МБ, видео ≈ 13 МБ, галерея ≈ 8 МБ, остальное почти ничего' },
    { at: '[data-key=bgKind]', mb: 13, name: 'Своё видео на фоне', note: 'Короткий ролик, большой займёт больше', on: wall('video') },
    { at: '[data-key=bgKind]', mb: 8, name: 'Фон из галереи', note: 'Новая вкладка и панели окна', on: wall('scene') },
    { at: '[data-key=liveQuality]', mb: 28, text: 'Память: «Экономно» ≈ 17 МБ, «Обычно» ≈ 28 МБ, «Максимум» ≈ 30 МБ' },
    { at: '.lcards', mb: 11, name: 'Вкладки сбоку', note: 'Раскладка с боковой панелью', on: (A) => A.layout === 'side' },
    { at: '[data-bkey=adblock]', mb: 8, name: 'Блокировка рекламы', note: 'Зато сама реклама не загружается и памяти не занимает', on: (A, B) => B.adblock !== false },
    { at: '#pxSwitch', mb: 0, name: 'WARP', note: 'Отдельная программа. Включите, и здесь появится, сколько она берёт', live: part('warp'), free: 'не измерено',
      text: 'Сколько памяти берёт WARP, видно в разделе «Память», когда он включён' },
    { at: '.ext-tabs', mb: 0, name: 'Расширения', note: 'У каждого по-своему. В диспетчере задач это «Фоновые процессы страниц»', free: 'по-разному' },
    { at: '[data-bkey=double_search]', mb: 0, text: 'Сам почти не расходует, но открывает панель ИИ (≈ 76 МБ)' },
    { at: '[data-bkey=sleep_minutes]', mb: 0, text: 'Экономит память: спящая вкладка её не занимает' },
    { at: '[data-bkey=low_memory_sleep]', mb: 0, text: 'Экономит память, когда её мало' },
    { at: '[data-bkey=game_mode]', mb: 0, text: 'Экономит память, пока идёт игра' },
    { at: '[data-bkey=web_apps_sleep]', mb: 0, text: 'Экономит память: уснувшее приложение её не занимает' },
    { at: '[data-bkey=ui_cpu]', mb: 0, text: 'Экономит память' },
  ];

  let last = null;
  let timer = 0;
  const rowOf = (at) => { const el = $(at, sheet); return el?.closest('.srow') || el; };

  // ---------- подписи в строках ----------
  // Текст — в атрибуте: в самой строке по слову «память» находились бы все настройки подряд.
  function put(row, mb, text) {
    const box = $('.sl', row);
    if (!box) return;
    let el = $(':scope > .mc', box);
    if (!el) {
      el = document.createElement('span');
      el.className = 'mc';
      el.innerHTML = '<i></i><i></i><i></i>';
      box.append(el);
    }
    el.dataset.lv = level(mb);
    el.dataset.t = text;
  }
  function mark() {
    sheet.classList.toggle('mc-off', ax.A.memCost === false);
    const done = new Set();
    for (const c of COSTS) {
      const row = rowOf(c.at);
      if (!row || done.has(row)) continue;
      put(row, c.mb, c.text || (c.mb < NOISE ? ZERO : `Память: ≈ ${c.mb} МБ`));
      done.add(row);
    }
    // Остальные переключатели замером от нуля не отличаются.
    for (const t of sheet.querySelectorAll('.srow input.tg')) {
      const row = t.closest('.srow');
      if (!done.has(row) && t.dataset.key !== 'memCost' && !row.closest('[data-sec=extensions]')) put(row, 0, ZERO);
    }
  }

  // ---------- Настройки → Память ----------
  function sectionHtml() {
    return `<h4>Сколько памяти берут функции</h4>
      <div class="card">
        <label class="srow" data-kw="память расход функции оперативка озу подписи показывать сколько ест жрёт мегабайты"><span class="sl"><b>Показывать расход у настроек</b><small>Под каждым переключателем — сколько оперативной памяти займёт функция</small></span><span class="sc"><input type="checkbox" class="tg" data-key="memCost"></span></label>
      </div>
      <div class="card mc-list" id="mcList"></div>
      <div class="note">${icon('cpu')}<span>Замер на Windows без видеокарты: Bastion с функцией и без неё. На вашем компьютере числа могут отличаться. «Сейчас» — настоящий расход в эту минуту. Настройки, которых нет в списке, память почти не расходуют.</span></div>`;
  }
  function renderList() {
    const box = $('#mcList', sheet);
    if (!box) return;
    const items = COSTS.filter((c) => c.name).sort((a, b) => b.mb - a.mb);
    const max = Math.max(1, ...items.map((c) => c.mb));
    const html = items.map((c) => {
      const now = (last && c.live?.(last)) || 0;
      const on = c.on ? c.on(ax.A, ax.B) : null;
      const state = now ? `${c.nowWord || 'сейчас'} ${tkMem(now)}` : on == null ? '' : on ? 'включено' : 'выключено';
      return `<button class="mc-row${on || now ? ' on' : ''}" data-mc="${COSTS.indexOf(c)}"><span class="mc-n"><b>${c.name}</b><small>${c.note}</small></span>
        <span class="mc-s">${state}</span><span class="mc-v" data-lv="${level(c.mb)}"><b>${c.mb ? `≈ ${c.mb} МБ` : c.free}</b>${c.mb ? `<i><i style="width:${(c.mb / max) * 100}%"></i></i>` : ''}</span></button>`;
    }).join('');
    // Перерисовка раз в три секунды сбивала бы фокус с клавиатуры.
    if (box.dataset.html === html) return;
    const focus = box.contains(document.activeElement) ? document.activeElement.dataset.mc : null;
    box.dataset.html = html;
    box.innerHTML = html;
    if (focus) [...box.children].find((b) => b.dataset.mc === focus)?.focus({ preventScroll: true });
  }

  // Живой замер — пока раздел «Память» на экране.
  const visible = () => sheet.classList.contains('on') && !$('.ssec[data-sec=memory]', sheet)?.hidden;
  function watch() {
    clearInterval(timer);
    timer = 0;
    if (!visible()) return;
    const ask = () => {
      if (!visible()) watch();
      else if (document.visibilityState === 'visible') ax.send({ cmd: 'tasks' });
    };
    ask();
    timer = setInterval(ask, 3000);
  }

  function sync() { mark(); renderList(); }
  function onData(v) {
    last = v;
    if (timer) renderList();
  }
  sheet.addEventListener('click', (e) => {
    const c = COSTS[e.target.closest('[data-mc]')?.dataset.mc];
    if (c) h.jump(rowOf(c.at));
  });

  return { sectionHtml, sync, watch, onData };
}
