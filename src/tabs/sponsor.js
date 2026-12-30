// Пропуск рекламных вставок в роликах YouTube (см. sponsor.rs). Стоит в страницах вкладок
// раньше скриптов сайта, на других сайтах сразу выходит.
(() => {
  const C = __CONFIG__;
  if (!/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname) || location.protocol !== 'https:') return;
  const W = window;
  const D = document;
  // Свои, пока страница не подменила.
  const get = W.fetch.bind(W);
  const later = W.setTimeout.bind(W);
  const cancel = W.clearTimeout.bind(W);
  const digest = W.crypto?.subtle?.digest.bind(W.crypto.subtle);
  const quiet = (f) => { try { return f(); } catch {} };
  if (!digest) return;

  // Ближе к концу вставки не перематываем: браузер встаёт на ближайший кадр, иногда чуть раньше.
  const TAIL = 0.3;
  // Длина ролика разошлась с той, по которой его разметили: ролик перезалили, метки не о нём.
  const DRIFT = 2;

  // ---------- метки ролика ----------
  // Ролик → его вставки по порядку; null — ещё спрашиваем.
  const known = new Map();
  async function ask(id) {
    const hash = await digest('SHA-256', new TextEncoder().encode(id));
    // Базе уходят только первые 4 знака из 64: по ним подходят тысячи роликов, нужный выбираем здесь.
    const prefix = Array.from(new Uint8Array(hash, 0, 2), (b) => b.toString(16).padStart(2, '0')).join('');
    const kinds = encodeURIComponent(JSON.stringify(Object.keys(C.kinds)));
    const r = await get(`${C.api}/${prefix}?categories=${kinds}&actionType=skip`, { credentials: 'omit', referrerPolicy: 'no-referrer' });
    // 404 — ни у одного из этих роликов меток нет.
    if (r.status === 404) return [];
    if (!r.ok) throw new Error(String(r.status));
    const mine = (await r.json()).find((v) => v.videoID === id);
    return (mine?.segments || [])
      .filter((s) => C.kinds[s.category] && s.actionType === 'skip' && s.segment[1] - s.segment[0] > TAIL)
      .map((s) => ({ from: s.segment[0], to: s.segment[1], kind: s.category, length: s.videoDuration || 0, keep: false }))
      .sort((a, b) => a.from - b.from);
  }
  function load(id, tries = 0) {
    known.set(id, null);
    ask(id).then((list) => known.set(id, list), () => {
      // База не ответила: ещё две попытки, потом ролик идёт как есть.
      if (tries < 2) later(() => load(id, tries + 1), 4000 * (tries + 1));
      else known.set(id, []);
    });
  }

  // ---------- плеер ----------
  // Свойства плеера — его же функциями: свёрнутый ролик играет и там, где адрес уже другой.
  const videoId = (player) => {
    const id = quiet(() => player.getVideoData().video_id)
      || new URLSearchParams(location.search).get('v')
      || (/^\/(?:embed|live)\/([^/]+)/.exec(location.pathname) || [])[1];
    return /^[\w-]{11}$/.test(id || '') ? id : '';
  };
  let timer = 0;
  function check(video) {
    cancel(timer);
    const player = video.closest('#movie_player');
    // Реклама самого YouTube идёт в том же <video> со своим временем.
    if (!player || video.paused || video.seeking || player.classList.contains('ad-showing')) return;
    const id = videoId(player);
    if (!id) return;
    if (!known.has(id)) load(id);
    const length = video.duration;
    // У прямых эфиров длины нет.
    if (!Number.isFinite(length)) return;
    const list = (known.get(id) || []).filter((s) => !s.keep && (!s.length || Math.abs(s.length - length) <= DRIFT));
    const now = video.currentTime;
    const first = list.find((s) => now >= s.from - 0.02 && now < s.to - TAIL);
    if (first) {
      // Вставки идут подряд или внахлёст — перематываем через все сразу.
      const group = [];
      let to = first.to;
      for (const s of list) {
        if (s.to > now && s.from <= to + TAIL) { group.push(s); to = Math.max(to, s.to); }
      }
      video.currentTime = Math.min(to, length);
      notice(player, video, id, group, Math.min(to, length) - now);
      return;
    }
    // timeupdate приходит раз в четверть секунды: к началу вставки — своим таймером, ровно.
    const next = list.find((s) => s.from > now);
    const wait = next ? (next.from - now) / (video.playbackRate || 1) : Infinity;
    if (wait < 0.6) timer = later(() => quiet(() => check(video)), wait * 1000);
  }
  for (const type of ['timeupdate', 'playing', 'seeked', 'ratechange']) {
    D.addEventListener(type, (e) => { if (e.target instanceof HTMLVideoElement) quiet(() => check(e.target)); }, true);
  }

  // ---------- «Пропущено» с кнопкой «Вернуть» ----------
  let hide = 0;
  let box = null;
  const STYLE = `
    .b{display:flex;align-items:center;gap:12px;padding:8px 8px 8px 14px;border-radius:12px;background:rgba(20,20,22,.86);color:#fff;font:500 13px/1.3 system-ui,sans-serif;box-shadow:0 4px 18px rgba(0,0,0,.35)}
    button{all:unset;box-sizing:border-box;padding:5px 11px;border-radius:8px;background:rgba(255,255,255,.16);cursor:pointer;white-space:nowrap}
    button:hover{background:rgba(255,255,255,.28)}
    button:focus-visible{outline:2px solid #fff}`;
  const time = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
  function notice(player, video, id, group, seconds) {
    box?.remove();
    cancel(hide);
    box = D.createElement('div');
    box.setAttribute('data-bastion-skip', '');
    box.style.cssText = 'position:absolute;left:12px;bottom:76px;z-index:70;max-width:calc(100% - 24px)';
    const root = box.attachShadow({ mode: 'open' });
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(STYLE);
    root.adoptedStyleSheets = [sheet];
    const row = D.createElement('div');
    row.className = 'b';
    row.setAttribute('role', 'status');
    const text = D.createElement('span');
    const names = [...new Set(group.map((s) => C.kinds[s.kind]))];
    text.textContent = `Пропущено: ${names.join(', ')} · ${time(Math.max(1, Math.round(seconds)))}`;
    const back = D.createElement('button');
    back.type = 'button';
    back.textContent = 'Вернуть';
    row.append(text, back);
    root.append(row);
    const mine = box;
    const close = () => mine.remove();
    // Щелчок по плееру ставит паузу, а фокус на кнопке отнял бы у плеера клавиши.
    for (const type of ['pointerdown', 'mousedown', 'mouseup', 'click', 'dblclick', 'touchstart', 'touchend']) {
      box.addEventListener(type, (e) => {
        e.stopPropagation();
        if (type === 'mousedown') e.preventDefault();
      });
    }
    back.addEventListener('click', () => {
      close();
      // За это время мог начаться другой ролик.
      if (videoId(player) !== id) return;
      for (const s of group) s.keep = true;
      video.currentTime = Math.min(...group.map((s) => s.from));
    });
    player.append(box);
    hide = later(close, 6000);
  }
})();
