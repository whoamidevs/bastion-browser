'use strict';
// Интерфейс Bastion. Состояние вкладок приходит из Rust (bastion.recv),
// команды уходят через window.ipc. Здесь только отрисовка и ввод.
(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const root = document.documentElement;
  const app = $('#app');
  // Окно инкогнито (Ctrl+Shift+N): Rust открывает его интерфейс с ?incognito. Вид у окна
  // свой (incognitoLook), значков сайтов, AI Mode и расширений в нём нет.
  const INCOGNITO = new URLSearchParams(location.search).has('incognito');
  root.toggleAttribute('data-incognito', INCOGNITO);
  const NEWTAB = 'bastion://newtab';
  // Вкладка настроек: своего webview нет, пока она активна, интерфейс показывает лист настроек.
  const SETTINGS = 'bastion://settings';
  const isSettings = (t) => !!t && t.url === SETTINGS;
  // Вкладка истории: тоже без webview, страницу рисует ui/history.js.
  const HISTORY = 'bastion://history';
  const isHistory = (t) => !!t && t.url === HISTORY;
  // Диспетчер задач (Shift+Esc): тоже без webview, страницу рисует ui/tasks.js.
  const TASKS = 'bastion://tasks';
  const isTasks = (t) => !!t && t.url === TASKS;
  // Все загрузки: тоже без webview, страницу рисует ui/dlpage.js.
  const DOWNLOADS = 'bastion://downloads';
  const isDownloads = (t) => !!t && t.url === DOWNLOADS;
  // Во вкладке открыта страница сайта, а не служебный экран Bastion.
  const isPage = (t) => !!t && t.url !== NEWTAB && t.url !== SETTINGS && t.url !== HISTORY && t.url !== TASKS && t.url !== DOWNLOADS;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const darkScheme = matchMedia('(prefers-color-scheme: dark)');

  const send = (msg) => {
    if (window.ipc) window.ipc.postMessage(JSON.stringify(msg));
    else console.debug('ipc →', msg);
  };
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clamp = (v, lo, hi, d) => (Number.isFinite(+v) ? Math.min(hi, Math.max(lo, +v)) : d);
  const parseUrl = (u) => { try { return new URL(u); } catch { return null; } };
  // Страница результатов любой поисковой системы (searchQueryOf — в settings.js).
  const searchQ = (u) => (u ? searchQueryOf(u.href, B.search_custom) : null);
  const isDdg = (u) => searchQ(u) != null;

  // ---------- темы ----------
  const PRESETS = {
    graphite: { name: 'Графит', mode: 'dark', hue: 265, tint: 0.012, accent: '#8b9cff', oled: false },
    paper: { name: 'Бумага', mode: 'light', hue: 85, tint: 0.006, accent: '#2f6bff', oled: false },
    moss: { name: 'Мох', mode: 'dark', hue: 155, tint: 0.03, accent: '#7fd1a0', oled: false },
    sand: { name: 'Песок', mode: 'light', hue: 70, tint: 0.035, accent: '#c8553d', oled: false },
    void: { name: 'Пустота', mode: 'dark', hue: 0, tint: 0, accent: '#ffffff', oled: true },
    dusk: { name: 'Сумерки', mode: 'dark', hue: 305, tint: 0.04, accent: '#d7a6ff', oled: false },
    ocean: { name: 'Океан', mode: 'dark', hue: 230, tint: 0.04, accent: '#4cc2ff', oled: false },
    aurora: { name: 'Сияние', mode: 'dark', hue: 190, tint: 0.035, accent: '#5eead4', oled: false },
    ember: { name: 'Угли', mode: 'dark', hue: 35, tint: 0.025, accent: '#ff8a4c', oled: false },
    cherry: { name: 'Вишня', mode: 'dark', hue: 10, tint: 0.045, accent: '#ff7088', oled: false },
    coffee: { name: 'Кофе', mode: 'dark', hue: 65, tint: 0.022, accent: '#dcae7c', oled: false },
    midnight: { name: 'Полночь', mode: 'dark', hue: 275, tint: 0.055, accent: '#f0b429', oled: false },
    neon: { name: 'Неон', mode: 'dark', hue: 145, tint: 0, accent: '#39ff88', oled: true },
    snow: { name: 'Снег', mode: 'light', hue: 0, tint: 0, accent: '#1b1b1f', oled: false },
    mint: { name: 'Мята', mode: 'light', hue: 165, tint: 0.028, accent: '#0b7a55', oled: false },
    sky: { name: 'Небо', mode: 'light', hue: 235, tint: 0.028, accent: '#0a68c0', oled: false },
    lavender: { name: 'Лаванда', mode: 'light', hue: 300, tint: 0.03, accent: '#7646d8', oled: false },
    sakura: { name: 'Сакура', mode: 'light', hue: 0, tint: 0.03, accent: '#c92a62', oled: false },
  };
  const ACCENTS = ['#8b9cff', '#2f6bff', '#7fd1a0', '#c8553d', '#f0b429', '#ff7aa2', '#ffffff'];
  const FONTS = {
    system: '"Segoe UI Variable Text","Segoe UI",system-ui,-apple-system,BlinkMacSystemFont,"SF Pro Text",Roboto,"Helvetica Neue",sans-serif',
    rounded: 'ui-rounded,"Nunito","Varela Round","Segoe UI Variable Text","Segoe UI",system-ui,sans-serif',
    mono: '"JetBrains Mono","Cascadia Code","Cascadia Mono",ui-monospace,"SF Mono",Consolas,monospace',
    serif: '"Iowan Old Style","Charter","Georgia",ui-serif,serif',
  };
  const DEFAULTS = {
    preset: 'graphite', mode: 'dark', hue: 265, tint: 0.012, oled: false, accent: '#8b9cff',
    layout: 'one', barPos: 'top', radius: 10, gap: 6, font: 'system', customFont: '', fontSize: 12.5, speed: 1,
    tabTitles: true, showNav: true, showAiBtn: true, showNetBtn: true, bookmarksBar: true, fullUrl: false, customCss: '', aiWidth: 400, island: true, islandVideo: true, islandPip: true, islandCollapsed: false, islandSide: 'panel', islandCenter: false, islandColor: 'theme',
    // Фон из галереи (ui/backdrops.js) и показывать ли фон за панелями окна.
    bgScene: 'aurora', bgPanels: true,
    // Новая вкладка: где какие виджеты и что в них (ui/widgets.js); null — как всегда.
    ntLayout: null,
    // Фон окна: как в теме, из галереи, свой цвет, градиент или своя картинка (bgImage — метка
    // версии файла wallpaper.jpg в профиле, 0 — картинки нет).
    bgKind: 'theme', bgColor: '#2b2140', bgFrom: '#5b3fd9', bgVia: '#c2477f', bgTo: '#f0a24f', bgAngle: 135, bgImage: 0,
    // Живые обои (ui/live.js): сцена, метка версии своего видео (0 — нет), скорость, плавность
    // (eco, normal, max) и стоять ли им, когда Bastion не активен.
    bgLive: 'aurora', bgVideo: 0, liveSpeed: 1, liveQuality: 'normal', liveIdle: false,
    bgDim: 0.25, bgNewtab: true, glass: 0.5, glassBlur: 18, depth: 0,
    // Свои цвета частей поверх темы; пусто — из темы.
    colTab: '', colOmni: '', colText: '', colIcons: '',
    // Быстрый поиск по Ctrl+Shift+A и история в нём.
    quickSearch: true, quickHistory: true,
    // Подписи «сколько памяти» у настроек (ui/memcost.js).
    memCost: true,
    // Панель (ui/barkit.js): что на ней и в каком порядке; null — как всегда. barOrder и
    // actsOrder — прежний порядок групп: из него собирается панель, пока свою не настроили.
    bar: null, barHide: [], sideOmniLow: false,
    // Обзор вкладок: сочетание ('cse' — Ctrl+Shift+E, 'tick' — Ctrl+`, 'f4'), картинки
    // страниц, размер карточек (s, m, l) и кнопка перед вкладками. Первые три читает и Rust.
    overview: true, overviewKey: 'cse', overviewShots: true, overviewSize: 'm', overviewBtn: true,
    barOrder: ['nav', 'tabs', 'omni', 'acts'], actsOrder: ['dl', 'ext', 'net', 'apps', 'ai', 'set'],
    // Вид панели: размер, вкладки, адресная строка, кнопки, кнопки окна, панель закладок.
    barSize: 'm', tabShape: 'card', tabWidth: 190, omniShape: 'fill', omniWidth: 30, omniAlign: 'center',
    btnShape: 'plain', winLook: 'win', winSide: 'right', bmLook: 'full', bmCenter: false,
    // Мини-приложения (ui/webapps.js): сторона, ширина и что открывали последним.
    webappsSide: 'right', webappsWidth: 400, webappsLast: '',
    // Рабочие пространства (переключатель) и открепляемая боковая панель: sideFree —
    // панель откреплена, sideFold — что от неё остаётся: 'icons' — значки, 'hide' — ничего.
    spaces: true, sideFree: false, sideFold: 'icons',
  };
  const BAR_PARTS = DEFAULTS.barOrder;
  const ACT_PARTS = DEFAULTS.actsOrder;
  const NAV_PARTS = ['back', 'forward', 'reload'];
  // Свой порядок частей: только известные, каждая один раз. Недостающая (новая кнопка
  // в обновлении) встаёт перед той, перед которой стоит по умолчанию.
  const orderOf = (v, all) => {
    const own = Array.isArray(v) ? v.filter((x, i) => all.includes(x) && v.indexOf(x) === i) : [];
    for (const x of [...all].reverse()) {
      if (own.includes(x)) continue;
      const at = own.indexOf(all[all.indexOf(x) + 1]);
      own.splice(at < 0 ? own.length : at, 0, x);
    }
    return own;
  };
  const FAV_COLORS = ['#7F77DD', '#1D9E75', '#D85A30', '#378ADD', '#D4537E', '#BA7517', '#639922', '#534AB7'];

  // ---------- состояние ----------
  // Mac: кнопки окна — родные, а место под них в полосе оставляет `.app.mac` (styles.css).
  const MAC = /^Mac/.test(navigator.platform);
  $('#app').classList.toggle('mac', MAC);
  // Курсор macOS гаснет и загорается плавно: пока пустое поле в фокусе, WebKit перерисовывает
  // окно каждый кадр, а на новой вкладке поле в фокусе всегда. Через REST_MS без мыши и клавиш
  // поле становится «только для чтения»: фокус на месте, курсор стоит. Первое же нажатие
  // возвращает всё до того, как буква дойдёт до поля. Не меньше 15 секунд: эмодзи и диктовка
  // вставляют текст без нажатий, и быстро засыпать полю нельзя.
  function restCaret() {
    const REST_MS = 15000;
    // Только поиск новой вкладки: другим полям потеря фокуса закрывает правку.
    const field = $('#ntInput');
    let rest = null;
    let timer = 0;
    let own = false;
    // Одного `readOnly` мало: курсор WebKit гасит и заводит, только когда поле получает фокус.
    // Фокус уходит и возвращается сразу же, выделение остаётся на месте.
    const refocus = (el) => {
      own = true;
      el.blur();
      el.focus({ preventScroll: true });
      own = false;
    };
    const still = (el) => {
      if (document.activeElement !== el || el.value || el.readOnly || !document.hasFocus()) return;
      rest = el;
      el.readOnly = true;
      el.classList.add('caret-rest');
      refocus(el);
    };
    const wake = () => {
      if (own) return;
      clearTimeout(timer);
      const el = document.activeElement;
      if (rest) {
        const was = rest;
        rest = null;
        was.readOnly = false;
        was.classList.remove('caret-rest');
        if (was === el) refocus(was);
      }
      if (el === field) timer = setTimeout(still, REST_MS, el);
    };
    for (const type of ['keydown', 'pointermove', 'pointerdown', 'focusin', 'focusout', 'input', 'paste']) addEventListener(type, wake, true);
    wake();
  }
  if (MAC) restCaret();
  const S = { tabs: [], groups: [], spaces: [], space: null, active: null, aiOpen: false, aiChat: false, canRestore: false, topSites: null, maximized: false, split: null };
  let A = { ...DEFAULTS };
  // no_sleep_sites: null — настройки ещё не пришли, Rust список не трогает.
  // Почему вкладка спит (sleep::Reason в Rust).
  const SLEPT = { start: 'после запуска её ещё не открывали', timer: 'её давно не открывали', limit: 'фоновых вкладок больше, чем задано в настройках', memory: 'компьютеру не хватало памяти', game: 'запустилась игра', manual: 'вы её усыпили' };
  const asleep = (t) => (SLEPT[t.slept] ? `спит: ${SLEPT[t.slept]}` : 'спит');
  let B = { double_search: true, proxy_mode: 'warp', proxy_custom: '', proxy_bypass: [], warp_ipv6: false, tor_mode: 'auto', tor_bridges: '', tor_stop: false, ai_new_chat: true, ai_google_header: false, newtab_frequent: true, newtab_single: true, restore_tabs: true, start_maximized: false, download_dir: '', sleep_minutes: 5, live_tabs: 3, no_sleep_sites: null, onboarded: true, check_updates: true, offer_updates: true, strip_tracking: true, crash_reports: true, usage_stats: true, adblock: true, adblock_updates: true, adblock_cookies: true, sponsor: true, sponsor_kinds: ['sponsor'], shield: true, shield_recorders: true, shield_allowed: [], shield_counters: true, shield_telemetry: true, shield_beacons: false, shield_gpc: true, shield_cookies: true, shield_traits: true, shield_fonts: false, shield_ip: true, shield_stats: true, shield_replay: false, shield_ignore: [], shield_dot: true, shield_timezone: '', shield_canvas: 'default', shield_audio: null, shield_gpu: 0, shield_cores: 8, shield_memory: 8, shield_screen: '1920x1080', shield_voices: false, shield_device: 'default', shield_language: '', shield_webrtc: false, shield_stay: false, shield_deaf: false, shield_edge: true, shield_window: 'hide', shield_trail: 'trackers', shield_origin: true, shield_prompts: true, shield_forget: false, shield_help: true, search_suggest: true, helper_ai: true, discord: true, discord_show: 'app', discord_text: '', discord_time: true, search_engine: 'duckduckgo', search_custom: '', user_agent: 'default', user_agent_custom: '', referer: 'default', referer_custom: '' };
  let SYS = { installed: false, default_browser: false, chrome_found: false, can_install: false, version: '' };
  let aiReady = false;
  // Мини-приложения (ui/webapps.js): создаются ниже, а снимок и раскладка о них спрашивают.
  let wa = null;
  let prevActive = null;

  const activeTab = () => S.tabs.find((t) => t.id === S.active);
  // Вторая половина разделённого вида на экране (вкладка рядом с активной) или null.
  const sideTab = () => {
    const p = S.split;
    if (!p || (p.left !== S.active && p.right !== S.active)) return null;
    const id = p.left === S.active ? p.right : p.left;
    return S.tabs.find((t) => t.id === id) || null;
  };

  // ---------- разделённый вид (src/tabs/split.rs) ----------
  // Две вкладки рядом. Места половин — по той же формуле, что у Rust (`split::panes`):
  // область страницы без промежутка делится по доле левой, каждой — не уже SV.min.
  const SV = { gap: 8, frame: 2, min: 220 };
  // Доля, пока тянут разделитель (до того, как Rust пришлёт новое состояние).
  let svDrag = null;
  function svLeft(width, ratio) {
    const room = Math.max(0, width - SV.gap);
    if (room < 2 * SV.min) return Math.round(room / 2);
    const r = Number.isFinite(ratio) ? Math.min(0.9, Math.max(0.1, ratio)) : 0.5;
    return Math.min(room - SV.min, Math.max(SV.min, Math.round(room * r)));
  }
  // Половины от левого края области страницы: { left, right } — x и ширина вместе
  // с рамкой, l и r — их вкладки. null — страница одна.
  function svPanes() {
    const p = S.split;
    if (!p || !sideTab()) return null;
    const w = Math.round($('#content').getBoundingClientRect().width);
    const left = svLeft(w, svDrag ?? p.ratio);
    return { left: { x: 0, w: left }, right: { x: left + SV.gap, w: Math.max(0, w - SV.gap - left) }, l: p.left, r: p.right };
  }
  // Где страница активной вкладки (CSS px окна): вся область, в разделённом виде — её половина.
  function pageRect() {
    const c = $('#content').getBoundingClientRect();
    const p = svPanes();
    if (!p) return c;
    const pane = S.active === p.l ? p.left : p.right;
    return new DOMRect(c.left + pane.x + SV.frame, c.top + SV.frame, Math.max(0, pane.w - 2 * SV.frame), Math.max(0, c.height - 2 * SV.frame));
  }

  // Рабочие пространства (src/tabs/mod.rs): в полосе — только вкладки открытого.
  // Выключены в настройках — все вкладки окна вместе.
  const spacesOn = () => A.spaces !== false;
  const inSpace = (t) => !spacesOn() || S.space == null || t.space === S.space;
  // Группа видна, если её вкладки — в открытом пространстве (группа целиком в одном).
  const groupShown = (g) => S.tabs.some((t) => t.group === g.id && inSpace(t));
  const speed = () => (reduceMotion.matches ? 0 : clamp(A.speed, 0, 3, 1));
  const ms = (n) => Math.round(n * speed());

  // Пока поверх контента что-то открыто (подсказки, загрузки, приветствие),
  // нативные webview страниц прячутся — иначе они перекрыли бы интерфейс.
  // На их месте остаётся снимок страницы (ui/snapshot.js).
  const snap = createSnapshot({
    send,
    // Что сейчас закрыто нативными webview: id вкладки со страницей, вторая половина
    // разделённого вида (side, split — она на экране) и панель ИИ.
    native() {
      const t = activeTab();
      const s = sideTab();
      const live = (x) => isPage(x) && !x.sleeping && !x.waking;
      return { page: live(t) ? t.id : null, side: live(s) ? s.id : null, split: !!s, ai: S.aiOpen && aiReady && !isSettings(t), webapp: !!wa?.body() };
    },
  });
  // Подсказки адресной строки, меню вкладок, панели и закладок, список загрузок, обновление и быстрый поиск
  // страницу не прячут: Rust прорезает в ней вырез ровно по окну (popup_holes),
  // и вокруг она живая — видео не замирает на снимке, а звук не идёт отдельно от
  // картинки. Эти окна сами закрываются, когда фокус уходит в страницу. Вопрос сайта
  // (pmp) — так же, но ждёт ответа: магазины и новости спрашивают про место и уведомления
  // прямо при загрузке, и страница не должна из-за этого стоять. Остальные окна
  // закрываются только щелчком по интерфейсу, и под ними по-прежнему снимок: щелчок по
  // нему и закрывает окно.
  // Открепленная боковая панель, выехавшая поверх страницы (side), — так же: страница
  // под ней живая, вырез идёт за панелью, пока она выезжает и уезжает.
  const LIVE = { sug: '#sug', tabm: '#tabm', bmm: '#bmm', actm: '#actm', dl: '#dlp', upd: '#upp', qs: '#qs', bk: '#bkp', side: '#side', hlp: '#hlp', pmp: '#pmp' };
  const holes = (() => {
    const open = new Set();
    let last = '';
    let raf = 0;
    const watch = () => { if (open.size && !raf) raf = requestAnimationFrame(flush); };
    // Список подсказок меняет высоту на каждую букву, меню — место и содержимое.
    const sized = new ResizeObserver(watch);
    const moved = new MutationObserver(watch);
    function rect(reason) {
      const el = $(LIVE[reason]);
      if (reason === 'side') {
        if (!sideOver()) return null;
        const b = el.getBoundingClientRect();
        const r = Math.min(64, Math.max(0, parseFloat(getComputedStyle(el).borderTopRightRadius) || 0));
        const [x, y, w, h] = [Math.floor(b.left), Math.floor(b.top), Math.ceil(b.width), Math.ceil(b.height)];
        // Двумя вырезами: левая часть — без скруглений (там край страницы, и уголок
        // страницы не выглядывал бы из-под скругления панели), правая — со скруглениями панели.
        return [{ x, y, w: Math.max(0, w - r), h, radius: 0 }, { x: x + Math.max(0, w - 2 * r), y, w: Math.min(w, 2 * r), h, radius: r }];
      }
      if (!el?.classList.contains('on')) return null;
      // offset* — место без transform: окно может ещё доезжать анимацией появления.
      const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0;
      return { x: el.offsetLeft, y: el.offsetTop, w: el.offsetWidth, h: el.offsetHeight, radius: Math.min(64, Math.max(0, radius)) };
    }
    function flush() {
      cancelAnimationFrame(raf);
      raf = 0;
      const list = [...open].flatMap((r) => [].concat(rect(r) || [])).filter((r) => r.w > 0 && r.h > 0);
      const key = JSON.stringify(list);
      if (key !== last) { last = key; send({ cmd: 'popup_holes', holes: list }); }
    }
    function set(reason, on) {
      const el = $(LIVE[reason]);
      if (on) {
        open.add(reason);
        if (el) { sized.observe(el); moved.observe(el, { attributes: true, attributeFilter: ['style', 'class'] }); }
        watch();
        return;
      }
      open.delete(reason);
      if (el) sized.unobserve(el);
      // MutationObserver не умеет забыть один элемент — наблюдаем заново оставшиеся.
      moved.disconnect();
      for (const r of open) { const e = $(LIVE[r]); if (e) moved.observe(e, { attributes: true, attributeFilter: ['style', 'class'] }); }
      // Закрылось — страница сразу на месте, не ждём кадра.
      flush();
    }
    addEventListener('resize', watch);
    return { set };
  })();

  const overlayReasons = new Set();
  // Окна, под которыми страница спрятана (не LIVE).
  const covering = () => [...overlayReasons].some((r) => !LIVE[r]);
  function setOverlay(reason, on) {
    // Окошко масштаба уступает место любому окну поверх страницы.
    if (on) zm.close();
    // Обзор вкладок непрозрачный: живые обои под ним стоят.
    if (reason === 'ovw') Live.cover(on);
    if (LIVE[reason]) {
      if (on) overlayReasons.add(reason); else overlayReasons.delete(reason);
      holes.set(reason, on);
      return;
    }
    const before = covering();
    if (on) overlayReasons.add(reason); else overlayReasons.delete(reason);
    const after = covering();
    if (on) snap.opening(reason, !before);
    if (before !== after) send({ cmd: 'overlay', open: after });
    if (!on) snap.closing(reason, !after);
  }

  // ---------- масштаб страницы (ui/zoom.js) ----------
  const zm = createZoom({
    send, speed,
    // Открыта страница с живым webview: только её масштаб и меняется.
    isPage: () => { const t = activeTab(); return isPage(t) && !t.sleeping; },
    // Место страницы: правее неё — панель ИИ (тоже нативный webview) или край окна.
    page: () => pageRect(),
    // Дыра в странице одна: окошко щита рекламы уступает её окошку масштаба.
    opening: () => { ab.close(); wp.close(); },
  });

  // ---------- загрузки (ui/downloads.js) ----------
  // openDownloads объявлена ниже через function: к первому клику она уже есть.
  const dl = createDownloads({ esc, send, ms, speed, setOverlay, openPage: () => openDownloads() });

  // ---------- островок (ui/island.js) ----------
  // favHtml объявлена ниже (function), к первому вызову она уже есть.
  const isl = createIsland({ esc, send, ms, setOverlay, favHtml: (u) => favHtml(u), tabs: () => S.tabs, active: () => S.active, layout: () => A.layout, center: () => A.islandCenter === true, collapse: (on) => setA('islandCollapsed', !!on), toHex: (css) => toHex(css) });

  // ---------- обновления (ui/update.js) ----------
  const upd = createUpdate({ esc, send, ms, speed, setOverlay, blocked: () => overlayReasons.size > 0, copyText: (t) => copyText(t), toast: (t) => toast(t), onChange: () => panels.sync() });

  // ---------- ответы разработчика (ui/answers.js) ----------
  // openSettings и panels объявлены ниже: к первому клику они уже есть.
  const ans = createAnswers({
    esc, send, ms, speed, setOverlay, toast: (t) => toast(t), onChange: () => panels.sync(),
    update: () => upd.state(),
    openUpdate() { dl.close(); upd.open(); },
    writeAgain() { panels.bugSoon(); openSettings('system'); },
  });

  // ---------- приглашение бывшим бета-тестерам (ui/betainvite.js) ----------
  const biv = createBetaInvite({ esc, send, ms, speed, setOverlay, copyText: (t) => copyText(t), toast: (t) => toast(t), blocked: () => overlayReasons.has('onb') });

  // ---------- перевод страниц (ui/translate.js) ----------
  const tr = createTranslate({ esc, send, speed, setOverlay, toast: (t) => toast(t) });

  // ---------- меню вкладки (ui/tabmenu.js) ----------
  const tm = createTabMenu({
    send, ms, esc, setOverlay, NEWTAB, tabs: () => S.tabs, canRestore: () => S.canRestore, volume: () => SYS.platform !== 'linux',
    active: () => S.active,
    // Группы — только открытого пространства: в группу другого вкладку не поставить.
    groups: () => S.groups.filter(groupShown),
    // Рабочие пространства окна; выключены в настройках — их пунктов нет.
    spaces: () => (spacesOn() ? S.spaces : null),
    // Меню панели: перенести её к другому краю окна или открыть раскладку.
    barDown: () => barDown(),
    barSide: () => A.layout === 'side',
    barTune: !INCOGNITO,
    bar(what) {
      if (what === 'tune') { bk.open(); return; }
      if (what === 'move') setA('barPos', barDown() ? 'top' : 'bottom');
      else if (what === 'layout') openSettings('layout');
      else if (what === 'tasks') send({ cmd: 'open_tasks' });
      else if (what === 'space') send({ cmd: 'new_space' });
    },
  });
  // ---------- панель закладок (ui/bookmarks.js) ----------
  // favHtml и toast объявлены ниже через function: к первому вызову они уже есть.
  const bm = createBookmarks({
    esc, send, ms, setOverlay, barDown: () => barDown(), favHtml: (u) => favHtml(u), toast: (t) => toast(t), copyText: (t) => copyText(t),
    // Панель появилась или пропала: страница под ней сдвигается.
    onToggle: () => queueLayout(),
    setShown: (on) => setBookmarksBar(on),
  });
  function setBookmarksBar(on) {
    setA('bookmarksBar', !!on);
    if (on && !bm.count()) toast('Закладок пока нет: добавьте страницу звёздочкой (Ctrl+D)');
    else toast(on ? 'Панель закладок показана' : 'Панель закладок скрыта — вернуть: Ctrl+Shift+B');
  }
  // ---------- узкое окно: кнопки справа, которым не хватило места, — в «»» (ui/barfit.js) ----------
  const bf = createBarFit({ esc, ms, setOverlay, barDown: () => barDown(), layout: () => A.layout });
  // ---------- настройка панели (ui/barkit.js) ----------
  const bk = createBarKit({
    esc, ms, setOverlay, barDown: () => barDown(), toast: (t) => toast(t), icon,
    get A() { return A; },
    DEFAULTS, list: () => barList(), setList: (list) => setBar(list), derived: () => barDerived(DEFAULTS),
    act: (action) => hotkey(action), system: () => SYS, activeTab: () => activeTab(), copyText: (t) => copyText(t),
    reveal: () => revealSide(), changed() { applyAppearance(); saveSettings(); },
  });
  // ---------- ссылки на приложения (ui/applink.js) ----------
  const xap = createAppLink({ esc, send, setOverlay });
  // ---------- разрешения сайтов (ui/permissions.js) ----------
  // Функции ниже объявлены через function: к первому вызову они уже есть.
  const pm = createPermissions({ esc, send, setOverlay, isPage, whenVisible: (cb) => snap.whenVisible(cb), toast: (t) => toast(t), activeTab: () => activeTab(), favHtml: (u) => favHtml(u), openSettings: (s) => openSettings(s) });
  // ---------- локальный менеджер паролей (ui/passwords.js) ----------
  const pw = createPasswords({ esc, send, setOverlay, whenVisible: (cb) => snap.whenVisible(cb), overlayOpen: () => overlayReasons.size > 0, copyText: (t) => copyText(t), toast: (t) => toast(t), activeTab: () => activeTab(), isPage, favHtml: (u) => favHtml(u), openSettings: (s) => openSettings(s) });
  // ---------- защита от слежки (ui/shield.js) ----------
  const sh = createShield({ esc, send, get B() { return B; }, saveSettings: () => saveSettings(), refresh: () => panels.sync(), windows: () => SYS.platform === 'windows', mac: () => SYS.platform === 'macos' });
  // ---------- блокировка рекламы (ui/adblock.js) ----------
  const ab = createAdblock({ esc, send, shield: sh, get B() { return B; }, saveSettings: () => saveSettings(), refresh: () => panels.sync(), isPage, activeTab: () => activeTab(), tabs: () => S.tabs, openSettings: (s) => openSettings(s), closeZoom: () => { zm.close(); wp.close(); }, help: () => hp.ask() });
  // Сайт не открылся или сломался: что сделать (ui/trouble.js).
  const hp = createTrouble({ esc, send, setOverlay, get B() { return B; }, isPage, activeTab: () => activeTab() });

  // ---------- прокси WARP (ui/warp.js) ----------
  const wp = createWarp({
    esc, send, closeOthers: () => { zm.close(); ab.close(); }, openSettings: (s) => openSettings(s),
    copyText: (t) => copyText(t), toast: (t) => toast(t),
    report: () => { panels.bugSoon(); openSettings('system'); },
    btnKept: () => A.netBtnKept === true, keepBtn: (on) => keepNetBtn(on), system: () => SYS,
  });
  // Выключили WARP щитом — щит остаётся на панели, чтобы им же включить WARP снова;
  // выключили в «Настройки → Tor, WARP и прокси» — прячется (#42, #104). Сохраняем сразу:
  // другие окна узнают об этом раньше, чем о выключенном WARP, и их щит не мигнёт.
  function keepNetBtn(on) {
    if ((A.netBtnKept === true) === on) return;
    A.netBtnKept = on;
    saveSettings(true);
    wp.sync();
  }

  // ---------- иконки и фавиконки ----------
  const fillIcons = (scope = document) => $$('[data-i]', scope).forEach((el) => { el.innerHTML = icon(el.dataset.i); });

  function favHtml(url) {
    const u = parseUrl(url);
    if (url === SETTINGS) return `<span class="fav set">${icon('sliders')}</span>`;
    if (url === HISTORY) return `<span class="fav set">${icon('clock')}</span>`;
    if (url === TASKS) return `<span class="fav set">${icon('cpu')}</span>`;
    if (url === DOWNLOADS) return `<span class="fav set">${icon('download')}</span>`;
    if (!u || url === NEWTAB) return `<span class="fav" style="--f:var(--s3)">${icon('spark')}</span>`;
    const host = u.hostname.replace(/^www\./, '');
    let h = 0;
    for (const ch of host) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const letter = esc((host[0] || '?').toUpperCase());
    // Значок сайта интерфейс кэширует в своём профиле на диске: в окне инкогнито — только буква.
    const img = /^https?:$/.test(u.protocol) && !INCOGNITO ? `<img class="fi" alt="" src="${esc(u.origin)}/favicon.ico">` : '';
    return `<span class="fav" style="--f:${FAV_COLORS[h % FAV_COLORS.length]}"><b>${letter}</b>${img}</span>`;
  }
  document.addEventListener('load', (e) => { if (e.target.matches?.('img.fi')) e.target.parentElement.classList.add('ok'); }, true);
  document.addEventListener('error', (e) => { if (e.target.matches?.('img.fi')) e.target.remove(); }, true);

  // ---------- раскладка ----------
  // Панель (вкладки и адресная строка) у нижнего края окна — для одной и двух строк.
  function barDown() { return A.layout !== 'side' && A.barPos === 'bottom'; }
  // Что на панели, по порядку. Пока панель не настраивали — из прежних «Порядка» и
  // выключателей кнопок (`from` — чьи настройки).
  function barDerived(from = A) {
    const acts = orderOf(from.actsOrder, ACT_PARTS).filter((x) => (x !== 'ai' || from.showAiBtn !== false) && (x !== 'net' || from.showNetBtn !== false));
    const part = { nav: from.showNav === false ? [] : NAV_PARTS, tabs: ['tabs'], omni: ['omni'], acts };
    return orderOf(from.barOrder, BAR_PARTS).flatMap((p) => part[p]);
  }
  const barList = () => (Array.isArray(A.bar) ? bk.clean(A.bar) : barDerived());
  // Прежние выключатели «Кнопки навигации», «Кнопка ИИ» и «Кнопка прокси» — та же панель.
  const BAR_SHOW = { showNav: NAV_PARTS, showAiBtn: ['ai'], showNetBtn: ['net'] };
  function syncBarShow() {
    if (!Array.isArray(A.bar)) return;
    for (const [k, ids] of Object.entries(BAR_SHOW)) A[k] = ids.some((id) => A.bar.includes(id));
  }
  function setBar(list) {
    A.bar = list && bk.clean(list);
    syncBarShow();
  }
  function showOnBar(key) {
    if (!Array.isArray(A.bar)) return;
    const ids = BAR_SHOW[key];
    const rest = A.bar.filter((x) => !ids.includes(x));
    if (A[key]) {
      const at = rest.indexOf('set');
      rest.splice(key === 'showNav' ? 0 : at < 0 ? rest.length : at, 0, ...ids);
    }
    A.bar = rest;
  }
  let placed = '';
  function place() {
    const l = A.layout;
    app.dataset.layout = l;
    app.dataset.bar = A.barPos === 'bottom' ? 'bottom' : 'top';
    placeSide();
    const list = barList();
    const low = A.sideOmniLow === true || (!A.bar && orderOf(A.barOrder, BAR_PARTS).join() !== BAR_PARTS.join());
    const key = `${l}|${list}|${low}`;
    if (key === placed) { bf.fit(); queueLayout(); return; }
    placed = key;
    const [nav, mid, tabs, omni, actsEl, wc, grow] = ['#nav', '#mid', '#tabs', '#omni', '#acts', '#wc', '#growA'].map((s) => $(s));
    const [pin, spaces, head] = ['#sidePin', '#spaces', '#spHead'].map((s) => $(s));
    // Панель — список (ui/barkit.js): вкладки и адресная строка делят его на три ряда кнопок —
    // до них (#nav), между ними (#mid) и после (#acts). Кнопки окна — всегда с краю.
    const big = (id) => (id === 'tabs' && l !== 'two') || id === 'omni';
    const runs = [[], [], []];
    const bigs = [];
    for (const id of list) {
      if (big(id)) bigs.push(id === 'tabs' ? tabs : omni);
      else if (id !== 'tabs') runs[l === 'two' && bigs.length ? 2 : bigs.length].push(id);
    }
    if (l === 'side') {
      // Сбоку: до трёх первых кнопок — наверху рядом с кнопками окна, остальные — внизу панели.
      const top = runs[0].splice(0, 3);
      runs[2] = [...runs[0], ...runs[1], ...runs[2]];
      runs[0] = top;
      runs[1] = [];
    }
    if (l === 'two') {
      $('#row1').append(tabs, wc);
      $('#row2').append(nav, omni, actsEl);
      $('#parts').append(grow, mid);
      $('#row2').after($('#bmbar'));
    } else if (l === 'side') {
      $('#sideTop').append(pin, nav, grow, wc);
      $('#parts').append(mid);
      // Сбоку адресная строка над вкладками, а кто перенёс её вниз — под ними.
      const before = tabs.parentNode === $('#side') ? tabs.previousElementSibling : null;
      const slot = before === head ? head.previousElementSibling : before;
      $('#side').append(...(low ? [tabs, omni, actsEl] : [omni, tabs, actsEl]));
      // Место островка (ui/island.js) — прямо над вкладками, где бы они теперь ни стояли.
      if (slot && slot !== omni && slot !== actsEl && slot.id !== 'sideTop') $('#side').insertBefore(slot, tabs);
      // Название открытого пространства — над его вкладками, переключатель — внизу панели.
      tabs.before(head);
      $('#side').append(spaces);
      // Вкладки сбоку: панель закладок — над страницей, а не над всем окном.
      $('#main').prepend($('#bmbar'));
    } else {
      $('#row1').append(nav, bigs[0], mid, bigs[1], actsEl, wc);
      $('#parts').append(grow);
      $('#row2').after($('#bmbar'));
    }
    if (l !== 'side') {
      // Сверху переключатель пространств — сразу перед вкладками (виден, когда их больше одного).
      tabs.before(spaces);
      $('#parts').append(pin, head);
    }
    bk.dress(runs);
    // «Обновить», ответы и установка расширения — всегда первыми в правом ряду, «»» — то, что
    // не влезло в узкое окно, — всегда последней.
    actsEl.prepend(...['#bivBtn', '#ansBtn', '#updBtn', '#chromeExtensionInstall'].map((s) => $(s)));
    actsEl.append($('#moreBtn'));
    bf.fit();
    queueLayout();
  }

  let layoutQueued = false;
  let lastLayout = '';
  function queueLayout() {
    if (layoutQueued) return;
    layoutQueued = true;
    requestAnimationFrame(() => {
      layoutQueued = false;
      const rect = (el) => {
        const b = el.getBoundingClientRect();
        return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) };
      };
      if (plTab !== null) placeLoader();
      const msg = { cmd: 'layout', content: rect($('#content')), ai: S.aiOpen && aiReady ? rect($('#aiBody')) : null, webapp: wa.body() ? rect(wa.body()) : null };
      const key = JSON.stringify(msg);
      if (key !== lastLayout) { lastLayout = key; send(msg); }
    });
  }
  const ro = new ResizeObserver(() => { queueLayout(); renderSplit(); });
  ro.observe($('#content'));
  ro.observe($('#aiBody'));
  ro.observe($('#waBody'));
  addEventListener('resize', () => { queueLayout(); if ($('#sug').classList.contains('on')) positionSug(); });

  // ---------- внешний вид ----------
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const cx = canvas.getContext('2d', { willReadFrequently: true });
  const probe = document.createElement('i');
  probe.style.cssText = 'position:absolute;width:0;height:0;visibility:hidden';
  document.body.append(probe);
  function toHex(css) {
    cx.clearRect(0, 0, 1, 1);
    cx.fillStyle = '#000';
    cx.fillStyle = css;
    cx.fillRect(0, 0, 1, 1);
    const [r, g, b] = cx.getImageData(0, 0, 1, 1).data;
    return '#' + [r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('');
  }
  let lastColors = '';
  function sendThemeColors() {
    // Окно инкогнито своего цвета: тему для страниц и других окон задают обычные окна.
    if (INCOGNITO) return;
    requestAnimationFrame(() => {
      probe.style.color = 'var(--bg)';
      const win = toHex(getComputedStyle(probe).color);
      probe.style.color = 'var(--pg)';
      const page = toHex(getComputedStyle(probe).color);
      // Сайты получают тему Bastion (prefers-color-scheme); «Авто» — как в системе.
      const scheme = A.mode === 'system' ? 'auto' : root.dataset.mode;
      const key = win + page + scheme;
      if (key !== lastColors) { lastColors = key; send({ cmd: 'theme_colors', window: win, page, scheme }); }
    });
  }
  const hex = (v, d) => (/^#[0-9a-f]{6}$/i.test(v) ? v : d);
  function fgFor(c) {
    const n = parseInt(c.slice(1), 16);
    return 0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255) > 150 ? '#0b0b10' : '#ffffff';
  }

  // ---------- фон окна, стекло, объём, свои цвета частей ----------
  // Фон (цвет, градиент или картинка) лежит слоем .wall под всем интерфейсом: панели —
  // это он же, размытый и прикрытый цветом темы (--veil), а на новой вкладке он чистый.
  // Страница сайта — свой webview поверх интерфейса: её всё это не касается.
  function applyLook(st) {
    const kind = ['scene', 'color', 'gradient', 'image', 'live', 'video'].includes(A.bgKind) ? A.bgKind : 'theme';
    const live = kind === 'live' || (kind === 'video' && +A.bgVideo > 0);
    let wall = '';
    if (kind === 'scene') {
      wall = Backdrops.css(A.bgScene);
    } else if (kind === 'color') {
      const c = hex(A.bgColor, DEFAULTS.bgColor);
      wall = `linear-gradient(${c},${c})`;
    } else if (kind === 'gradient') {
      const stops = [A.bgFrom, A.bgVia, A.bgTo].map((c) => hex(c, '')).filter(Boolean);
      if (stops.length === 1) stops.push(stops[0]);
      if (stops.length) wall = `linear-gradient(${Math.round(clamp(A.bgAngle, 0, 360, 135))}deg,${stops.join(',')})`;
    } else if (kind === 'image' && +A.bgImage > 0) {
      wall = `url("wallpaper.jpg?v=${Math.round(+A.bgImage)}")`;
    } else if (live) {
      // Под живыми обоями и за панелями — их снимок.
      wall = Live.css(A);
    }
    Live.apply(A, live && !INCOGNITO ? kind : '');
    const onNt = !!wall && A.bgNewtab !== false;
    root.toggleAttribute('data-wall', !!wall && A.bgPanels !== false);
    root.toggleAttribute('data-wall-nt', onNt);
    // Светлый фон в тёмной теме (и наоборот): цвета новой вкладки — под фон, а не под тему.
    const tone = !onNt ? '' : kind === 'scene' ? Backdrops.tone(A.bgScene) : live ? Live.tone(A) : '';
    if (tone && tone !== root.dataset.mode) root.dataset.ntTone = tone; else delete root.dataset.ntTone;
    if (wall) st.setProperty('--wall', wall); else st.removeProperty('--wall');
    const dim = clamp(A.bgDim, 0, 0.9, 0.25);
    const glass = clamp(A.glass, 0, 1, 0.5);
    st.setProperty('--wall-dim', dim);
    st.setProperty('--veil', (1 - glass * (1 - dim)).toFixed(3));
    st.setProperty('--glass', glass);
    st.setProperty('--glass-blur', clamp(A.glassBlur, 0, 40, 18) + 'px');
    st.setProperty('--dp', clamp(A.depth, 0, 1, 0));
    // Свой цвет вкладки и адресной строки — текст на них чёрный или белый, чтобы читался.
    const part = (name, attr, v) => {
      const c = hex(v, '');
      root.toggleAttribute(attr, !!c);
      if (c) { st.setProperty(name, c); st.setProperty(name + '-fg', fgFor(c)); } else { st.removeProperty(name); st.removeProperty(name + '-fg'); }
    };
    part('--tab-on', 'data-col-tab', A.colTab);
    part('--omni-bg', 'data-col-omni', A.colOmni);
    const icons = hex(A.colIcons, '');
    if (icons) st.setProperty('--ic', icons); else st.removeProperty('--ic');
    const text = hex(A.colText, '');
    for (const [k, mix] of [['--t1', 100], ['--t2', 72], ['--t3', 52]]) {
      if (!text) st.removeProperty(k);
      else st.setProperty(k, mix === 100 ? text : `color-mix(in oklab,${text} ${mix}%,var(--bg))`);
    }
  }

  // ---------- свой CSS ----------
  // Свой CSS действует на сам интерфейс, где есть адреса плиток и заголовки вкладок.
  // Картинка по селектору атрибута (`.tab[title^="Банк"] { background: url(https://…) }`)
  // выдала бы их чужому серверу, поэтому всё, что может что-то загрузить, вырезаем:
  // url() (кроме data:), image-set, cross-fade, src(), @import, @font-face и т. п.
  const CSS_LOADS = /(?<![\w-])(?:-[a-z]+-)?(?:url|src|image|image-set|cross-fade|element|paint)\(/g;
  // Экранирование (`\75rl(`) для разбора CSS — те же буквы: раскрываем его до проверки.
  function cssPlain(s) {
    return String(s).replace(/\\(?:([0-9a-f]{1,6})[ \t\r\n\f]?|([\s\S]))/gi, (_, hex, ch) => {
      if (!hex) return /[\r\n\f]/.test(ch) ? '' : ch;
      const n = parseInt(hex, 16);
      return n > 0 && n <= 0x10ffff && (n < 0xd800 || n > 0xdfff) ? String.fromCodePoint(n) : '�';
    }).toLowerCase();
  }
  function cssLoads(text) {
    const s = cssPlain(text);
    if (/@import|@font-face|@namespace/.test(s)) return true;
    for (const m of s.matchAll(CSS_LOADS)) {
      // url(data:…) ничего не загружает.
      if (m[0] === 'url(' && /^\s*["']?\s*data:/.test(s.slice(m.index + m[0].length))) continue;
      return true;
    }
    return false;
  }
  // Убирает из правил всё, что может что-то загрузить. true — что-то убрано.
  function cleanRules(owner) {
    let cut = false;
    const rules = owner.cssRules;
    for (let i = rules.length - 1; i >= 0; i--) {
      const r = rules[i];
      if (r instanceof CSSImportRule || r instanceof CSSFontFaceRule || r.constructor.name === 'CSSNamespaceRule') {
        owner.deleteRule(i);
        cut = true;
        continue;
      }
      if (r.style) {
        for (const name of [...r.style]) {
          if (cssLoads(r.style.getPropertyValue(name))) { r.style.removeProperty(name); cut = true; }
        }
      }
      if (r.cssRules) cut = cleanRules(r) || cut;
      else if (!r.style && cssLoads(r.cssText)) { owner.deleteRule(i); cut = true; }
    }
    return cut;
  }
  let cssCut = false;
  // Разбираем CSS браузером и применяем уже очищенный разбор, без повторного чтения текста.
  // Разобрать не вышло (старый движок) — применяем как есть, только если он ничего не грузит.
  function applyUserCss(text) {
    const css = typeof text === 'string' ? text : '';
    const style = $('#userCss');
    const adopt = 'adoptedStyleSheets' in document;
    let sheet = null;
    cssCut = false;
    if (css.trim() && adopt && typeof CSSStyleSheet === 'function') {
      try {
        sheet = new CSSStyleSheet();
        sheet.replaceSync(css);
        cssCut = cleanRules(sheet);
      } catch { sheet = null; cssCut = false; }
    }
    if (sheet) {
      style.textContent = '';
      document.adoptedStyleSheets = [sheet];
      return;
    }
    if (adopt) document.adoptedStyleSheets = [];
    cssCut = cssLoads(css);
    style.textContent = cssCut ? '' : css;
  }

  // Видео из чёлки — Windows и Linux, «Видео в окне» — только Windows (в WebKitGTK нет
  // «картинки в картинке»). Снимка страницы под окнами на Linux нет (src/tabs/snapshot.rs):
  // там раскрытый островок не заходит на страницу (`overPage`), иначе она спряталась бы до
  // серого фона; видео из чёлки — сама вкладка поверх страницы, ему снимок не нужен.
  function configureIsland() {
    const win = SYS.platform === 'windows';
    const video = win || SYS.platform === 'linux';
    // Откреплённая боковая панель большую часть времени свёрнута: островок — над страницей.
    const side = freeSide() ? 'top' : A.islandSide;
    root.dataset.isl = A.islandColor === 'black' ? 'black' : 'theme';
    isl.configure({ enabled: A.island !== false, video: video && A.islandVideo !== false, pip: win && A.islandPip !== false, collapsed: !!A.islandCollapsed, side, down: barDown(), overPage: SYS.platform !== 'linux' });
  }
  function applyAppearance() {
    const mode =A.mode === 'system' ? (darkScheme.matches ? 'dark' : 'light') : (A.mode === 'light' ? 'light' : 'dark');
    root.dataset.mode = mode;
    root.dataset.oled = String(!!A.oled && mode === 'dark');
    const st = root.style;
    const accent = hex(A.accent, DEFAULTS.accent);
    st.setProperty('--h', clamp(A.hue, 0, 360, 265));
    st.setProperty('--c', clamp(A.tint, 0, 0.1, 0.012));
    st.setProperty('--acc', accent);
    st.setProperty('--acc-fg', fgFor(accent));
    st.setProperty('--r', clamp(A.radius, 0, 24, 10) + 'px');
    st.setProperty('--gap', clamp(A.gap, 0, 24, 6) + 'px');
    st.setProperty('--fs', clamp(A.fontSize, 10, 18, 12.5) + 'px');
    st.setProperty('--k', speed());
    st.setProperty('--ai-w', clamp(A.aiWidth, 280, 2000, 400) + 'px');
    const custom = String(A.customFont || '').replace(/["\\;{}<>]/g, '').trim();
    st.setProperty('--font', A.font === 'custom' && custom ? `"${custom}",${FONTS.system}` : (FONTS[A.font] || FONTS.system));
    applyLook(st);
    if (INCOGNITO) incognitoLook(st);
    bk.look();
    app.classList.toggle('tab-icons', !A.tabTitles);
    syncOvBtn();
    bm.configure(A.bookmarksBar !== false);
    applyUserCss(A.customCss);
    renderDs();
    place();
    wa.configure();
    configureIsland();
    dl.reposition();
    upd.reposition();
    ans.reposition();
    biv.reposition();
    renderOmni();
    panels.sync();
    bk.sync();
    newtab.onLook();
    sendThemeColors();
  }
  darkScheme.addEventListener('change', () => { if (A.mode === 'system') applyAppearance(); });

  // Окно инкогнито всегда тёмное и приглушённое, без своих обоев и цветов частей: его
  // сразу видно и не спутать с обычным. Размеры, шрифт и раскладка — как у всех окон.
  const INCOGNITO_ACCENT = '#b9b2cc';
  function incognitoLook(st) {
    root.dataset.mode = 'dark';
    root.dataset.oled = 'false';
    st.setProperty('--h', 290);
    st.setProperty('--c', 0.02);
    st.setProperty('--acc', INCOGNITO_ACCENT);
    st.setProperty('--acc-fg', fgFor(INCOGNITO_ACCENT));
    for (const a of ['data-wall', 'data-wall-nt', 'data-nt-tone', 'data-col-tab', 'data-col-omni']) root.removeAttribute(a);
    for (const k of ['--wall', '--tab-on', '--tab-on-fg', '--omni-bg', '--omni-bg-fg', '--ic', '--t1', '--t2', '--t3']) st.removeProperty(k);
  }

  // Плавная смена темы: новый вид «разливается» кругом от точки клика.
  // Выбор без щелчка (клавиатура, «Помощник»), пока круг ещё идёт, применяется сразу и
  // без нового перехода: внутри круга — живой вид окна, он и покажет последнюю тему.
  // Переход снимает старый вид кадр-другой, прежде чем позвать свою функцию: выбор за
  // это время ждёт её и применяется следом, а не раньше.
  let swapping = null; // идущий переход
  let swapQueue = null; // выборы, которые ждут функцию перехода
  let swapCircle = null; // круг идущего перехода
  function swap(fn, ev) {
    if (swapQueue) { swapQueue.push(fn); return; }
    if (swapping || !document.startViewTransition || !speed()) { fn(); return; }
    const x = ev?.clientX ?? innerWidth / 2;
    const y = ev?.clientY ?? innerHeight / 2;
    const queue = swapQueue = [fn];
    const vt = swapping = document.startViewTransition(() => {
      if (swapQueue === queue) swapQueue = null;
      for (const f of queue.splice(0)) f();
    });
    const done = () => { if (swapping === vt) { swapping = null; swapCircle = null; } };
    vt.finished.then(done, done);
    vt.ready.then(() => {
      if (swapping !== vt) return;
      const r = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
      swapCircle = root.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${r}px at ${x}px ${y}px)`] },
        { duration: ms(650), easing: 'cubic-bezier(.22,1,.36,1)', pseudoElement: '::view-transition-new(root)' },
      );
    }).catch(() => {});
  }
  // Пока идёт переход, Chromium отдаёт мышь не кнопкам, а корню документа — и
  // pointer-events:none на слое перехода тут не помогает. Тему, выбранную, пока круг от
  // прошлой ещё разливается (0,65 с), Bastion просто не замечал, и оставалась прежняя (#130).
  // Нажатие в это время обрывает круг — прошлый выбор сразу виден целиком. Щелчок от
  // такого нажатия Chromium всё равно отдаёт корню: передаём его тому, что под курсором,
  // и новая тема разливается своим кругом.
  let pressedAt = null; // что под курсором на самом деле нажали, пока шёл круг
  function endSwap() {
    const vt = swapping;
    swapping = null;
    // Круг — анимация на слое перехода. Не снять её до обрыва — и при частых щелчках
    // процесс интерфейса падал (STATUS_BREAKPOINT в WebView2 158): снимаем её первой.
    swapCircle?.cancel();
    swapCircle = null;
    vt.skipTransition();
    // Оборванный переход ещё не позвал свою функцию — выборы применяются сейчас.
    const queue = swapQueue;
    swapQueue = null;
    if (queue) for (const f of queue.splice(0)) f();
  }
  addEventListener('pointerdown', (e) => {
    pressedAt = null;
    if (!swapping) return;
    endSwap();
    pressedAt = document.elementFromPoint(e.clientX, e.clientY);
  }, true);
  addEventListener('click', (e) => {
    if (!pressedAt || e.target !== root) return;
    // Как у обычного щелчка: общий предок того, где нажали и где отпустили.
    let el = pressedAt;
    pressedAt = null;
    const up = document.elementFromPoint(e.clientX, e.clientY);
    while (el && !el.contains(up)) el = el.parentElement;
    if (!el || el === root) return;
    e.stopImmediatePropagation();
    el.dispatchEvent(new MouseEvent('click', e));
  }, true);

  let saveTimer;
  function saveSettings(now) {
    clearTimeout(saveTimer);
    const run = () => send({
      cmd: 'save_settings',
      settings: {
        appearance: A,
        search_engine: String(B.search_engine || 'duckduckgo'),
        search_custom: String(B.search_custom || ''),
        double_search: !!B.double_search,
        proxy_mode: B.proxy_mode === 'custom' ? 'custom' : 'warp',
        proxy_custom: String(B.proxy_custom || ''),
        tor_mode: B.tor_mode || 'auto',
        tor_bridges: String(B.tor_bridges || ''),
        tor_stop: !!B.tor_stop,
        proxy_bypass: Array.isArray(B.proxy_bypass) ? B.proxy_bypass.map(String) : null,
        warp_ipv6: !!B.warp_ipv6,
        ai_new_chat: B.ai_new_chat !== false,
        ai_google_header: !!B.ai_google_header,
        newtab_frequent: B.newtab_frequent !== false,
        newtab_single: B.newtab_single !== false,
        restore_tabs: B.restore_tabs !== false,
        start_maximized: !!B.start_maximized,
        sleep_minutes: Math.round(clamp(B.sleep_minutes, 0, 1440, 5)),
        live_tabs: Math.round(clamp(B.live_tabs, 0, 30, 3)),
        low_memory_sleep: !!B.low_memory_sleep,
        no_sleep_sites: Array.isArray(B.no_sleep_sites) ? B.no_sleep_sites.map(String) : null,
        game_mode: B.game_mode !== false,
        game_apps: Array.isArray(B.game_apps) ? B.game_apps.map(String) : null,
        game_ignore: Array.isArray(B.game_ignore) ? B.game_ignore.map(String) : null,
        web_apps_on: B.web_apps_on !== false,
        web_apps: Array.isArray(B.web_apps) ? B.web_apps : null,
        web_apps_sleep: B.web_apps_sleep !== false,
        onboarded: !!B.onboarded,
        force_dark: !!B.force_dark,
        check_updates: B.check_updates !== false,
        offer_updates: B.offer_updates !== false,
        strip_tracking: B.strip_tracking !== false,
        crash_reports: B.crash_reports !== false,
        usage_stats: B.usage_stats !== false,
        adblock: B.adblock !== false,
        adblock_updates: B.adblock_updates !== false,
        adblock_cookies: B.adblock_cookies !== false,
        sponsor: B.sponsor !== false,
        sponsor_kinds: B.sponsor_kinds || [],
        shield: B.shield !== false,
        shield_recorders: B.shield_recorders !== false,
        shield_allowed: B.shield_allowed || [],
        shield_counters: B.shield_counters !== false,
        shield_telemetry: B.shield_telemetry !== false,
        shield_beacons: !!B.shield_beacons,
        shield_gpc: B.shield_gpc !== false,
        shield_cookies: B.shield_cookies !== false,
        shield_traits: B.shield_traits !== false,
        shield_fonts: !!B.shield_fonts,
        shield_ip: B.shield_ip !== false,
        shield_stats: B.shield_stats !== false,
        shield_replay: !!B.shield_replay,
        shield_ignore: B.shield_ignore || [],
        shield_dot: B.shield_dot !== false,
        shield_audio: B.shield_audio || null,
        shield_gpu: Number(B.shield_gpu) || 0,
        shield_cores: Number(B.shield_cores) || 8,
        shield_memory: Number(B.shield_memory) || 8,
        shield_screen: String(B.shield_screen || ''),
        shield_voices: !!B.shield_voices,
        shield_timezone: String(B.shield_timezone || ''),
        shield_canvas: String(B.shield_canvas || 'default'),
        shield_device: String(B.shield_device || 'default'),
        shield_language: String(B.shield_language || ''),
        shield_webrtc: !!B.shield_webrtc,
        shield_stay: !!B.shield_stay,
        shield_deaf: !!B.shield_deaf,
        shield_edge: B.shield_edge !== false,
        shield_window: String(B.shield_window || 'hide'),
        shield_trail: String(B.shield_trail || 'trackers'),
        shield_origin: B.shield_origin !== false,
        shield_prompts: B.shield_prompts !== false,
        shield_forget: !!B.shield_forget,
        shield_help: B.shield_help !== false,
        search_suggest: B.search_suggest !== false,
        helper_ai: B.helper_ai !== false,
        // null — бета-версии ещё не включали и не выключали: Rust не трогает поле.
        beta: typeof B.beta === 'boolean' ? B.beta : null,
        gpu: String(B.gpu || 'auto'),
        ui_cpu: !!B.ui_cpu,
        discord: !!B.discord,
        discord_show: String(B.discord_show || 'app'),
        discord_text: String(B.discord_text || ''),
        discord_time: B.discord_time !== false,
        user_agent: String(B.user_agent || 'default'),
        user_agent_custom: String(B.user_agent_custom || ''),
        referer: String(B.referer || 'default'),
        referer_custom: String(B.referer_custom || ''),
      },
    });
    if (now) run(); else saveTimer = setTimeout(run, 350);
  }

  function setA(key, value) {
    A[key] = value;
    // Открепить можно только боковую панель: открепили при вкладках сверху — они уходят вбок.
    if (key === 'sideFree' && value === true) A.layout = 'side';
    if (BAR_SHOW[key]) showOnBar(key);
    if (['hue', 'tint', 'accent', 'mode', 'oled'].includes(key)) A.preset = 'custom';
    applyAppearance();
    saveSettings();
  }
  function mergeAppearance(obj) {
    const next = { ...A };
    // Своя картинка фона — файл в профиле владельца темы: метку его версии не берём.
    // Что он открывал в мини-приложениях и его страница с заметками — тоже не часть темы.
    for (const k of Object.keys(DEFAULTS)) if (k !== 'bgImage' && k !== 'bgVideo' && k !== 'webappsLast' && k !== 'ntLayout' && k in obj && typeof obj[k] === typeof DEFAULTS[k]) next[k] = obj[k];
    // Тема из версии без своей панели: её «Порядок» и выключатели кнопок действуют как раньше.
    if (!('bar' in obj) && ['barOrder', 'actsOrder', ...Object.keys(BAR_SHOW)].some((k) => k in obj)) next.bar = null;
    A = next;
    syncBarShow();
    A.preset = 'custom';
    applyAppearance();
  }
  function copyText(text) {
    const fallback = () => {
      const t = document.createElement('textarea');
      t.value = text;
      document.body.append(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(fallback); else fallback();
  }

  // ---------- вкладки ----------
  // Группа вкладок (src/tabs/mod.rs): перед её вкладками — метка (.tgrp) с названием
  // и цветом. Щелчок по метке сворачивает и разворачивает группу, правый щелчок —
  // меню группы (ui/tabmenu.js). Вкладки свёрнутой группы остаются в полосе (.gx),
  // но не видны и не занимают места. Вкладки (и метки групп) других рабочих пространств
  // тоже остаются в полосе, спрятанными (.wsx): места при перетаскивании считаются среди
  // всех вкладок окна.
  const tabEls = new Map();
  const grpEls = new Map();
  // Пока вкладку тащат, полоса не перестраивается: тащимая не должна прыгать назад.
  let tabsLater = false;
  const tabsWord = (n) => (n % 10 === 1 && n % 100 !== 11 ? 'вкладка' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'вкладки' : 'вкладок');
  // Что стоит в полосе: метки групп и вкладки по порядку (ключи для сравнения).
  function stripKeys() {
    const keys = [];
    let open = null;
    for (const t of S.tabs) {
      const g = t.group ?? null;
      if (g !== null && g !== open && S.groups.some((x) => x.id === g)) keys.push('g' + g);
      open = g;
      keys.push('t' + t.id);
    }
    return keys;
  }
  function renderTabs() {
    const list = $('#tablist');
    if ($('.tab.drag', list)) { tabsLater = true; return; }
    tabsLater = false;
    const ids = new Set(S.tabs.map((t) => t.id));
    for (const [id, el] of tabEls) {
      if (ids.has(id)) continue;
      tabEls.delete(id);
      el.classList.remove('in');
      el.classList.add('out');
      setTimeout(() => el.remove(), ms(420) + 30);
    }
    // Rust переставил вкладки (закрепили, открепили, собрали в группу) — вкладки
    // и метки групп плавно едут на новые места.
    const was = $$('.tab:not(.out), .tgrp', list).map((x) => (x.classList.contains('tgrp') ? 'g' + x.dataset.g : 't' + x.dataset.id));
    const now = stripKeys().filter((k) => (k[0] === 'g' ? grpEls.has(+k.slice(1)) : tabEls.has(+k.slice(1))));
    if (was.filter((k) => now.includes(k)).join() !== now.join()) flip(() => placeTabs(list));
    else placeTabs(list);
  }
  function groupLabel(g, count) {
    let el = grpEls.get(g.id);
    if (!el) {
      el = document.createElement('button');
      el.className = 'tgrp in';
      el.dataset.g = g.id;
      el.innerHTML = `<span class="tgrp-n"></span><span class="tgrp-c"></span><span class="tgrp-ch">${icon('unfold')}</span>`;
      el.addEventListener('animationend', () => el.classList.remove('in'), { once: true });
      grpEls.set(g.id, el);
    }
    el.dataset.gc = g.color;
    el.classList.toggle('gc', !!g.collapsed);
    el.classList.toggle('anon', !g.name);
    el.querySelector('.tgrp-n').textContent = g.name;
    el.querySelector('.tgrp-c').textContent = count;
    el.setAttribute('aria-expanded', String(!g.collapsed));
    const what = g.name ? `«${g.name}»` : 'Группа без названия';
    el.title = `${what} — ${count} ${tabsWord(count)}\nЩелчок — ${g.collapsed ? 'развернуть' : 'свернуть'}, правый щелчок — название, цвет и другое`;
    el.setAttribute('aria-label', `${g.name ? `Группа «${g.name}»` : 'Группа без названия'}, ${count} ${tabsWord(count)}`);
    return el;
  }
  function placeTabs(list) {
    const groups = new Map(S.groups.map((g) => [g.id, g]));
    const counts = new Map();
    for (const t of S.tabs) if (t.group != null) counts.set(t.group, (counts.get(t.group) || 0) + 1);
    for (const [gid, el] of grpEls) {
      if (groups.has(gid) && counts.get(gid)) continue;
      grpEls.delete(gid);
      el.remove();
    }
    const shownGroups = new Set(S.groups.filter(groupShown).map((g) => g.id));
    let prev = null;
    const put = (node) => {
      let want = prev ? prev.nextElementSibling : list.firstElementChild;
      // Промежуток под островок (ui/island.js) — не вкладка, его место считает островок.
      if (want?.classList.contains('isl-gap')) want = want.nextElementSibling;
      if (node !== want) list.insertBefore(node, want);
      prev = node;
      return node;
    };
    let open = null;
    for (const t of S.tabs) {
      const g = t.group != null ? groups.get(t.group) : null;
      if (g && g.id !== open) put(groupLabel(g, counts.get(g.id))).classList.toggle('wsx', !shownGroups.has(g.id));
      open = g ? g.id : null;
      let el = tabEls.get(t.id);
      if (!el) {
        el = document.createElement('div');
        el.className = 'tab in';
        el.dataset.id = t.id;
        el.setAttribute('role', 'tab');
        el.innerHTML = `<span class="favslot"></span><span class="tt"></span><span class="tmem" aria-hidden="true"></span><button class="ta" hidden></button><button class="tx" title="Закрыть (Ctrl+W)">${icon('x')}</button>`;
        el.addEventListener('animationend', () => el.classList.remove('in'), { once: true });
        tabEls.set(t.id, el);
      }
      el.classList.toggle('on', t.id === S.active);
      el.classList.toggle('wsx', !inSpace(t));
      el.classList.toggle('pin', !!t.pinned);
      el.classList.toggle('grp', !!g);
      el.classList.toggle('gx', !!g?.collapsed);
      if (g) { el.dataset.g = g.id; el.dataset.gc = g.color; } else { delete el.dataset.g; delete el.dataset.gc; }
      el.classList.toggle('zz', !!t.sleeping);
      el.classList.toggle('ld', !!t.loading && !t.sleeping);
      const awake = !!t.no_sleep || !!t.site_no_sleep;
      el.classList.toggle('nosleep', awake);
      // Пара разделённого вида — одной плашкой: левая (svl) и правая (svr) рядом.
      const pair = t.split != null ? S.tabs.find((x) => x.id === t.split) : null;
      const left = !!pair && S.tabs.indexOf(t) < S.tabs.indexOf(pair);
      el.classList.toggle('svl', !!pair && left);
      el.classList.toggle('svr', !!pair && !left);
      const title = t.title || (t.url === NEWTAB ? 'Новая вкладка' : t.url);
      el.querySelector('.tt').textContent = title;
      const pairTitle = pair ? pair.title || (pair.url === NEWTAB ? 'Новая вкладка' : pair.url) : '';
      el.title = (t.sleeping ? `${title} — ${asleep(t)}` : awake ? `${title} — не засыпает` : title) + (pair ? `\nРядом с «${pairTitle}»` : '');
      renderTabSound(el, t);
      const key = parseUrl(t.url)?.origin || t.url;
      const slot = el.querySelector('.favslot');
      if (slot.dataset.key !== key) { slot.dataset.key = key; slot.innerHTML = favHtml(t.url); }
      put(el);
    }
  }

  // Значок звука: динамик, пока страница играет звук, перечёркнутый — пока звук выключен.
  // Громкость вкладки ниже 100 % видна всегда, даже в тишине: динамик с одной волной
  // (0 % — без волн). Клик по нему (и Ctrl+M) выключает и включает звук, колесо мыши
  // над ним — громкость. На узкой вкладке он вместо фавиконки.
  function renderTabSound(el, t) {
    const b = el.querySelector('.ta');
    const vol = t.volume ?? 100;
    const state = t.muted ? 'mute' : vol < 100 ? volIcon(vol) : t.audible ? 'vol' : '';
    el.classList.toggle('snd', !!state);
    el.classList.toggle('muted', !!t.muted);
    if (b.dataset.s !== state) {
      b.dataset.s = state;
      b.hidden = !state;
      b.innerHTML = state ? icon(state) : '';
    }
    const what = t.muted ? 'Включить звук (Ctrl+M)' : 'Выключить звук (Ctrl+M)';
    const title = `${what}\nГромкость ${vol}% — колесо мыши`;
    if (b.title !== title) {
      b.title = title;
      b.setAttribute('aria-label', `${what}, громкость ${vol}%`);
    }
  }

  // Колесо над значком динамика: громкость вкладки ±5 % и подсказка с процентами рядом.
  const volTip = document.createElement('div');
  volTip.className = 'voltip';
  volTip.setAttribute('role', 'status');
  volTip.innerHTML = '<span class="vt-ic"></span><i class="vt-bar"><i></i></i><b></b>';
  app.append(volTip);
  let volTipTimer = 0;
  let wheel = { id: 0, acc: 0, at: 0 };
  function showVolTip(b, vol, muted) {
    const ic = muted ? 'mute' : volIcon(vol);
    const slot = volTip.querySelector('.vt-ic');
    if (slot.dataset.i !== ic) { slot.dataset.i = ic; slot.innerHTML = icon(ic); }
    volTip.querySelector('.vt-bar').style.setProperty('--v', `${vol}%`);
    volTip.querySelector('b').textContent = `${vol}%`;
    // Слева от значка, по его середине; у левого края окна — справа. Всегда в полосе
    // вкладок: ниже неё лежит страница, а её webview выше интерфейса.
    const r = b.getBoundingClientRect();
    const w = volTip.offsetWidth;
    const h = volTip.offsetHeight;
    const left = r.left - 6 - w >= 4 ? r.left - 6 - w : r.right + 6;
    Object.assign(volTip.style, { left: `${Math.round(left)}px`, top: `${Math.round(r.top + (r.height - h) / 2)}px` });
    volTip.classList.add('on');
    clearTimeout(volTipTimer);
    volTipTimer = setTimeout(() => volTip.classList.remove('on'), 900);
  }
  $('#tablist').addEventListener('wheel', (e) => {
    // Linux: громкость вкладок пока выключена (см. src/tabs/volume.rs).
    if (SYS.platform === 'linux') return;
    const b = e.target.closest('.ta');
    const el = b && !b.hidden && e.target.closest('.tab');
    if (!el || el.classList.contains('out')) return;
    e.preventDefault();
    const t = S.tabs.find((x) => x.id === +el.dataset.id);
    if (!t || isInternal(t)) return;
    // Тачпад шлёт много мелких шагов: копим до одного щелчка колеса.
    const now = performance.now();
    if (wheel.id !== t.id || now - wheel.at > 300) wheel = { id: t.id, acc: 0, at: now };
    wheel.at = now;
    wheel.acc += e.deltaMode === 1 ? e.deltaY * 33 : e.deltaMode === 2 ? e.deltaY * 800 : e.deltaY;
    const vol = t.volume ?? 100;
    if (Math.abs(wheel.acc) < 40) { showVolTip(b, vol, t.muted); return; }
    const next = volStep(vol, wheel.acc < 0);
    wheel.acc = 0;
    if (next !== vol) {
      // Сразу у себя: следующий щелчок считает от нового значения, не дожидаясь Rust.
      t.volume = next;
      renderTabSound(el, t);
      tm.sync();
      send({ cmd: 'set_volume', id: t.id, volume: next });
    }
    showVolTip(b, next, t.muted);
  }, { passive: false });

  function flip(mutate) {
    const els = $$('.tab, .tgrp', $('#tablist'));
    const before = new Map(els.map((x) => [x, x.getBoundingClientRect()]));
    mutate();
    for (const x of els) {
      if (x.classList.contains('drag')) continue;
      const a = before.get(x);
      const b = x.getBoundingClientRect();
      const dx = a.left - b.left;
      const dy = a.top - b.top;
      if (dx || dy) x.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: ms(220), easing: 'cubic-bezier(.22,1,.36,1)' });
    }
  }

  // Вкладку утащили из полосы дальше этого (px поперёк полосы) или за окно — она
  // уходит в новое окно или в полосу другого окна Bastion (решает Rust по точке экрана).
  const TEAR = 40;
  function tornOut(ev, vertical) {
    if (ev.clientX < 0 || ev.clientY < 0 || ev.clientX >= innerWidth || ev.clientY >= innerHeight) return true;
    const r = $('#tablist').getBoundingClientRect();
    return vertical ? ev.clientX < r.left - TEAR || ev.clientX > r.right + TEAR
      : ev.clientY < r.top - TEAR || ev.clientY > r.bottom + TEAR;
  }
  $('#tablist').addEventListener('pointerdown', (e) => {
    const el = e.target.closest('.tab');
    if (!el || el.classList.contains('out')) return;
    const id = +el.dataset.id;
    if (e.button === 1) { e.preventDefault(); send({ cmd: 'close_tab', id }); return; }
    if (e.button !== 0) return;
    const onClose = !!e.target.closest('.tx');
    const onSound = !!e.target.closest('.ta');
    const vertical = app.dataset.layout === 'side';
    const start = vertical ? e.clientY : e.clientX;
    const startCross = vertical ? e.clientX : e.clientY;
    let dragging = false;
    let torn = false;
    let last = e;
    el.setPointerCapture(e.pointerId);
    // Вкладку отпустили над другим пространством в переключателе — она уходит туда.
    let toSpace = null;
    const move = (ev) => {
      last = ev;
      const p = vertical ? ev.clientY : ev.clientX;
      const cross = vertical ? ev.clientX : ev.clientY;
      if (!dragging && !onClose && !onSound && (Math.abs(p - start) > 5 || Math.abs(cross - startCross) > 5)) { dragging = true; el.classList.add('drag'); }
      if (!dragging) return;
      toSpace = spaceUnder(ev, id);
      if (toSpace) { torn = false; el.classList.remove('torn'); return; }
      torn = tornOut(ev, vertical);
      el.classList.toggle('torn', torn);
      if (torn) return;
      // Закреплённая переставляется только среди закреплённых, обычная — только после
      // них. Сбоку закреплённые стоят плитками в ряд: место среди них — по обеим осям.
      // Метки групп — тоже места: перед меткой — вне группы, сразу за ней — в группе.
      // Спрятанные вкладки свёрнутой группы мест не занимают: свёрнутая группа — одно
      // целое, вкладку ставят перед её меткой или после всех её вкладок.
      const pinned = el.classList.contains('pin');
      const others = $$(STRIP, $('#tablist')).filter((s) => s !== el);
      const grid = vertical && pinned;
      let before = null;
      for (const s of others) {
        if (s.classList.contains('pin') !== pinned) continue;
        const r = s.getBoundingClientRect();
        const ahead = grid ? ev.clientY < r.top || (ev.clientY < r.bottom && ev.clientX < r.left + r.width / 2)
          : p < (vertical ? r.top + r.height / 2 : r.left + r.width / 2);
        if (ahead) { before = s; break; }
      }
      if (!before && pinned) before = others.find((s) => !s.classList.contains('pin')) || null;
      if (before !== el.nextElementSibling && before !== el) {
        flip(() => $('#tablist').insertBefore(el, before));
        // Переставленный узел теряет захват мыши: без него вкладку, которую сначала
        // двигали по полосе, а потом утащили вниз, не отпустить.
        try { el.setPointerCapture(ev.pointerId); } catch { /* кнопку уже отпустили */ }
      }
      if (!pinned) dragInto(slotGroup(el, ev, vertical));
    };
    // В какую группу встанет вкладка — видно сразу: она красится в её цвет.
    let group = el.dataset.g ? +el.dataset.g : null;
    const dragInto = (gid) => {
      const g = gid != null ? S.groups.find((x) => x.id === gid) : null;
      group = g ? g.id : null;
      el.classList.toggle('grp', !!g);
      if (g) { el.dataset.g = g.id; el.dataset.gc = g.color; } else { delete el.dataset.g; delete el.dataset.gc; }
    };
    // Обработчики снимаются те же, что повешены ниже (`done`): иначе каждое нажатие
    // оставляло бы их на вкладке навсегда, и следующие щелчки повторяли бы все прежние
    // команды — `activate_tab`, `toggle_mute`, `move_tab` со старой группой.
    const up = (ev) => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', done);
      el.removeEventListener('pointercancel', done);
      el.classList.toggle('torn', false);
      spaceUnder(null);
      if (dragging && toSpace && ev.type === 'pointerup') {
        el.classList.toggle('drag', false);
        send({ cmd: 'space_tab', id, space: toSpace });
      } else if (dragging && torn && ev.type === 'pointerup') {
        el.classList.toggle('drag', false);
        // Точка — от угла этого окна, за его краем тоже: Rust переведёт её в экран.
        send({ cmd: 'tear_tab', id, x: last.clientX, y: last.clientY });
      } else if (dragging) {
        el.classList.toggle('drag', false);
        // Место — среди всех вкладок окна, и спрятанных в свёрнутых группах тоже.
        const order = $$('.tab:not(.out)', $('#tablist')).map((x) => +x.dataset.id);
        send({ cmd: 'move_tab', id, to: order.indexOf(id), group });
        isl.sync();
      } else if (onClose) {
        send({ cmd: 'close_tab', id });
      } else if (onSound) {
        send({ cmd: 'toggle_mute', id });
      } else {
        send({ cmd: 'activate_tab', id });
      }
    };
    const done = (ev) => {
      up(ev);
      // Пока тащили, приходило новое состояние — теперь его можно показать.
      if (tabsLater) renderTabs();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', done);
    el.addEventListener('pointercancel', done);
  });
  // Видимые места полосы: вкладки (кроме спрятанных в свёрнутых группах) и метки групп.
  const STRIP = '.tab:not(.out):not(.gx):not(.wsx), .tgrp:not(.wsx)';
  // Группа, в которую встанет вкладка на этом месте. Между вкладками одной группы — в неё,
  // сразу за меткой — в её группу (свёрнутую — нет: вкладка встанет за ней). На краю
  // группы — куда вкладка «клонится»: курсор в её половине ближе к группе — в группу,
  // в другой половине — вне неё. Так вкладку можно и вынуть из группы в конце полосы.
  function slotGroup(el, ev, vertical) {
    const near = (dir) => {
      let x = el;
      do x = dir > 0 ? x.nextElementSibling : x.previousElementSibling; while (x && !x.matches(STRIP));
      return x;
    };
    const prev = near(-1);
    const next = near(1);
    if (prev?.classList.contains('tgrp')) return prev.classList.contains('gc') ? null : +prev.dataset.g;
    const of = (x) => (x?.classList.contains('tab') && x.dataset.g ? +x.dataset.g : null);
    const pg = of(prev);
    const ng = of(next);
    if (pg === ng) return pg;
    const r = el.getBoundingClientRect();
    const lean = vertical ? ev.clientY < r.top + r.height / 2 : ev.clientX < r.left + r.width / 2;
    return lean ? pg : ng;
  }
  // Метка группы: щелчок сворачивает и разворачивает группу.
  $('#tablist').addEventListener('click', (e) => {
    const lab = e.target.closest('.tgrp');
    if (!lab) return;
    const g = S.groups.find((x) => x.id === +lab.dataset.g);
    if (g) send({ cmd: 'collapse_group', id: g.id, collapsed: !g.collapsed });
  });
  $('#tablist').addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
  // Правый клик по вкладке — её меню (ui/tabmenu.js), по пустому месту панели — меню панели.
  $('#tablist').addEventListener('contextmenu', (e) => {
    const lab = e.target.closest('.tgrp');
    if (lab) { e.preventDefault(); tm.openGroup(+lab.dataset.g, e.clientX, e.clientY); return; }
    const el = e.target.closest('.tab');
    // Пустое место ряда вкладок — меню панели (ниже); в боковой панели меню нет.
    if (!el && A.layout !== 'side') return;
    e.preventDefault();
    if (el && !el.classList.contains('out')) tm.open(+el.dataset.id, e.clientX, e.clientY);
  });
  document.addEventListener('contextmenu', (e) => {
    if (e.defaultPrevented) return;
    // По кнопке панели — тоже её меню: там «Настроить панель…». Сбоку — только по кнопкам.
    if (e.target.closest('#nav, #mid, #acts, #sideTop, #newTabBtn') && !e.target.closest('.wc, .side-pin')) { e.preventDefault(); tm.open(null, e.clientX, e.clientY); return; }
    if (A.layout === 'side') return;
    if (!e.target.closest('#row1, #row2') || e.target.closest('button,input,textarea,select,.tab,.omni,.wc,[data-nodrag]')) return;
    e.preventDefault();
    tm.open(null, e.clientX, e.clientY);
  });
  $('#newTabBtn').addEventListener('click', () => send({ cmd: 'new_tab' }));

  // ---------- рабочие пространства (src/app/workspaces.rs) ----------
  // Переключатель: кнопка на пространство (эмодзи или первая буква названия в кружке его
  // цвета) и «+». Сбоку — внизу панели всегда, сверху — перед вкладками, когда пространств
  // больше одного. Щелчок — открыть пространство, правый щелчок — его меню (ui/tabmenu.js),
  // колесо — соседнее, вкладку можно бросить на кнопку — она уйдёт в то пространство.
  const spaceTitle = (sp) => sp.name || 'Без названия';
  function spaceIcon(sp) {
    if (sp.icon) return `<span class="sp-ic">${esc(sp.icon)}</span>`;
    const letter = (spaceTitle(sp).trim()[0] || '?').toUpperCase();
    return `<span class="sp-ic sp-l">${esc(letter)}</span>`;
  }
  let shownSpace = null;
  function renderSpaces() {
    const box = $('#spaces');
    const list = $('#spList');
    const side = A.layout === 'side';
    const many = S.spaces.length > 1;
    box.hidden = !spacesOn() || !S.spaces.length || (!side && !many);
    const key = JSON.stringify([S.spaces, S.space]);
    if (list.dataset.key !== key) {
      list.dataset.key = key;
      list.innerHTML = S.spaces.map((sp) => {
        const on = sp.id === S.space;
        const title = `${esc(spaceTitle(sp))}${on ? ' — открыто' : ''}\nЩелчок — открыть, правый щелчок — название, значок и цвет. Ctrl+Alt+← и → — соседнее`;
        return `<button class="sp${on ? ' on' : ''}" data-s="${sp.id}" data-gc="${esc(sp.color)}" role="tab" aria-selected="${on}" aria-label="${esc(spaceTitle(sp))}" title="${title}">${spaceIcon(sp)}</button>`;
      }).join('');
      tm.sync();
    }
    // Над вкладками сбоку — название открытого пространства, когда их несколько.
    const head = $('#spHead');
    const cur = S.spaces.find((sp) => sp.id === S.space);
    head.hidden = box.hidden || !side || !many || !cur;
    const headKey = cur ? JSON.stringify(cur) : '';
    if (cur && head.dataset.key !== headKey) {
      head.dataset.key = headKey;
      head.dataset.gc = cur.color;
      head.dataset.s = cur.id;
      head.querySelector('.sp-ic').outerHTML = spaceIcon(cur);
      head.querySelector('.sp-n').textContent = spaceTitle(cur);
      head.title = `${spaceTitle(cur)}\nПравый щелчок — название, значок и цвет`;
    }
    // Сменили пространство — вкладки въезжают с той стороны, где оно в переключателе.
    if (shownSpace != null && S.space != null && S.space !== shownSpace && spacesOn() && speed()) {
      const from = S.spaces.findIndex((sp) => sp.id === shownSpace);
      const to = S.spaces.findIndex((sp) => sp.id === S.space);
      const tl = $('#tablist');
      tl.style.setProperty('--sp-dx', `${to < from ? -16 : 16}px`);
      tl.classList.remove('sp-in');
      void tl.offsetWidth;
      tl.classList.add('sp-in');
    }
    shownSpace = S.space;
  }
  $('#tablist').addEventListener('animationend', (e) => { if (e.target === e.currentTarget) e.currentTarget.classList.remove('sp-in'); });
  $('#spList').addEventListener('click', (e) => {
    const b = e.target.closest('.sp');
    if (b && +b.dataset.s !== S.space) send({ cmd: 'switch_space', id: +b.dataset.s });
  });
  $('#spAdd').addEventListener('click', () => send({ cmd: 'new_space' }));
  for (const el of [$('#spList'), $('#spHead')]) {
    el.addEventListener('contextmenu', (e) => {
      const b = e.target.closest('.sp, .sp-head');
      if (!b) return;
      e.preventDefault();
      tm.openSpace(+b.dataset.s, e.clientX, e.clientY);
    });
  }
  // Колесо над переключателем — соседнее пространство (тачпад — не чаще раза в 300 мс).
  let spaceWheel = 0;
  $('#spaces').addEventListener('wheel', (e) => {
    if (S.spaces.length < 2) return;
    e.preventDefault();
    const d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
    const now = performance.now();
    if (!d || now - spaceWheel < 300) return;
    spaceWheel = now;
    send({ cmd: 'hotkey', action: d > 0 ? 'next_space' : 'prev_space' });
  }, { passive: false });
  // Тащат вкладку: над кнопкой другого пространства — она подсвечена, отпустили — вкладка
  // уходит туда. `ev` null — перетаскивание кончилось.
  function spaceUnder(ev, id) {
    const hit = ev && spacesOn() ? document.elementFromPoint(ev.clientX, ev.clientY)?.closest('#spList .sp') : null;
    const t = hit && S.tabs.find((x) => x.id === id);
    const target = t && +hit.dataset.s !== t.space ? hit : null;
    $$('#spList .sp.drop').forEach((b) => { if (b !== target) b.classList.remove('drop'); });
    target?.classList.add('drop');
    return target ? +target.dataset.s : null;
  }

  // ---------- открепленная боковая панель (как компактный режим Zen) ----------
  // Вкладки сбоку, панель откреплена (A.sideFree): она свёрнута в узкую полосу значков
  // (A.sideFold 'icons') или убрана совсем ('hide'), и место отдано странице. Мышь левее
  // страницы — панель выезжает поверх неё целиком; страница под панелью живая: Rust
  // прорезает в ней вырез по панели (popup_holes, LIVE.side), как под меню. Мышь ушла —
  // панель уезжает; пока в ней что-то делают (адресная строка, меню, перетаскивание
  // вкладки, загрузки), она остаётся. Сама страница при этом не сдвигается и не
  // перерисовывается: место под неё (#content) всё время одно и то же.
  // function, а не const: place() зовёт её и при первой раскладке.
  function freeSide() { return A.layout === 'side' && A.sideFree === true; }
  let sideHover = false;
  let sideClosing = false;
  let sideClosed = 0;
  let peekTimer = 0;
  // Вырез в странице нужен, пока панель над ней: выехала или ещё уезжает.
  function sideOver() { return app.classList.contains('peek') || sideClosing; }
  function placeSide() {
    const free = freeSide();
    app.classList.toggle('side-free', free);
    app.dataset.fold = A.sideFold === 'hide' ? 'hide' : 'icons';
    if (!free) setPeek(false, true);
    const pin = $('#sidePin');
    pin.innerHTML = icon(free ? 'tack' : 'panelFree');
    pin.title = free ? 'Закрепить панель' : 'Открепить панель: она спрячется и будет выезжать, когда мышь у левого края окна';
    pin.setAttribute('aria-label', free ? 'Закрепить панель' : 'Открепить панель');
    pin.setAttribute('aria-pressed', String(free));
  }
  function setPeek(on, now = false) {
    clearTimeout(peekTimer);
    if (on && !freeSide()) on = false;
    if (app.classList.contains('peek') === on) return;
    app.classList.toggle('peek', on);
    clearTimeout(sideClosed);
    if (on) {
      sideClosing = false;
      holes.set('side', true);
      foldLater(900);
      return;
    }
    // Уезжает: вырез идёт за ней до конца анимации, потом страница снова целиком.
    sideClosing = !now && !!speed();
    if (sideClosing) sideClosed = setTimeout(() => { sideClosing = false; holes.set('side', false); }, ms(240) + 60);
    else holes.set('side', false);
  }
  // В панели что-то делают — она не уезжает, даже если мышь ушла.
  const sideBusy = () => (document.hasFocus() && $('#side').contains(document.activeElement) && document.activeElement.matches('input, textarea, select'))
    || tm.isOpen() || dl.isOpen() || $('#sug').classList.contains('on') || !!$('#actm.on') || bk.isOpen() || !!$('#tablist .tab.drag');
  function foldLater(delay = 260) {
    clearTimeout(peekTimer);
    peekTimer = setTimeout(function check() {
      if (!app.classList.contains('peek')) return;
      if (sideHover || sideBusy()) { peekTimer = setTimeout(check, 400); return; }
      setPeek(false);
    }, delay);
  }
  // Мышь левее страницы (полоса значков, край окна) — панель выезжает, если задержалась
  // там хоть немного: проскочившая к краю экрана мышь её не дёргает.
  let peekSoon = 0;
  document.addEventListener('mousemove', (e) => {
    if (!freeSide() || app.classList.contains('peek')) return;
    const edge = $('#content').getBoundingClientRect().left;
    if (e.clientX < edge && !overlayReasons.has('onb')) {
      if (!peekSoon) peekSoon = setTimeout(() => { peekSoon = 0; sideHover = true; setPeek(true); }, 90);
    } else if (peekSoon) { clearTimeout(peekSoon); peekSoon = 0; }
  }, true);
  // Панель доехала до своей ширины: кнопкам внизу — место по ней (ui/barfit.js).
  $('#side').addEventListener('transitionend', (e) => { if (e.target === e.currentTarget && e.propertyName === 'width') bf.fit(); });
  $('#side').addEventListener('mouseenter', () => { sideHover = true; });
  $('#side').addEventListener('mouseleave', () => {
    sideHover = false;
    if (peekSoon) { clearTimeout(peekSoon); peekSoon = 0; }
    if (app.classList.contains('peek')) foldLater();
  });
  // Мышь ушла из окна интерфейса совсем (на страницу, в другое окно).
  document.documentElement.addEventListener('mouseleave', () => {
    if (peekSoon) { clearTimeout(peekSoon); peekSoon = 0; }
    if (!sideHover) return;
    sideHover = false;
    if (app.classList.contains('peek')) foldLater();
  });
  // Ctrl+L, Ctrl+F и другое, что открывает поле панели, — панель выезжает сама.
  function revealSide() {
    if (!freeSide()) return;
    setPeek(true);
  }
  $('#sidePin').addEventListener('click', () => {
    const free = !freeSide();
    setA('sideFree', free);
    // Открепили кнопкой под мышью: панель остаётся, пока мышь на ней.
    if (free) { sideHover = true; setPeek(true); }
  });

  // ---------- контент и новая вкладка (ui/newtab.js) ----------
  Live.start({ host: $('#ntWall'), send, onStill: () => applyAppearance() });
  const newtab = createNewtab({
    esc, send, ms, speed, setOverlay, applyAppearance, saveSettings, warm: () => warm(),
    get A() { return A; },
    toast: (t) => toast(t),
    pickWallpaper: (file, before) => panels.pickWallpaper(file, before), pickVideo: (file, before) => panels.pickVideo(file, before),
    fgFor: (c) => fgFor(c),
    focusBar() { inp.focus(); inp.select(); },
    colors: FAV_COLORS,
    system: () => SYS,
    // Поверх открыто окно (настройки, загрузки…): ввод с клавиатуры не перехватываем.
    blocked: () => overlayReasons.size > 0,
    // Поиск новой вкладки работает через подсказки адресной строки.
    sug: { input: (el) => updateSug(el), key: (e) => onOmniKey(e), hide: () => hideSug() },
    openSettings: (section) => { dl.close(); upd.close(); openSettings(section); },
    openHistory: () => openHistory(),
    // Кнопка «Помощник»: панель ИИ со строкой помощника.
    toggleHelper() { dl.close(); upd.close(); if (panelOpen()) closeAi(); else openChat(); },
    // «Часто посещаемые сайты» (Настройки → Раскладка): плитки из истории после закреплённых.
    frequent: () => B.newtab_frequent !== false,
    setFrequent(on) { B.newtab_frequent = !!on; saveSettings(true); panels.sync(); },
  });
  // ---------- вкладка истории (ui/history.js) ----------
  const hist = createHistory({ esc, send, ms, speed, toast: (t) => toast(t), favHtml: (u) => favHtml(u) });
  // ---------- диспетчер задач (ui/tasks.js) и память вкладки под курсором ----------
  const tk = createTasks({ esc, send, ms, speed, favHtml: (u) => favHtml(u), tabs: () => S.tabs, openSettings: (s) => openSettings(s) });
  const tmem = createTabMem({ send, tabs: () => S.tabs, last: () => tk.last() });
  // ---------- быстрый поиск по всему (ui/quick.js) ----------
  const qs = createQuick({
    esc, send, ms, setOverlay, NEWTAB, looksLikeUrl: (q) => looksLikeUrl(q), favHtml: (u) => favHtml(u),
    tabs: () => S.tabs,
    active: () => S.active,
    settings: (q, n) => panels.quick(q, n),
    history: () => A.quickHistory,
    engine: () => searchEngineName(B),
    goTab(id) { send({ cmd: 'activate_tab', id }); send({ cmd: 'quick_closed' }); },
    // Как в адресной строке: в этой вкладке, с Alt — в новой.
    openUrl: (url, newTab) => send(newTab ? { cmd: 'new_tab', input: url } : { cmd: 'navigate', input: url }),
    web(q, go, newTab) {
      send(newTab ? { cmd: 'new_tab', input: q } : { cmd: 'navigate', input: q });
      if (!go && B.double_search) send({ cmd: 'ai', open: true, query: q });
    },
    back() { if (activeTab()?.url === NEWTAB) newtab.focus(); else send({ cmd: 'quick_closed' }); },
  });
  function toggleQuick() {
    if (!A.quickSearch || overlayReasons.has('onb') || extensionPrompt.open) return;
    // Остров с видео и окошки у адресной строки уступают место.
    isl.onOmniFocus();
    ab.close();
    wp.close();
    qs.open();
  }
  // ---------- обзор вкладок сеткой (ui/overview.js) ----------
  const OV_KEYS = { cse: 'Ctrl+Shift+E', tick: 'Ctrl+`', f4: 'F4' };
  const ov = createOverview({
    esc, send, ms, setOverlay, NEWTAB, favHtml: (u) => favHtml(u), button: $('#ovBtn'),
    tabs: () => S.tabs.filter(inSpace),
    groups: () => S.groups,
    active: () => S.active,
    shots: () => A.overviewShots !== false,
    size: () => (['s', 'l'].includes(A.overviewSize) ? A.overviewSize : 'm'),
    back() { if (activeTab()?.url === NEWTAB) newtab.focus(); else send({ cmd: 'quick_closed' }); },
  });
  function toggleOverview() {
    if (A.overview === false || overlayReasons.has('onb') || extensionPrompt.open) return;
    isl.onOmniFocus();
    ab.close();
    wp.close();
    ov.open();
  }
  function syncOvBtn() {
    const b = $('#ovBtn');
    b.hidden = A.overview === false || A.overviewBtn === false;
    b.title = `Обзор вкладок (${OV_KEYS[A.overviewKey] || OV_KEYS.cse})`;
  }
  $('#ovBtn').addEventListener('click', () => hotkey('overview'));
  // ---------- вкладка загрузок (ui/dlpage.js) ----------
  const dp = createDlPage({ esc, send, toast: (t) => toast(t), copyText: (t) => copyText(t), dl });
  let wantTune = false;
  let wantGuide = null;
  function renderContent() {
    const t = activeTab();
    // Новая вкладка на экране: активная или вторая половина пары рядом со страницей.
    const own = !t || t.url === NEWTAB;
    const nt = own || sideTab()?.url === NEWTAB;
    const c = $('#content');
    c.classList.toggle('nt', nt);
    const zz = !!t && !own && (!!t.sleeping || !!t.waking);
    c.classList.toggle('zz', zz);
    if (zz) renderWaking(t);
    // По этой метке Rust узнаёт, что интерфейс уже показывает эту вкладку (src/app/handover.rs).
    document.documentElement.dataset.shown = String(S.active);
    newtab.render(nt, S.topSites);
    Live.show(nt);
    if (wantTune && own) { wantTune = false; newtab.customize('widgets'); }
    if (wantGuide && own) { const then = wantGuide; wantGuide = null; then(); }
    const hs = isHistory(t);
    c.classList.toggle('hs', hs);
    hist.render(hs, t?.id);
    if (hs && wantHistory) { hist.focus(wantHistory); wantHistory = null; }
    const ks = isTasks(t);
    c.classList.toggle('tk', ks);
    tk.render(ks);
    const ds = isDownloads(t);
    c.classList.toggle('dp', ds);
    dp.render(ds, t?.id);
    if (S.active !== prevActive) {
      prevActive = S.active;
      if (own && mode === 'url' && !overlayReasons.has('onb')) requestAnimationFrame(() => newtab.focus());
      // Активной стала страница рядом с новой вкладкой: поле новой вкладки не держит
      // клавиатуру, иначе набранное ушло бы странице.
      else if (!own && $('#newtab').contains(document.activeElement)) document.activeElement.blur();
    }
    renderSplit();
  }

  // Рамки половин, разделитель и места того, что рисует интерфейс: новой вкладки
  // (в своей половине, даже если активна страница рядом) и заглушки пробуждения.
  function renderSplit() {
    const c = $('#content');
    const p = svPanes();
    c.classList.toggle('sv', !!p);
    if (!p) return;
    const put = (el, pane) => Object.assign(el.style, { left: pane.x + 'px', width: pane.w + 'px' });
    put($('#svL'), p.left);
    put($('#svR'), p.right);
    put($('#svBar'), { x: p.left.w, w: SV.gap });
    $('#svL').classList.toggle('on', S.active === p.l);
    $('#svR').classList.toggle('on', S.active === p.r);
    const pane = (id) => (id === p.l ? p.left : p.right);
    const at = (name, id) => {
      const q = pane(id);
      c.style.setProperty(`--sv-${name}-x`, q.x + SV.frame + 'px');
      c.style.setProperty(`--sv-${name}-w`, Math.max(0, q.w - 2 * SV.frame) + 'px');
    };
    const t = activeTab();
    const s = sideTab();
    at('nt', t?.url === NEWTAB || s?.url !== NEWTAB ? S.active : s.id);
    at('zz', S.active);
  }
  // Щелчок (или клавиатура) в новой вкладке во второй половине делает её активной:
  // набранное в ней откроется в ней, а не в странице рядом.
  const sideNewtab = () => {
    const s = sideTab();
    if (s?.url === NEWTAB) send({ cmd: 'activate_tab', id: s.id });
  };
  $('#newtab').addEventListener('pointerdown', sideNewtab, true);
  $('#newtab').addEventListener('focusin', sideNewtab);
  // Разделитель: тянут — меняется доля левой половины, двойной щелчок — поровну.
  $('#svBar').addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !S.split) return;
    e.preventDefault();
    const bar = e.currentTarget;
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('drag');
    let raf = 0;
    const flush = () => { raf = 0; if (svDrag != null) send({ cmd: 'split_ratio', ratio: svDrag }); };
    const move = (ev) => {
      const c = $('#content').getBoundingClientRect();
      const room = Math.max(1, Math.round(c.width) - SV.gap);
      svDrag = Math.min(1, Math.max(0, (ev.clientX - c.left - SV.gap / 2) / room));
      renderSplit();
      if (!raf) raf = requestAnimationFrame(flush);
    };
    const up = () => {
      bar.classList.remove('drag');
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      bar.removeEventListener('pointercancel', up);
      cancelAnimationFrame(raf);
      raf = 0;
      if (svDrag != null && S.split) {
        const ratio = Math.min(0.9, Math.max(0.1, svDrag));
        S.split.ratio = ratio;
        send({ cmd: 'split_ratio', ratio, done: true });
      }
      svDrag = null;
      renderSplit();
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
  });
  $('#svBar').addEventListener('dblclick', () => {
    if (!S.split) return;
    S.split.ratio = 0.5;
    send({ cmd: 'split_ratio', ratio: 0.5, done: true });
    renderSplit();
  });

  // ---------- полоска загрузки страницы ----------
  // Страница — нативный webview поверх #content: всё, что интерфейс рисует на её месте,
  // она закрывает. Поэтому полоска — в панели у края страницы: над ней, а если панель
  // внизу окна — под ней. Вкладкам сбоку без промежутка над страницей места там нет —
  // тогда полоска бежит по низу самой вкладки. Сколько уже загружено, движки не
  // говорят: полоска быстро берёт разгон и дальше всё медленнее ползёт к 90 %, а когда
  // страница загрузилась (или загрузку остановили, или ошибка) — добегает и тает.
  const pl = $('#pgload');
  const plBar = pl.firstElementChild;
  const PL_LINE = 2;
  let plTab = null; // вкладка, чью загрузку сейчас показывает полоска
  let plTimer = 0;
  function placeLoader() {
    const c = pageRect();
    const down = barDown();
    const tabEl = tabEls.get(plTab ?? S.active);
    if (!down && c.top < PL_LINE && tabEl) {
      pl.classList.add('tb');
      pl.classList.remove('dn');
      pl.style.left = pl.style.top = pl.style.width = '';
      if (pl.parentNode !== tabEl) tabEl.append(pl);
      return;
    }
    pl.classList.remove('tb');
    if (pl.parentNode !== app) app.append(pl);
    // Только по прямому краю страницы: над скруглёнными углами линия висела бы в воздухе.
    const r = Math.min(parseFloat(getComputedStyle($('#content')).borderTopLeftRadius) || 0, c.width / 4);
    const h = pl.offsetHeight;
    pl.classList.toggle('dn', down);
    pl.style.left = `${Math.round(c.left + r)}px`;
    pl.style.width = `${Math.max(0, Math.round(c.width - 2 * r))}px`;
    pl.style.top = `${Math.round(down ? c.bottom : c.top - h)}px`;
  }
  function loaderTo(p, dur = 0, ease = 'linear') {
    plBar.style.transition = dur ? `transform ${dur}ms ${ease}` : 'none';
    plBar.style.transform = `translateX(${((p - 1) * 100).toFixed(2)}%)`;
  }
  function loaderStart() {
    clearTimeout(plTimer);
    placeLoader();
    pl.classList.add('on');
    // Без анимаций — просто линия во всю ширину, пока страница грузится.
    pl.classList.toggle('still', !speed());
    if (!speed()) { loaderTo(1); return; }
    loaderTo(0);
    plBar.getBoundingClientRect();
    loaderTo(0.22, ms(380), 'cubic-bezier(.2,.8,.3,1)');
    // Дальше — к 90 % за 14 с, всё медленнее: это ожидание сайта, а не анимация,
    // поэтому от скорости анимаций не зависит.
    plTimer = setTimeout(() => loaderTo(0.9, 14000, 'cubic-bezier(.08,.6,.25,1)'), ms(380));
  }
  function loaderDone() {
    clearTimeout(plTimer);
    if (!speed()) { loaderCut(); return; }
    loaderTo(1, ms(240), 'cubic-bezier(.3,.7,.4,1)');
    plTimer = setTimeout(() => pl.classList.remove('on'), ms(240) + ms(60));
  }
  // Вкладку сменили или закрыли: её загрузку убираем сразу, без «добежала».
  function loaderCut() {
    clearTimeout(plTimer);
    pl.style.transition = 'none';
    pl.classList.remove('on');
    pl.getBoundingClientRect();
    pl.style.transition = '';
  }
  function renderLoader() {
    const t = activeTab();
    const busy = isPage(t) && !!t.loading && !t.sleeping ? t.id : null;
    if (busy === plTab) return;
    const finished = plTab !== null && plTab === S.active;
    if (busy === null) { plTab = null; if (finished) loaderDone(); else loaderCut(); return; }
    plTab = busy;
    loaderStart();
  }

  // Заглушка спящей или просыпающейся страницы: иконка и название сайта.
  function renderWaking(t) {
    const fav = $('#wakeFav');
    const key = parseUrl(t.url)?.origin || t.url;
    if (fav.dataset.key !== key) { fav.dataset.key = key; fav.innerHTML = favHtml(t.url); }
    // Вместо тёмного экрана — страница, какой её видели в последний раз.
    const shot = $('#wakeShot');
    if ((shot.getAttribute('src') || '') !== (t.shot || '')) t.shot ? shot.src = t.shot : shot.removeAttribute('src');
    shot.hidden = !t.shot;
    $('#sleeping').classList.toggle('shot', !!t.shot);
    $('#wakeName').textContent = t.title || parseUrl(t.url)?.hostname.replace(/^www\./, '') || t.url;
  }

  // ---------- адресная строка ----------
  const omni = $('#omni');
  const inp = $('#omniInput');
  const view = $('#omniView');
  let mode = 'url';

  function setIc(name) { $('#omniIc').innerHTML = icon(name); }
  // Адрес, который строка показывает без правки: к нему возвращает Esc.
  const shownUrl = () => { const t = activeTab(); return isPage(t) ? addr(t) : ''; };
  // Читаемый адрес, если он есть: «президент.рф», а не «xn--d1abbgf6aiiy.xn--p1ai».
  const addr = (t) => t.shown || t.url;

  // Набранное, но не отправленное остаётся в строке, когда из неё уходят (клик по
  // странице, перетаскивание окна, другое окно), как в Chrome: у каждой вкладки своё.
  // Сбрасывают его Esc, Enter и переход вкладки на другой адрес.
  const drafts = new Map(); // id вкладки → { text, url }: что набрали поверх какого адреса
  let fieldTab = null; // вкладка, чей текст сейчас в поле
  let typed = false; // в поле печатали с тех пор, как его заполнили
  function draftFor(t) {
    const d = t && drafts.get(t.id);
    if (!d) return null;
    if (d.url === (isPage(t) ? t.url : '')) return d.text;
    drafts.delete(t.id);
    return null;
  }
  function keepDraft() {
    if (!typed || mode !== 'url') return;
    typed = false;
    const t = S.tabs.find((x) => x.id === fieldTab);
    const url = isPage(t) ? t.url : '';
    if (t && inp.value.trim() && inp.value !== (url && addr(t))) drafts.set(t.id, { text: inp.value, url });
    else drafts.delete(fieldTab);
  }
  function dropDraft() {
    typed = false;
    drafts.delete(fieldTab);
  }
  function fillField() {
    fieldTab = S.active;
    typed = false;
    inp.value = draftFor(activeTab()) ?? shownUrl();
  }

  function renderOmni() {
    const t = activeTab();
    const star = $('#starBtn');
    const pageOpen = isPage(t);
    star.hidden = !pageOpen;
    star.classList.toggle('on', !!t?.bookmarked);
    star.setAttribute('aria-pressed', String(!!t?.bookmarked));
    star.title = t?.bookmarked ? 'В закладках — убрать (Ctrl+D)' : 'Добавить в закладки (Ctrl+D)';
    tr.render(t, S.tabs);
    pm.renderOmni(t);
    ab.renderOmni(t);
    hp.sync();
    if (mode === 'find') return;
    if (document.activeElement === inp) {
      // Вкладку сменили, не выходя из строки (Ctrl+Tab): набранное остаётся своей вкладке.
      if (fieldTab !== S.active) { keepDraft(); fillField(); inp.select(); }
      return;
    }
    for (const id of drafts.keys()) if (!S.tabs.some((x) => x.id === id)) drafts.delete(id);
    const draft = draftFor(t);
    omni.classList.toggle('draft', draft != null);
    if (!pageOpen) {
      omni.classList.add('empty');
      inp.value = draft ?? '';
      view.innerHTML = '';
      setIc('search');
      return;
    }
    omni.classList.remove('empty');
    inp.value = draft ?? addr(t);
    const u = parseUrl(t.url);
    // Адрес без хоста (исходный код страницы, view-source:) показываем целиком.
    if (!u || !u.host) { view.textContent = t.url; setIc('globe'); return; }
    if (isDdg(u)) {
      view.innerHTML = `<span class="h">${esc(searchQ(u))}</span>`;
      setIc('search');
      return;
    }
    // Части — из показываемого адреса: URL() вернул бы всё к «xn--» и «%D0…».
    const [, host, path] = /^[a-z]+:\/\/(?:[^/?#]*@)?([^/?#]*)(.*)$/i.exec(addr(t)) || [0, u.host, ''];
    view.innerHTML = A.fullUrl
      ? `<span class="h">${esc(host)}</span><span class="p">${esc(path.replace(/^\/$/, ''))}</span>`
      : `<span class="h">${esc(host.replace(/^www\./, ''))}</span>`;
    setIc(u.protocol === 'https:' ? 'lock' : 'globe');
  }

  // Короткое сообщение поверх адреса: около полутора секунд вместе с появлением
  // и угасанием (CSS), длинное (ошибка) — чуть дольше, чтобы успеть прочитать.
  let msgTimer;
  function toast(text) {
    const m = $('#omniMsg');
    const s = String(text ?? '');
    clearTimeout(msgTimer);
    m.textContent = s;
    m.classList.add('on');
    msgTimer = setTimeout(hideMsg, Math.min(3600, 1100 + Math.max(0, s.length - 30) * 40));
  }
  function hideMsg() {
    clearTimeout(msgTimer);
    $('#omniMsg').classList.remove('on');
  }

  inp.addEventListener('focus', () => {
    omni.classList.add('focus');
    hideMsg();
    isl.onOmniFocus();
    if (mode === 'url') fillField();
    requestAnimationFrame(() => { if (document.activeElement === inp) inp.select(); });
  });
  inp.addEventListener('blur', () => {
    keepDraft();
    // Фокус ушёл из окна интерфейса — на страницу или в другое окно. Поле при этом
    // остаётся «активным» и при возврате фокуса снова выделило бы адрес и спрятало
    // кнопки под курсором (звезда не нажималась). Снимаем фокус по-настоящему.
    if (document.activeElement === inp) inp.blur();
    inp.setSelectionRange(0, 0);
    omni.classList.remove('focus');
    hideSug();
    if (mode === 'find') exitFind();
    renderOmni();
  });
  // Кнопки в строке срабатывают с первого клика: нажатие не уводит фокус в поле,
  // не выделяет адрес и не прячет сами кнопки. Клик по значку слева — как по полю,
  // а на странице сайта значок — кнопка карточки сайта (ui/permissions.js).
  omni.addEventListener('mousedown', (e) => {
    if (e.button !== 0 || e.target === inp) return;
    e.preventDefault();
    if (!e.target.closest('button') && !e.target.closest('.omni-ic.pm-click')) inp.focus();
  });
  // Скопировали адрес целиком — в буфер настоящий: «%D0…» и «xn--» поймёт любая программа.
  inp.addEventListener('copy', (e) => {
    const t = activeTab();
    if (!isPage(t) || !t.shown || inp.value !== t.shown || inp.selectionEnd - inp.selectionStart !== inp.value.length) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', t.url);
  });
  inp.addEventListener('input', () => { hideMsg(); if (mode === 'find') find(false); else { typed = true; updateSug(); } });
  inp.addEventListener('keydown', onOmniKey);

  // Имена файлов и библиотек («node.js») — поиск, как решит и Rust (`omnibox::FILES`).
  const FILE_RE = /^[^/?#:]+\.(jsx?|tsx?|css|html?|php|json|xml|ya?ml|toml|txt|log|ini|cfg|csv|pdf|docx?|xlsx?|pptx?|exe|dll|msi|bat|apk|iso|rar|png|jpe?g|gif|svg|webp|avi|mkv|wav|[ch]pp|sql|lua)([/?#]|$)/i;
  const looksLikeUrl = (q) => !/\s/.test(q) && !/^\?/.test(q) && !FILE_RE.test(q) && (/^[a-z][a-z0-9+.-]*:\/\//i.test(q) || /^localhost(:\d+)?(\/|$)/i.test(q) || /^[^/?#]+\.([\p{L}]{2,}|xn--[a-z0-9-]+)\.?(:\d+)?([/?#]|$)/iu.test(q)
    || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?([/?#]|$)/.test(q) || /^\[[0-9a-f:.]+\](:\d+)?([/?#]|$)/i.test(q));

  let sugQ = '';
  let sugHist = [];
  // Прошлые запросы из истории и подсказки поисковой системы («пр» → «привет»).
  let sugPast = [];
  let sugRemote = { q: '', items: [] };
  let sugItems = [];
  let sugSel = 0;
  let sugTimer;
  let sugAsked = -1000;
  // Что набрано руками: стрелки подставляют в поле выбранную подсказку, а строка
  // самого запроса возвращает набранное. Пока ходят стрелками, список не перестраивается.
  let sugTyped = '';
  let sugNav = false;
  // Чьи подсказки: адресной строки или поиска новой вкладки (ui/newtab.js).
  let sugSrc = inp;
  function updateSug(src = inp) {
    sugSrc = src;
    sugTyped = src.value;
    sugNav = false;
    const q = src.value.trim();
    sugQ = q;
    if (!q) { hideSug(); return; }
    // Буква после паузы уходит сразу, а не через 40 мс; чаще — только последняя.
    clearTimeout(sugTimer);
    const ask = () => { sugAsked = performance.now(); send({ cmd: 'suggest', q }); };
    const wait = 40 - (performance.now() - sugAsked);
    if (wait > 0) sugTimer = setTimeout(ask, wait); else ask();
    renderSug();
    // Подсказки — раньше: страница для новой вкладки готовится, пока их читают.
    warm();
  }
  // На пустой вкладке сейчас откроют сайт: Rust готовит для него страницу заранее
  // (src/app/warm.rs). Повтор только продлевает ей жизнь, поэтому не чаще раза в 10 с.
  let warmTab = 0;
  let warmAt = 0;
  function warm() {
    const t = activeTab();
    if (!t || t.url !== NEWTAB) return;
    const now = performance.now();
    if (warmTab === t.id && now - warmAt < 10000) return;
    warmTab = t.id;
    warmAt = now;
    send({ cmd: 'warm' });
  }
  const sugHost = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return ''; } };
  // Набранное — как есть, дописанное подсказкой — жирным.
  function sugTitle(t, q) {
    const head = t.slice(0, q.length);
    return t.length > q.length && head.toLowerCase() === q.toLowerCase() ? `${esc(head)}<b>${esc(t.slice(q.length))}</b>` : esc(t);
  }
  function renderSug() {
    const q = sugQ;
    if (!q) { hideSug(); return; }
    const low = q.toLowerCase();
    const url = looksLikeUrl(q);
    const items = [];
    if (url) items.push({ kind: 'go', ic: 'globe', title: q, sub: 'Перейти', input: q });
    items.push({ kind: 'search', ic: 'search', title: q, sub: B.double_search ? `${searchEngineName(B)} + ИИ` : searchEngineName(B), input: q });
    // Запросы: сначала свои прошлые, потом системы. Ответ на прежний текст, пока
    // не пришёл новый, годится только там, где он продолжает набранное.
    const seen = new Set([low]);
    const queries = [];
    for (const s of sugPast) {
      if (queries.length >= 3) break;
      const l = s.toLowerCase();
      if (!seen.has(l)) { seen.add(l); queries.push({ text: s, past: true }); }
    }
    const fresh = sugRemote.q === q;
    for (const s of sugRemote.items) {
      if (queries.length >= 5) break;
      const l = s.toLowerCase();
      if (seen.has(l) || (!fresh && !l.startsWith(low))) continue;
      seen.add(l);
      queries.push({ text: s });
    }
    // Сайтов меньше, когда ждём подсказки системы: иначе список прыгал бы, когда они придут.
    const remote = B.search_suggest !== false && !url && B.search_engine !== 'custom';
    const sites = sugHist.slice(0, remote || queries.length ? 3 : 7).map((h) => ({ kind: h.kind, ic: h.kind === 'bookmark' ? 'star' : 'clock', title: h.title || h.url, sub: h.url.replace(/^https?:\/\/(www\.)?/, ''), input: h.url, fill: h.url }));
    // Набрали начало адреса сайта («you») — сайт сразу под первой строкой.
    const lead = sugHist.slice(0, sites.length).findIndex((h) => sugHost(h.url).startsWith(low));
    if (lead >= 0) items.push(...sites.splice(lead, 1));
    for (const s of queries) items.push({ kind: 'search', ic: s.past ? 'clock' : 'search', title: s.text, sub: '', input: s.text, fill: s.text, q: true });
    items.push(...sites);
    items.push({ kind: 'ai', ic: 'sparkles', title: 'Спросить ИИ', sub: q, input: q, kbd: 'Ctrl+Enter' });
    sugItems = items;
    sugSel = Math.min(Math.max(sugSel, 0), items.length - 1);
    $('#sug').innerHTML = items.map((it, i) =>
      `<div class="si${it.q ? ' q' : ''}${i === sugSel ? ' on' : ''}" data-i="${i}" role="option">${icon(it.ic)}<span class="st">${it.q ? sugTitle(it.title, q) : esc(it.title)}</span><span class="ss">${esc(it.sub)}</span>${it.kbd ? `<kbd>${it.kbd}</kbd>` : ''}</div>`).join('');
    showSug();
  }
  // Стрелки: выбранная подсказка встаёт в поле, как в других браузерах.
  function moveSel(step) {
    sugSel = (sugSel + step + sugItems.length) % sugItems.length;
    markSel();
    sugNav = true;
    const field = sugSrc;
    field.value = sugItems[sugSel]?.fill ?? sugTyped;
    field.setSelectionRange(field.value.length, field.value.length);
  }
  function positionSug() {
    const own = sugSrc === inp;
    const r = (own ? omni : newtab.anchor()).getBoundingClientRect();
    const w = Math.min(Math.max(r.width, own ? 460 : 0), innerWidth - 16);
    const left = Math.min(Math.max(8, r.left), innerWidth - 8 - w);
    const el = $('#sug');
    // Панель снизу — список над адресной строкой.
    const up = own && barDown();
    el.classList.toggle('up', up);
    el.style.width = Math.round(w) + 'px';
    const top = up ? r.top - 6 - el.offsetHeight : r.bottom + 6;
    Object.assign(el.style, { left: Math.round(left) + 'px', top: Math.round(top) + 'px' });
  }
  function showSug() {
    const el = $('#sug');
    positionSug();
    if (!el.classList.contains('on')) {
      el.classList.add('on', 'anim');
      setTimeout(() => el.classList.remove('anim'), ms(400) + 50);
      // Список под поиском новой вкладки не заходит на панель ИИ: её не прячем.
      if (sugSrc === inp) setOverlay('sug', true);
    }
  }
  function hideSug() {
    const el = $('#sug');
    if (el.classList.contains('on')) {
      el.classList.remove('on');
      if (overlayReasons.has('sug')) setOverlay('sug', false);
    }
    // Запрос подсказок мог уйти, а ответ прийти уже после Enter: он не должен
    // открыть список снова (под ним вырез в странице).
    clearTimeout(sugTimer);
    sugQ = '';
    sugHist = [];
    sugPast = [];
    sugRemote = { q: '', items: [] };
    sugSel = 0;
    sugNav = false;
  }
  const markSel = () => $$('.si', $('#sug')).forEach((e, i) => e.classList.toggle('on', i === sugSel));
  $('#sug').addEventListener('mousedown', (e) => {
    e.preventDefault();
    const row = e.target.closest('.si');
    if (row) runItem(sugItems[+row.dataset.i], e.altKey);
  });
  $('#sug').addEventListener('mousemove', (e) => {
    const row = e.target.closest('.si');
    if (row && +row.dataset.i !== sugSel) { sugSel = +row.dataset.i; markSel(); }
  });

  function onOmniKey(e) {
    sugSrc = e.currentTarget;
    if (mode === 'find') {
      if (e.key === 'Enter') { e.preventDefault(); find(e.shiftKey); }
      else if (e.key === 'Escape') { e.preventDefault(); inp.blur(); }
      return;
    }
    const open = $('#sug').classList.contains('on');
    if (e.key === 'ArrowDown' && open) { e.preventDefault(); moveSel(1); }
    else if (e.key === 'ArrowUp' && open) { e.preventDefault(); moveSel(-1); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const q = e.currentTarget.value.trim();
      if (!q) return;
      if (e.ctrlKey || e.metaKey) { askAi(q); return; }
      const fallback = looksLikeUrl(q) ? { kind: 'go', input: q } : { kind: 'search', input: q };
      runItem(open ? sugItems[sugSel] : fallback, e.altKey);
    } else if (e.key === 'Escape') {
      // Первый Esc возвращает исходный адрес (и закрывает подсказки), следующий — выходит из строки.
      e.preventDefault();
      const field = e.currentTarget;
      if (open) hideSug();
      if (field !== inp) { if (!open) field.blur(); return; }
      const url = shownUrl();
      dropDraft();
      if (inp.value !== url) { inp.value = url; inp.select(); } else inp.blur();
    }
  }
  function runItem(it, newTab) {
    if (!it) return;
    if (it.kind === 'ai') { askAi(it.input); return; }
    // Выбрали поиск, а набран адрес: «?» впереди просит именно искать.
    const input = it.kind === 'search' && looksLikeUrl(it.input) ? `? ${it.input}` : it.input;
    send(newTab ? { cmd: 'new_tab', input } : { cmd: 'navigate', input });
    if (it.kind === 'search' && B.double_search) send({ cmd: 'ai', open: true, query: it.input });
    if (sugSrc === inp) dropDraft();
    hideSug();
    sugSrc.blur();
  }
  function askAi(q, field = sugSrc) {
    if (field === inp) dropDraft();
    hideSug();
    field?.blur();
    askChat(q);
  }

  function renderDs() {
    const b = $('#dsBtn');
    const on = !!B.double_search;
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    const name = searchEngineName(B);
    b.title = on ? `Двойной поиск включён: ${name} + ИИ` : `Двойной поиск выключен: только ${name}`;
  }
  $('#dsBtn').addEventListener('click', () => {
    B.double_search = !B.double_search;
    renderDs();
    // Пока в строке набирают запрос, сообщение закрыло бы текст: видно и по кнопке, и по подсказкам.
    if (document.activeElement === inp) { if (sugQ) renderSug(); }
    else toast(B.double_search ? 'Двойной поиск включён' : 'Двойной поиск выключен');
    panels.sync();
    saveSettings(true);
  });
  $('#starBtn').addEventListener('click', () => send({ cmd: 'toggle_bookmark' }));

  // «Не усыплять»: вкладку не усыпят ни таймер, ни нехватка памяти, ни лимит живых вкладок.
  // Кружка горит и у вкладки, чей сайт в списке «не усыплять»: тогда она убирает сайт из списка.
  function renderAwake() {
    const t = activeTab();
    const b = $('#awakeBtn');
    const site = !!t?.site_no_sleep;
    const on = !!t?.no_sleep || site;
    b.hidden = !isPage(t);
    b.classList.toggle('on', on);
    b.setAttribute('aria-pressed', String(on));
    b.title = site ? 'Сайт не засыпает — снова усыплять на этом сайте' : on ? 'Вкладка не засыпает — разрешить сон' : 'Не усыплять вкладку';
  }
  $('#awakeBtn').addEventListener('click', () => {
    const t = activeTab();
    if (t) send({ cmd: t.site_no_sleep ? 'toggle_site_no_sleep' : 'toggle_no_sleep', id: t.id });
  });

  // ---------- поиск на странице ----------
  function startFind() {
    if (document.activeElement === inp) keepDraft();
    mode = 'find';
    hideSug();
    omni.classList.add('find');
    omni.classList.remove('empty');
    inp.placeholder = 'Найти на странице';
    inp.value = '';
    setIc('search');
    inp.focus();
  }
  function exitFind() {
    mode = 'url';
    omni.classList.remove('find', 'nf');
    inp.placeholder = 'Поиск или адрес';
    send({ cmd: 'find', q: '', backwards: false });
    // Ctrl+L из поиска на странице: в поле снова адрес (или набранное), а не запрос поиска.
    if (document.activeElement === inp) fillField();
    renderOmni();
  }
  let findTimer;
  function find(backwards) {
    clearTimeout(findTimer);
    const q = inp.value;
    if (!q) { omni.classList.remove('nf'); return; }
    findTimer = setTimeout(() => send({ cmd: 'find', q, backwards: !!backwards }), 60);
  }

  // ---------- панель ИИ ----------
  // Одна панель на оба ИИ: сверху Google AI Mode — нативная панель Rust на месте #aiBody,
  // под ним строка помощника (ui/helper.js). Просьбу к браузеру выполняет помощник, вопрос
  // уходит в Google (agentRoute в ui/agent.js). Кнопка «Помощник» открывает панель
  // без Google (chatOnly): он грузится, только когда ему есть вопрос. В окне инкогнито
  // панели нет, как и раньше: Rust отвечает на `ai` сообщением.
  let aiTimer = 0;
  // Панель на экране: открыта или ещё уезжает после закрытия.
  let aiShown = false;
  let chatOnly = false;
  let chat = null;
  const panelOpen = () => S.aiOpen || chatOnly;
  // Вопрос Google AI Mode в этой же панели. Идёт разговор — вопрос дописывается в него
  // (поле Google спрятано, в панели одна строка), нет — Google начинает новый.
  const askGoogle = (q) => send(S.aiOpen && S.aiChat ? { cmd: 'ai_ask', query: q } : { cmd: 'ai', open: true, query: q });
  // Google на экране: панель открыта, в ней разговор (стартовая страница AI Mode без
  // своего поля пуста — вместо неё «Чем помочь?»), и это не Настройки.
  const googleShown = () => S.aiOpen && S.aiChat && !isSettings(activeTab());
  function chatView() {
    if (!chat) chat = panels.helperPanel($('#aiChat'), { toGoogle: askGoogle });
    return chat;
  }
  function renderAi() {
    if (S.aiOpen) chatOnly = false;
    const open = panelOpen();
    if (open && !aiShown) wa.aiOpened();
    $('#aiBtn').classList.toggle('on', open);
    $('#aiBtn').title = open ? 'Закрыть панель ИИ (Ctrl+K)' : 'ИИ: спросить или попросить сделать (Ctrl+K)';
    const help = $('#ntHelp');
    if (help) {
      help.classList.toggle('on', open);
      help.title = open ? 'Закрыть панель ИИ' : 'Помощник: скажите своими словами, что сделать';
    }
    // В Настройках Google спрятан (его прячет и Rust): вся панель — помощнику.
    $('#ai').classList.toggle('g', googleShown());
    if (open === aiShown) { googleReady(); return; }
    aiShown = open;
    clearTimeout(aiTimer);
    aiTimer = 0;
    aiReady = false;
    $('#aiBody').classList.remove('ready');
    app.classList.remove('ai-closing');
    if (!open && speed()) {
      // Нативная панель уже спрятана (ai: null в layout); её место уезжает тем же
      // движением, что и выезжало, и только потом страница занимает освободившееся.
      app.classList.add('ai-closing');
      queueLayout();
      aiTimer = setTimeout(() => { aiTimer = 0; app.classList.remove('ai-open', 'ai-closing'); queueLayout(); }, ms(420));
      return;
    }
    app.classList.toggle('ai-open', open);
    if (open) chatView();
    queueLayout();
    // Нативная панель появляется, когда закончится анимация выезда.
    if (open) aiTimer = setTimeout(() => { aiTimer = 0; googleReady(); }, ms(420));
  }
  // Google встаёт на место #aiBody, когда панель выехала и ему есть что показать.
  // Скелетон под готовой панелью не виден: прячем, чтобы его анимация не перерисовывала окно каждый кадр.
  function googleReady() {
    const want = googleShown() && aiShown && !aiTimer;
    if (want === aiReady) return;
    aiReady = want;
    $('#aiBody').classList.toggle('ready', want);
    queueLayout();
  }
  function closeAi() {
    chatOnly = false;
    if (S.aiOpen) send({ cmd: 'ai', open: false });
    else renderAi();
  }
  // Панель со строкой помощника; Google в ней — как было.
  function openChat() {
    if (!panelOpen()) { chatOnly = true; renderAi(); }
    chatView().opened();
  }
  // Просьба или вопрос из адресной строки, поиска новой вкладки или Ctrl+K.
  function askChat(q) {
    if (INCOGNITO) { askGoogle(q); return; }
    const c = chatView();
    if (!panelOpen()) { chatOnly = true; renderAi(); }
    c.ask(q);
  }
  function toggleAi() {
    if (panelOpen()) { closeAi(); return; }
    const field = document.activeElement;
    const typed = (field === inp && mode === 'url') || field === newtab.input ? field.value.trim() : '';
    if (typed) { askAi(typed, field); return; }
    // На странице поиска DuckDuckGo — её запрос.
    const u = parseUrl(activeTab()?.url || '');
    const q = isDdg(u) ? searchQ(u) || '' : '';
    send({ cmd: 'ai', open: true, query: q || null });
  }
  $('#aiBtn').addEventListener('click', toggleAi);
  $('#aiClose').addEventListener('click', closeAi);
  $('#aiPop').addEventListener('click', () => send({ cmd: 'ai_pop_out' }));
  // Новый разговор: Google забывает переписку, панель — снова «Чем помочь?».
  $('#aiNew').addEventListener('click', () => {
    chatView().reset();
    send({ cmd: 'ai_new' });
  });

  $('#aiResizer').addEventListener('pointerdown', (e) => {
    const bar = e.currentTarget;
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('drag');
    const move = (ev) => {
      A.aiWidth = Math.round(clamp(innerWidth - ev.clientX - 10, 280, innerWidth * 0.65, 400));
      root.style.setProperty('--ai-w', A.aiWidth + 'px');
    };
    const up = () => {
      bar.classList.remove('drag');
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      bar.removeEventListener('pointercancel', up);
      panels.sync();
      saveSettings();
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
  });

  // ---------- окно ----------
  document.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const edge = e.target.closest('[data-edge]');
    if (edge && !MAC) { send({ cmd: 'resize_window', dir: edge.dataset.edge }); return; }
    // Mac: полоса под кнопками окна, когда панель снизу или откреплена (styles.css), двигает окно.
    const strip = MAC && e.clientY < 30 && e.target.classList.contains('main');
    if ((!strip && !e.target.closest('[data-drag]')) || e.target.closest('button,input,textarea,select,.tab,.omni,[data-nodrag]')) return;
    send(e.detail === 2 ? { cmd: 'window', action: 'maximize' } : { cmd: 'window', action: 'drag' });
  });
  $('#wc').addEventListener('click', (e) => {
    const b = e.target.closest('[data-win]');
    if (b) send({ cmd: 'window', action: b.dataset.win });
  });
  // Значки кнопок окна нарисованы в пикселях экрана (capIcon): при смене масштаба
  // (окно перетащили на другой монитор) их нужно нарисовать заново.
  function renderCaps() {
    $('[data-win=maximize]').dataset.cap = S.maximized ? 'restore' : 'max';
    for (const b of $$('[data-cap]', $('#wc'))) b.innerHTML = capIcon(b.dataset.cap);
    alignCaps();
  }
  // На 125% и 150% кнопка может стоять на дробном пикселе экрана (окно шириной 1281 px и т. п.):
  // сдвигаем начало viewBox на эту дробь, и линии снова попадают в центры пикселей.
  let capsQueued = false;
  function alignCaps() {
    if (capsQueued) return;
    capsQueued = true;
    requestAnimationFrame(() => {
      capsQueued = false;
      const d = devicePixelRatio || 1;
      for (const svg of $$('svg.cap', $('#wc'))) {
        const r = svg.getBoundingClientRect();
        if (!r.width) continue;
        const frac = (v) => +(((v * d) % 1 + 1) % 1).toFixed(3);
        svg.setAttribute('viewBox', `${frac(r.left)} ${frac(r.top)} ${16 * d} ${16 * d}`);
      }
    });
  }
  addEventListener('resize', alignCaps);
  new ResizeObserver(alignCaps).observe($('#wc'));
  (function watchScale() {
    matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => { renderCaps(); watchScale(); }, { once: true });
  })();
  // «Назад», «Вперёд» и «Обновить» — в любом месте панели.
  for (const b of $$('#nav [data-act]')) b.addEventListener('click', () => send({ cmd: b.dataset.act }));

  // ---------- горячие клавиши (когда фокус в интерфейсе) ----------
  function keyAction(e) {
    // На Mac сочетания (с ⌘) ловит само приложение раньше интерфейса: src/mac/keys.rs.
    if (MAC) return null;
    // AltGr на Windows приходит как Ctrl+Alt: это ввод символа (# { [ @ ł), а не сочетание.
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey && !e.getModifierState('AltGraph');
    const c = e.code;
    if (c === 'Escape' && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) return 'task_manager';
    if (A.overview !== false) {
      const k = A.overviewKey;
      if (k === 'tick' ? mod && !e.shiftKey && c === 'Backquote' : k === 'f4' ? c === 'F4' && !mod && !e.altKey && !e.shiftKey : mod && e.shiftKey && c === 'KeyE') return 'overview';
    }
    if (mod && e.shiftKey && c === 'KeyT') return 'restore_tab';
    if (mod && !e.shiftKey && c === 'KeyT') return 'new_tab';
    if (mod && !e.shiftKey && c === 'KeyN') return 'new_window';
    if (mod && e.shiftKey && c === 'KeyN') return 'new_incognito_window';
    if (mod && c === 'KeyW') return 'close_tab';
    if (mod && c === 'Tab') return e.shiftKey ? 'prev_tab' : 'next_tab';
    if (mod && c === 'KeyL') return 'focus_omnibox';
    if (mod && c === 'KeyK') return 'toggle_ai';
    if (mod && e.shiftKey && c === 'KeyA') return 'quick_search';
    if (mod && c === 'KeyF') return 'find';
    if (mod && c === 'KeyD') return 'bookmark';
    if (mod && e.shiftKey && c === 'KeyB') return 'bookmarks_bar';
    if (mod && c === 'KeyJ') return 'downloads';
    if (mod && !e.shiftKey && c === 'KeyH') return 'history';
    if ((mod && e.shiftKey && c === 'KeyR') || (c === 'F5' && (mod || e.shiftKey))) return 'hard_reload';
    if ((mod && c === 'KeyR') || c === 'F5') return 'reload';
    if ((c === 'F12' && !mod && !e.altKey && !e.shiftKey) || (mod && e.shiftKey && c === 'KeyI')) return 'devtools';
    if (mod && !e.shiftKey && c === 'KeyU') return 'view_source';
    if (mod && !e.shiftKey && c === 'KeyP') return 'print';
    if (mod && !e.shiftKey && c === 'KeyM') return 'mute';
    if (mod && (c === 'Equal' || c === 'NumpadAdd')) return 'zoom_in';
    if (mod && (c === 'Minus' || c === 'NumpadSubtract')) return 'zoom_out';
    if (mod && !e.shiftKey && (c === 'Digit0' || c === 'Numpad0')) return 'zoom_reset';
    if (c === 'F11' && !mod && !e.altKey && !e.shiftKey) return 'fullscreen';
    if (mod && c === 'Comma') return 'settings';
    // Ctrl+Alt+стрелки — соседнее рабочее пространство (раньше Alt+стрелок).
    if ((e.ctrlKey || e.metaKey) && e.altKey && !e.shiftKey && c === 'ArrowLeft') return 'prev_space';
    if ((e.ctrlKey || e.metaKey) && e.altKey && !e.shiftKey && c === 'ArrowRight') return 'next_space';
    if (e.altKey && c === 'ArrowLeft') return 'back';
    if (e.altKey && c === 'ArrowRight') return 'forward';
    if (mod && /^Digit[1-9]$/.test(c)) return 'tab_' + c.slice(5);
    return null;
  }
  document.addEventListener('keydown', (e) => {
    if (extensionPrompt.open || qs.key(e) || ov.key(e)) return;
    const a = keyAction(e);
    if (a) {
      if (overlayReasons.has('onb') && a !== 'reload') { e.preventDefault(); return; }
      e.preventDefault();
      e.stopPropagation();
      hotkey(a);
      return;
    }
    if (e.key === 'Escape' && dl.isOpen()) { e.preventDefault(); dl.close(); return; }
    if (e.key === 'Escape' && upd.isOpen()) { e.preventDefault(); upd.close(); return; }
    // Esc в строке помощника закрывает панель ИИ, а не открытые рядом Настройки.
    if (e.key === 'Escape' && panelOpen() && $('#aiChat').contains(document.activeElement)) { e.preventDefault(); closeAi(); return; }
    if (e.key === 'Escape' && panels.isOpen() && document.activeElement !== inp) { e.preventDefault(); panels.close(); }
  }, true);
  function hotkey(a) {
    if (a !== 'quick_search') qs.close();
    bk.close();
    if (a !== 'overview') ov.close();
    tm.close();
    bm.close();
    if (a !== 'downloads' && dl.isOpen()) dl.close();
    if (upd.isOpen()) upd.close();
    switch (a) {
      case 'focus_omnibox': if (mode === 'find') exitFind(); revealSide(); inp.focus(); inp.select(); break;
      case 'toggle_ai': toggleAi(); break;
      // На вкладке истории Ctrl+F ищет в самой истории.
      case 'find':
        if (isHistory(activeTab())) hist.focus();
        else if (isDownloads(activeTab())) dp.focus();
        else { revealSide(); startFind(); }
        break;
      case 'quick_search': toggleQuick(); break;
      case 'overview': toggleOverview(); break;
      case 'settings': openSettings(); break;
      case 'history': if (!overlayReasons.has('onb')) openHistory(); break;
      case 'downloads': if (!overlayReasons.has('onb')) dl.toggle(); break;
      case 'bookmarks_bar': bm.close(); setBookmarksBar(A.bookmarksBar === false); break;
      default: send({ cmd: 'hotkey', action: a });
    }
  }
  $('#extensionsBtn').addEventListener('click', () => openSettings('extensions'));
  $('#setBtn').addEventListener('click', () => { dl.close(); upd.close(); openSettings(); });

  // ---------- мини-приложения (ui/webapps.js) ----------
  wa = createWebApps({
    esc, send, ms, speed, toast, queueLayout, saveSettings, closeAi,
    get A() { return A; },
    get B() { return B; },
    incognito: INCOGNITO,
    favHtml: (u) => favHtml(u),
    refresh() { wa.render(); panels.sync(); },
    // Открытая страница: её можно добавить в список одним щелчком.
    pageUrl: () => { const t = activeTab(); return isPage(t) ? t.url : ''; },
  });

  // ---------- настройки и приветствие (ui/settings.js) ----------
  const panels = createPanels({
    get A() { return A; },
    get B() { return B; },
    PRESETS, ACCENTS, DEFAULTS, orderOf,
    // Цвет из CSS (переменная темы) — в #rrggbb для палитры.
    cssHex(css) { probe.style.color = css; return toHex(getComputedStyle(probe).color); },
    esc, send, toast, swap, ms, speed, setOverlay, copyText, setA, mergeAppearance, keepNetBtn,
    // Для ИИ-помощника (ui/agent.js): вкладки этого окна и поиск на странице.
    incognito: INCOGNITO,
    // Вопрос ИИ помощника, который не про браузер, — в Google, в ту же панель.
    askGoogle: (q) => askGoogle(q),
    tabs: () => S.tabs,
    activeId: () => S.active,
    findOnPage(q) { startFind(); inp.value = q; find(false); },
    openExtension: (id) => openExtensionFrom(id, $('#extensionsBtn')),
    cssLoads, cssCut: () => cssCut,
    system: () => SYS,
    update: () => upd.state(),
    answers: ans,
    translate: tr,
    perms: pm,
    webApps: wa,
    passwords: pw,
    adblock: ab,
    shield: sh,
    openUpdate() { dl.close(); upd.open(); },
    openNotes() { dl.close(); upd.openNotes(); },
    closeSettings,
    openHistory: (own) => openHistory(null, own),
    // «Настроить страницу» из настроек: новая вкладка откроется сразу в правке.
    customizeBar: (what) => bk.open(what),
    customizeNewtab() { wantTune = true; send({ cmd: 'new_tab' }); },
    // Шаг приветствия «Сделайте Bastion своим»: правим саму новую вкладку и панель, они видны рядом.
    // Bastion открыли ссылкой — новой вкладки на экране нет: откроем её, правка начнётся в ней.
    guide: newtab.guide,
    // Функции с кнопками на панели (ui/features.js).
    bar: { list: () => barList(), set: (list) => setBar(list), usual: () => barDerived(DEFAULTS) },
    warp: wp,
    barReady: bk.ready,
    needNewtab(then) { wantGuide = then; if (then) send({ cmd: 'new_tab' }); },
    openTasks: () => send({ cmd: 'open_tasks' }),
    openSettings: (section) => openSettings(section),
    openDownloads: () => openDownloads(),
    applyAppearance,
    saveSettings,
    refresh() { renderDs(); wa.render(); panels.sync(); },
    resetAppearance() { A = { ...DEFAULTS, aiWidth: A.aiWidth, webappsWidth: A.webappsWidth, webappsLast: A.webappsLast, netBtnKept: A.netBtnKept, ntLayout: A.ntLayout }; applyAppearance(); },
  });

  // ---------- вкладка настроек ----------
  // Кнопка, Ctrl+, и #settings:раздел: вкладка настроек одна. Rust переходит на неё
  // или открывает рядом с активной, а раздел покажем, когда она станет активной.
  let wantSection = null;
  function openSettings(section) {
    pw.close();
    if (isSettings(activeTab())) { panels.open(section); return; }
    wantSection = section || null;
    send({ cmd: 'open_settings' });
  }
  function closeSettings() {
    const t = S.tabs.find(isSettings);
    if (t) send({ cmd: 'close_tab', id: t.id });
  }
  function renderSettings() {
    if (isSettings(activeTab())) {
      panels.open(wantSection);
      wantSection = null;
    } else {
      panels.hide();
    }
  }

  // ---------- вкладка истории ----------
  // Ctrl+H, ссылка на новой вкладке, кнопка в настройках и #history[:запрос]: вкладка
  // истории одна, Rust переходит на неё или открывает рядом с активной. Историю может
  // заменить расширение; `own` (кнопка в настройках) — всё равно своя.
  let wantHistory = null;
  function openHistory(q, own) {
    if (isHistory(activeTab())) { hist.focus(q); return; }
    wantHistory = q || null;
    send({ cmd: 'open_history', own: !!own });
  }

  // ---------- вкладка загрузок ----------
  // «Все загрузки» в списке у кнопки, кнопка в настройках и #downloads:all: вкладка
  // загрузок одна, Rust переходит на неё или открывает рядом с активной.
  function openDownloads() {
    dl.close();
    if (isDownloads(activeTab())) { dp.focus(); return; }
    send({ cmd: 'open_downloads' });
  }

  let openExtensionId = null;
  let extensionActions = [];
  function openExtensionFrom(id, button) {
    const { x, y, width: w, height: h } = button.getBoundingClientRect();
    send({ cmd: 'extension_open', id, anchor: { x, y, w, h } });
  }
  function renderExtensionActions(items) {
    const holder = $('#extensionActions');
    const actions = items.filter((item) => item.enabled && item.can_open);
    if (JSON.stringify(extensionActions) === JSON.stringify(actions)) return;
    extensionActions = actions;
    const buttons = new Map(Array.from(holder.children, (button) => [button.dataset.extensionAction, button]));
    for (const item of actions) {
      let button = buttons.get(item.id);
      if (!button) {
        button = document.createElement('button');
        button.type = 'button';
        button.className = 'ib extension-action';
        button.dataset.extensionAction = item.id;
        holder.append(button);
      }
      buttons.delete(item.id);
      button.title = item.name;
      button.setAttribute('aria-label', item.name);
      button.setAttribute('aria-pressed', String(openExtensionId === item.id));
      if (item.icon) {
        const image = document.createElement('img');
        image.src = item.icon;
        image.alt = '';
        button.replaceChildren(image);
      } else {
        button.innerHTML = icon('puzzle');
      }
    }
    for (const button of buttons.values()) button.remove();
    holder.hidden = !actions.length;
  }
  $('#extensionActions').addEventListener('click', (event) => {
    const button = event.target.closest('[data-extension-action]');
    if (button) openExtensionFrom(button.dataset.extensionAction, button);
  });
  document.addEventListener('pointerdown', (event) => {
    if (openExtensionId && !event.target.closest('[data-extension-action]')) send({ cmd: 'extension_popup_close' });
  }, true);

  // Кнопка браузера привязана к адресу карточки официального магазина:
  // Chrome Web Store или магазина Firefox (addons.mozilla.org).
  let extensionInstallBusy = false;
  let knownExtensionIds = null;
  function chromeStoreId(raw) {
    try {
      const url = new URL(raw);
      if (url.origin !== 'https://chromewebstore.google.com' || url.username || url.password) return null;
      return /^\/detail\/(?:[^/]+\/)?([a-p]{32})$/.exec(url.pathname)?.[1] || null;
    } catch { return null; }
  }
  // Как addon_slug в src/app/extensions/firefox.rs: /ru/firefox/addon/<slug>/ (язык можно не указывать).
  function firefoxAddonSlug(raw) {
    try {
      const url = new URL(raw);
      if (url.origin !== 'https://addons.mozilla.org' || url.username || url.password) return null;
      return /^\/(?:[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,4})?\/)?firefox\/addon\/([A-Za-z0-9._~@+%-]{1,200})\/?$/.exec(url.pathname)?.[1] || null;
    } catch { return null; }
  }
  function storeInstall(raw) {
    const id = chromeStoreId(raw);
    if (id) return { cmd: 'extension_install', id };
    const slug = firefoxAddonSlug(raw);
    return slug ? { cmd: 'firefox_addon_install', slug } : null;
  }
  function renderChromeInstall() {
    const button = $('#chromeExtensionInstall');
    button.hidden = SYS.platform !== 'windows' || SYS.tor || !storeInstall(activeTab()?.url);
    button.disabled = extensionInstallBusy;
    button.classList.toggle('busy', extensionInstallBusy);
    $('#chromeExtensionLabel').textContent = extensionInstallBusy ? 'Загрузка…' : 'Установить в Bastion';
  }
  $('#chromeExtensionInstall').addEventListener('click', () => {
    const install = storeInstall(activeTab()?.url);
    if (install && !extensionInstallBusy) send(install);
  });

  const extensionPrompt = $('#extensionPrompt');
  function openExtensionPrompt(info) {
    $('#extensionPromptName').textContent = info.name;
    // Расширение для Firefox на API, которых в движке Chromium нет.
    const unsupported = info.unsupported || [];
    $('#extensionPromptUnsupported').textContent = unsupported.length ? `Не заработает в Bastion: ${unsupported.join(', ')}.` : '';
    $('#extensionPromptUnsupported').hidden = !unsupported.length;
    const hosts = info.hosts || [];
    const permissions = info.permissions || [];
    const allSites = hosts.includes('<all_urls>') || hosts.includes('*://*/*');
    $('#extensionPromptAccess').hidden = !hosts.length && !permissions.length;
    $('#extensionPromptAccess').open = !!hosts.length;
    $('#extensionPromptHosts').textContent = allSites ? 'Доступ к страницам всех сайтов' : hosts.join(', ');
    $('#extensionPromptHosts').hidden = !hosts.length;
    $('#extensionPromptPermissions').textContent = permissions.join(', ');
    $('#extensionPromptPermissions').hidden = !permissions.length;
    extensionPrompt.returnValue = 'cancel';
    setOverlay('extension-consent', true);
    extensionPrompt.showModal();
  }
  extensionPrompt.addEventListener('close', () => {
    setOverlay('extension-consent', false);
    send({ cmd: 'extension_install_confirm', install: extensionPrompt.returnValue === 'install' });
  });

  // ---------- приём сообщений из Rust ----------
  function render() {
    if (activeTab()?.url !== NEWTAB) warmTab = 0;
    renderSpaces();
    renderTabs();
    renderContent();
    renderLoader();
    renderOmni();
    zm.render(activeTab());
    renderChromeInstall();
    renderAwake();
    pw.render(activeTab());
    renderAi();
    wa.render();
    renderSettings();
    snap.sync();
    tm.sync();
    isl.sync();
    tmem.sync();
    qs.sync();
    ov.sync();
  }
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const sitesIn = (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : []);
  let firstSettings = true;
  const handlers = {
    settings(m) {
      const s = m.settings || {};
      A = { ...DEFAULTS, ...(isObj(s.appearance) ? s.appearance : {}) };
      B = { double_search: s.double_search !== false, proxy_mode: s.proxy_mode === 'custom' ? 'custom' : 'warp', proxy_custom: s.proxy_custom || '', proxy_bypass: sitesIn(s.proxy_bypass), warp_ipv6: !!s.warp_ipv6, tor_mode: s.tor_mode || 'auto', tor_bridges: s.tor_bridges || '', tor_stop: !!s.tor_stop, ai_new_chat: s.ai_new_chat !== false, ai_google_header: !!s.ai_google_header, newtab_frequent: s.newtab_frequent !== false, newtab_single: s.newtab_single !== false, restore_tabs: s.restore_tabs !== false, start_maximized: !!s.start_maximized, download_dir: typeof s.download_dir === 'string' ? s.download_dir : '', sleep_minutes: s.sleep_minutes ?? 5, live_tabs: s.live_tabs ?? 3, low_memory_sleep: !!s.low_memory_sleep, no_sleep_sites: sitesIn(s.no_sleep_sites), game_mode: s.game_mode !== false, game_apps: sitesIn(s.game_apps), game_ignore: sitesIn(s.game_ignore), onboarded: !!s.onboarded, force_dark: !!s.force_dark, check_updates: s.check_updates !== false, offer_updates: s.offer_updates !== false, strip_tracking: s.strip_tracking !== false, crash_reports: s.crash_reports !== false, usage_stats: s.usage_stats !== false, adblock: s.adblock !== false, adblock_updates: s.adblock_updates !== false, adblock_cookies: s.adblock_cookies !== false, sponsor: s.sponsor !== false, sponsor_kinds: s.sponsor_kinds || [], shield: s.shield !== false, shield_recorders: s.shield_recorders !== false, shield_allowed: s.shield_allowed || [], shield_counters: s.shield_counters !== false, shield_telemetry: s.shield_telemetry !== false, shield_beacons: !!s.shield_beacons, shield_gpc: s.shield_gpc !== false, shield_cookies: s.shield_cookies !== false, shield_traits: s.shield_traits !== false, shield_fonts: !!s.shield_fonts, shield_ip: s.shield_ip !== false, shield_stats: s.shield_stats !== false, shield_replay: !!s.shield_replay, shield_ignore: s.shield_ignore || [], shield_dot: s.shield_dot !== false, shield_audio: s.shield_audio || null, shield_gpu: s.shield_gpu || 0, shield_cores: s.shield_cores || 8, shield_memory: s.shield_memory || 8, shield_screen: s.shield_screen || '1920x1080', shield_voices: !!s.shield_voices, shield_timezone: s.shield_timezone || '', shield_canvas: s.shield_canvas || 'default', shield_device: s.shield_device || 'default', shield_language: s.shield_language || '', shield_webrtc: !!s.shield_webrtc, shield_stay: !!s.shield_stay, shield_deaf: !!s.shield_deaf, shield_edge: s.shield_edge !== false, shield_window: s.shield_window || 'hide', shield_trail: s.shield_trail || 'trackers', shield_origin: s.shield_origin !== false, shield_prompts: s.shield_prompts !== false, shield_forget: !!s.shield_forget, shield_help: s.shield_help !== false, search_suggest: s.search_suggest !== false, helper_ai: s.helper_ai !== false, beta: typeof s.beta === 'boolean' ? s.beta : null, gpu: s.gpu || 'auto', ui_cpu: !!s.ui_cpu, discord: !!s.discord, discord_show: s.discord_show || 'app', discord_text: s.discord_text || '', discord_time: s.discord_time !== false, search_engine: s.search_engine || 'duckduckgo', search_custom: s.search_custom || '', user_agent: s.user_agent || 'default', user_agent_custom: s.user_agent_custom || '', referer: s.referer || 'default', referer_custom: s.referer_custom || '' };
      tr.onSettings(s.translate);
      wa.onSettings(s);
      applyAppearance();
      wp.sync();
      wa.render();
      if (firstSettings) {
        // #settings:раздел, #onb:шаг, #downloads[:all], #update[:install|:notes|:current], #answers, #translate[:menu|:revert], #history[:запрос], #tasks
        // или #import:браузер (сразу начать перенос) — только для разработки (debug-сборка).
        const [screen, arg] = location.hash.slice(1).split(':');
        if (screen === 'settings') openSettings(arg);
        else if (screen === 'onb') panels.openOnboarding(+arg || 0);
        else if (screen === 'import') { openSettings('data'); panels.importSoon(arg); }
        else if (screen === 'downloads') { if (arg === 'all') openDownloads(); else dl.open(); }
        else if (screen === 'update') upd.openSoon(arg);
        else if (screen === 'answers') ans.openSoon();
        else if (screen === 'translate') tr.debug(arg);
        else if (screen === 'history') openHistory(arg);
        else if (screen === 'tasks') send({ cmd: 'open_tasks' });
        else if (!B.onboarded && !INCOGNITO) panels.openOnboarding();
      }
      firstSettings = false;
    },
    // Список сайтов «не усыплять» поменял Rust: меню вкладки или чистка вписанного.
    no_sleep_sites(m) {
      B.no_sleep_sites = sitesIn(m.sites);
      panels.sync();
    },
    state(m) {
      Object.assign(S, {
        tabs: Array.isArray(m.tabs) ? m.tabs : [],
        groups: Array.isArray(m.groups) ? m.groups : [],
        spaces: Array.isArray(m.spaces) ? m.spaces : [],
        space: m.space ?? null,
        active: m.active,
        aiOpen: !!m.ai_open,
        aiChat: !!m.ai_chat,
        canRestore: !!m.can_restore,
        // Плитки приходят только для новой вкладки (null — открыта страница).
        topSites: Array.isArray(m.top_sites) ? m.top_sites : S.topSites,
        split: m.split && typeof m.split === 'object' ? m.split : null,
      });
      hp.prune(new Set(S.tabs.map((t) => t.id)));
      wa.onState(m.web_apps);
      render();
    },
    suggestions(m) {
      if (m.q !== sugQ || mode !== 'url' || document.activeElement !== sugSrc) return;
      sugHist = m.items || [];
      sugPast = m.searches || [];
      if (!sugNav) renderSug();
    },
    agent_reply(m) { panels.agentReply(m); },
    // Цвета страницы Google: панель красится в них и выглядит с ответом одним целым.
    ai_look(m) {
      const rgb = (c) => (typeof c === 'string' && /^rgb\(\d{1,3}, \d{1,3}, \d{1,3}\)$/.test(c) ? c : '');
      const ai = $('#ai');
      if (!rgb(m.bg) || !rgb(m.text)) return;
      for (const [name, value] of [['--ai-bg', m.bg], ['--ai-text', m.text], ['--ai-field', m.field], ['--ai-edge', m.edge]]) {
        if (rgb(value)) ai.style.setProperty(name, value);
        else ai.style.removeProperty(name);
      }
      ai.classList.add('tint');
    },
    completions(m) {
      if (m.q !== sugQ || mode !== 'url' || document.activeElement !== sugSrc) return;
      sugRemote = { q: m.q, items: m.items || [] };
      if (!sugNav) renderSug();
    },
    extensions(m) {
      panels.onExtensions(m);
      if (m.error) return;
      renderExtensionActions(m.items);
      const ids = new Set(m.items.map((item) => item.id));
      if (knownExtensionIds && m.items.some((item) => !knownExtensionIds.has(item.id))) {
        const button = $('#extensionsBtn');
        button.classList.remove('extension-added');
        void button.offsetWidth;
        button.classList.add('extension-added');
      }
      knownExtensionIds = ids;
    },
    extension_popup(m) {
      openExtensionId = m.id;
      for (const button of $('#extensionActions').children) {
        button.setAttribute('aria-pressed', String(button.dataset.extensionAction === openExtensionId));
      }
    },
    extension_install_state(m) { extensionInstallBusy = m.busy; renderChromeInstall(); panels.onInstall(m.busy); },
    extension_gallery(m) { panels.onGallery(m); },
    extension_install_prompt(m) { openExtensionPrompt(m.info); },
    proxy(m) { wp.onState(m); panels.onProxy(m); },
    warp_log(m) { wp.onLog(m); },
    hotkey(m) { hotkey(m.action); },
    find(m) { omni.classList.toggle('nf', !m.found); },
    toast(m) { toast(m.text); },
    window(m) {
      S.maximized = !!m.maximized;
      app.classList.toggle('max', S.maximized);
      app.classList.toggle('mac-full', MAC && !!m.fullscreen);
      $('[data-win=maximize]').title = S.maximized ? 'Восстановить' : 'Развернуть';
      renderCaps();
    },
    system(m) { SYS = { ...SYS, ...(m.status || {}) }; panels.onSystem(); newtab.onSystem(); renderChromeInstall(); $('#extensionsBtn').hidden = SYS.platform !== 'windows' || !!SYS.tor; configureIsland(); },
    imported(m) { panels.onImported(m); newtab.onImported(m); },
    installed(m) { panels.onInstalled(m); },
    downloads(m) { dl.onList(m); isl.onDownloads(m); dp.onList(m); },
    download_progress(m) { dl.onProgress(m); isl.onProgress(m); dp.onProgress(m); },
    downloads_trashed(m) { dp.onTrashed(m); },
    media(m) { isl.onMedia(m); },
    peek(m) { isl.onPeek(m); },
    update(m) { upd.onState(m); biv.onState(m); },
    update_offer() { upd.onOffer(); },
    update_notes(m) { upd.onNotes(m); },
    translate(m) { tr.onState(m); },
    snapshot(m) { snap.onMessage(m); },
    // Закрыли активную вкладку настроек: лист уходит плавно, потом Rust покажет страницу.
    settings_leave() { panels.leave(() => send({ cmd: 'settings_left' })); },
    app_link(m) { xap.onRequest(m); },
    permission_ask(m) { pm.onAsk(m); },
    permissions(m) { pm.onList(m); },
    cookies_done(m) { panels.cookiesDone(m); },
    password_state(m) { pw.onState(m); },
    password_record(m) { pw.onRecord(m); },
    password_generated(m) { pw.onGenerated(m); },
    password_offer(m) { pw.onOffer(m); },
    password_offer_done(m) { pw.onOfferDone(m); },
    password_offers_clear(m) { pw.onOffersClear(m); },
    password_fill_panel(m) { pw.onFillPanel(m); },
    password_field(m) { pw.onField(m); },
    password_sources(m) { pw.onSources(m); },
    adblock(m) { ab.onState(m); },
    shield(m) { sh.onState(m); },
    watchers(m) { sh.onWatchers(m); },
    watched(m) { ab.onWatched(m); },
    trouble(m) { hp.onTrouble(m); },
    face(m) { ab.onFace(m); },
    discord(m) { panels.onDiscord(m); },
    game(m) { panels.onGame(m); },
    blocked(m) { ab.onBlocked(m); },
    zoom(m) { zm.onZoom(m); },
    report_info(m) { panels.onReportInfo(m); },
    reported(m) { panels.onReported(m); },
    answers(m) { ans.onList(m); },
    report_file(m) { panels.onReportFile(m); },
    wallpaper(m) { panels.onWallpaper(m); },
    front(m) { Live.front(m); },
    weather(m) { newtab.onWeather(m); },
    history(m) { hist.onPage(m); },
    tasks(m) { tk.onData(m); tmem.onData(m); panels.onTasks(m); },
    quick(m) { qs.onResults(m); },
    thumbs(m) { ov.onThumbs(m); },
    history_count(m) { hist.onCount(m); },
    bookmarks(m) { bm.onList(m); },
    // Вкладку из другого окна отпустили над этим окном: её место в полосе — по точке.
    // Между двумя вкладками одной группы — она встаёт в эту группу.
    tab_drop(m) {
      const vertical = app.dataset.layout === 'side';
      const p = vertical ? m.y : m.x;
      const ahead = (x) => {
        const r = x.getBoundingClientRect();
        return (vertical ? r.top + r.height / 2 : r.left + r.width / 2) < p;
      };
      const tabs = $$('.tab:not(.out)', $('#tablist'));
      // Место — перед первой видимой вкладкой за точкой: спрятанные вкладки других
      // пространств своего места на экране не имеют.
      const after = tabs.find((x) => !x.classList.contains('wsx') && !ahead(x));
      const to = after ? tabs.indexOf(after) : tabs.length;
      const shown = $$(STRIP, $('#tablist'));
      const prev = shown.filter(ahead).pop();
      const next = shown.find((x) => !ahead(x));
      const g = prev?.classList.contains('tgrp') ? prev.dataset.g : prev?.dataset.g;
      const group = g && !prev.classList.contains('gc') && next?.classList.contains('tab') && next.dataset.g === g ? +g : null;
      send({ cmd: 'adopt_tab', id: m.id, to, group });
    },
    // Пространство только что создали («+», «Переместить в новое пространство») — сразу
    // его меню: назвать, выбрать значок и цвет. Сверху переключатель мог ещё не появиться.
    space_created(m) {
      requestAnimationFrame(() => {
        const b = $(`#spList .sp[data-s="${+m.id}"]`);
        const r = b && !$('#spaces').hidden ? b.getBoundingClientRect() : null;
        if (A.layout === 'side' && r) { revealSide(); tm.openSpace(+m.id, r.left, r.top - 4, true); } else if (r) tm.openSpace(+m.id, r.left, r.bottom + 4, true);
        else tm.openSpace(+m.id, 80, 60, true);
      });
    },
    // Группу только что создали из меню вкладки — сразу её меню: назвать и выбрать цвет.
    group_created(m) {
      const lab = $(`#tablist .tgrp[data-g="${+m.id}"]`);
      if (!lab) return;
      const r = lab.getBoundingClientRect();
      tm.openGroup(+m.id, r.left, r.bottom + 4, true);
    },
  };
  window.bastion = Object.freeze({
    recv(msg) {
      try { handlers[msg?.type]?.(msg); } catch (err) { console.error(err); }
    },
  });

  // ---------- старт ----------
  fillIcons();
  renderCaps();
  applyAppearance();
  render();
  send({ cmd: 'ready' });
})();
