'use strict';
// Видеопульт: полоска над видео под мышью. Скорость, громкость выше 100 %, повтор отрывка.
(() => {
  const DEFAULTS = { panel: true, keys: true, remember: true, speeds: {} };
  const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.5, 3, 3.5, 4];
  const BOOSTS = [1, 1.5, 2, 3, 4];
  const host = location.hostname;
  const state = { ...DEFAULTS };
  /// Видео страницы: { speed, boost, a, b, loaded }.
  const videos = new Map();
  let current = null;

  const info = (video) => {
    if (!videos.has(video)) {
      for (const old of videos.keys()) if (!old.isConnected) videos.delete(old);
      videos.set(video, { speed: 1, boost: 1, a: null, b: null, loaded: 0 });
    }
    return videos.get(video);
  };
  // Фоновый ролик без звука и кнопок — украшение сайта, прямой эфир не ускорить.
  const decor = (video) => video.muted && video.loop && !video.controls;
  const live = (video) => video.duration === Infinity;

  function applySpeed(video) {
    const { speed } = info(video);
    if (!live(video) && Math.abs(video.playbackRate - speed) > 0.001) video.playbackRate = speed;
  }
  function setSpeed(video, speed) {
    if (live(video)) return tell('Прямой эфир не ускорить');
    info(video).speed = speed;
    applySpeed(video);
    if (state.remember) {
      const speeds = { ...state.speeds };
      if (speed === 1) delete speeds[host]; else speeds[host] = speed;
      state.speeds = speeds;
      save({ speeds });
    }
    draw();
  }
  function step(video, dir) {
    const now = video.playbackRate;
    const next = dir > 0 ? SPEEDS.find((s) => s > now + 0.001) : SPEEDS.findLast((s) => s < now - 0.001);
    if (next) setSpeed(video, next);
  }

  // ---------- громкость выше 100 % ----------
  let audio = null;
  /// Звук чужого сервера без разрешения (CORS) Web Audio заменяет тишиной: такое видео не трогаем.
  function readable(video) {
    if (video.srcObject || video.crossOrigin !== null) return true;
    try {
      const url = new URL(video.currentSrc, location.href);
      return url.protocol === 'blob:' || url.protocol === 'data:' || url.origin === location.origin;
    } catch { return false; }
  }
  function setBoost(video, boost) {
    const data = info(video);
    if (!data.gain) {
      if (!readable(video)) return tell('Этот сайт не даёт усилить звук');
      let source;
      try {
        audio ??= new AudioContext();
        source = audio.createMediaElementSource(video);
      } catch { return tell('Звуком этого видео уже управляет сам сайт'); }
      // Ограничитель: громкое место не хрипит.
      const limiter = new DynamicsCompressorNode(audio, { threshold: -3, knee: 0, ratio: 20, attack: 0.003, release: 0.25 });
      data.gain = new GainNode(audio);
      source.connect(data.gain).connect(limiter).connect(audio.destination);
    }
    audio.resume();
    data.boost = boost;
    data.gain.gain.value = boost;
    draw();
  }

  // ---------- повтор отрывка ----------
  function loop(video) {
    const data = info(video);
    if (data.a === null) data.a = video.currentTime;
    else if (data.b === null) {
      if (video.currentTime - data.a < 0.3) return tell('Конец отрывка должен быть позже начала');
      data.b = video.currentTime;
      video.currentTime = data.a;
    } else data.a = data.b = null;
    draw();
  }

  // ---------- пульт ----------
  let box = null;
  let ui = null;
  let hideTimer = 0;
  let message = '';
  let messageTimer = 0;
  const CSS = `
    :host{all:initial;position:fixed;z-index:2147483647;left:0;top:0}
    .bar{display:flex;align-items:center;gap:2px;padding:4px;border-radius:13px;background:rgb(24 24 28/.82);backdrop-filter:blur(14px);box-shadow:0 4px 18px rgb(0 0 0/.35),inset 0 0 0 1px rgb(255 255 255/.1);color:#fff;font:600 13px/1 "Segoe UI Variable Text","Segoe UI",system-ui,sans-serif;opacity:0;transform:translateY(-4px);transition:opacity .16s,transform .16s;user-select:none;white-space:nowrap}
    .bar.on{opacity:1;transform:none}
    button{all:unset;box-sizing:border-box;display:grid;place-items:center;min-width:30px;height:28px;padding:0 8px;border-radius:9px;cursor:pointer;font-variant-numeric:tabular-nums}
    button:hover{background:rgb(255 255 255/.16)}
    button:focus-visible{outline:2px solid #8b9cff}
    button.set{background:#8b9cff;color:#0b0b10}
    .speed{min-width:52px}
    i{width:1px;height:16px;margin:0 3px;background:rgb(255 255 255/.18)}
    span{padding:0 10px;font-weight:500}`;
  function build() {
    box = document.createElement('div');
    const root = box.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = CSS;
    const bar = document.createElement('div');
    bar.className = 'bar';
    const button = (text, title, act, name = '') => {
      const b = document.createElement('button');
      b.textContent = text; b.title = title; b.className = name;
      b.addEventListener('click', () => current && act(current));
      return b;
    };
    const line = () => document.createElement('i');
    ui = {
      bar,
      slow: button('−', 'Медленнее (S)', (v) => step(v, -1)),
      speed: button('1×', 'Обычная скорость (R)', (v) => setSpeed(v, 1), 'speed'),
      fast: button('+', 'Быстрее (D)', (v) => step(v, 1)),
      boost: button('', 'Громкость выше обычной', (v) => setBoost(v, BOOSTS[(BOOSTS.indexOf(info(v).boost) + 1) % BOOSTS.length])),
      loop: button('', 'Повтор отрывка', loop),
      text: document.createElement('span'),
    };
    const [l1, l2] = [line(), line()];
    ui.controls = [ui.slow, ui.speed, ui.fast, l1, ui.boost, l2, ui.loop];
    bar.append(...ui.controls, ui.text);
    // Плеер под пультом не должен понять щелчок как «пауза» или «на весь экран».
    for (const type of ['click', 'dblclick', 'pointerdown', 'pointerup', 'mousedown', 'mouseup']) {
      bar.addEventListener(type, (event) => event.stopPropagation());
    }
    root.append(style, bar);
  }
  const percent = (value) => `${Math.round(value * 100)} %`;
  function draw() {
    if (!ui || !current) return;
    const data = info(current);
    const rate = current.playbackRate;
    ui.speed.textContent = `${+rate.toFixed(2)}×`.replace('.', ',');
    ui.speed.classList.toggle('set', rate !== 1);
    ui.boost.textContent = `Звук ${percent(data.boost)}`;
    ui.boost.classList.toggle('set', data.boost !== 1);
    ui.loop.textContent = data.a === null ? 'Повтор' : data.b === null ? 'Конец отрывка' : 'Повторяю';
    ui.loop.title = data.a === null ? 'Отметить начало отрывка' : data.b === null ? 'Отметить конец: отрывок пойдёт по кругу' : 'Выключить повтор';
    ui.loop.classList.toggle('set', data.a !== null);
    for (const node of ui.controls) node.style.display = message ? 'none' : '';
    ui.text.textContent = message;
    ui.text.style.display = message ? '' : 'none';
  }
  function tell(text) {
    message = text;
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => { message = ''; draw(); }, 2200);
    if (current) show(current, true);
  }
  function show(video, force = false) {
    if (!state.panel && !force) return;
    if (!box) build();
    current = video;
    // В полноэкранном режиме видно только то, что внутри развёрнутого элемента.
    const full = document.fullscreenElement;
    const parent = full && full !== video ? full : document.documentElement;
    if (box.parentNode !== parent) parent.append(box);
    const rect = video.getBoundingClientRect();
    box.style.transform = `translate(${Math.max(8, rect.left + 10)}px,${Math.max(8, rect.top + 10)}px)`;
    draw();
    requestAnimationFrame(() => ui.bar.classList.add('on'));
    box.style.pointerEvents = '';
    clearTimeout(hideTimer);
    hideTimer = setTimeout(hide, 2400);
  }
  function hide() {
    if (!ui) return;
    if (ui.bar.matches(':hover')) { hideTimer = setTimeout(hide, 800); return; }
    ui.bar.classList.remove('on');
    box.style.pointerEvents = 'none';
  }

  const big = (rect) => rect.width >= 240 && rect.height >= 130;
  /// Видео под мышью: плееры кладут поверх него свои слои, поэтому ищем по месту.
  function under(x, y) {
    for (const video of videos.keys()) {
      if (!video.isConnected || decor(video)) continue;
      const r = video.getBoundingClientRect();
      if (big(r) && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return video;
    }
    return null;
  }
  /// Для клавиш: играющее видео на экране, самое большое.
  function main() {
    let best = null;
    let size = 0;
    for (const video of videos.keys()) {
      if (!video.isConnected || decor(video) || video.paused) continue;
      const r = video.getBoundingClientRect();
      const visible = Math.max(0, Math.min(r.right, innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
      if (big(r) && visible > size) { best = video; size = visible; }
    }
    return best;
  }

  // ---------- события ----------
  // События медиа не всплывают, но на пути вниз их видно с document.
  const media = (type, act) => document.addEventListener(type, (event) => {
    if (event.target instanceof HTMLVideoElement) act(event.target);
  }, true);
  media('loadstart', (video) => {
    const data = info(video);
    data.a = data.b = null;
  });
  const start = (video) => {
    const data = info(video);
    data.loaded = performance.now();
    const saved = state.remember ? state.speeds[host] : 0;
    if (saved && !decor(video)) { data.speed = saved; applySpeed(video); }
    draw();
  };
  media('loadedmetadata', start);
  media('play', (video) => { if (!videos.has(video)) start(video); });
  media('ratechange', (video) => {
    const data = info(video);
    // Сразу после загрузки плеер ставит свою скорость — возвращаем выбранную.
    // Позже скорость меняет человек в самом плеере: соглашаемся.
    if (performance.now() - data.loaded < 2000 && data.speed !== 1) applySpeed(video);
    else data.speed = video.playbackRate;
    draw();
  });
  media('timeupdate', (video) => {
    const data = videos.get(video);
    if (data && data.b !== null && video.currentTime >= data.b) video.currentTime = data.a;
  });
  document.addEventListener('pointermove', (event) => {
    if (!videos.size) return;
    const video = under(event.clientX, event.clientY);
    if (video) show(video);
  }, { capture: true, passive: true });
  document.addEventListener('keydown', (event) => {
    if (!state.keys || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey || event.isComposing) return;
    if (!['KeyS', 'KeyD', 'KeyR'].includes(event.code)) return;
    const target = event.composedPath()[0];
    if (target instanceof Element && (target.isContentEditable || target.closest('input,textarea,select,[role=textbox]'))) return;
    const video = main();
    if (!video) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    current = video;
    if (event.code === 'KeyS') step(video, -1);
    else if (event.code === 'KeyD') step(video, 1);
    else setSpeed(video, 1);
    show(video, true);
  }, true);

  const save = (value) => { chrome.storage.local.set(value).catch(() => {}); };
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) if (key in DEFAULTS) state[key] = newValue ?? DEFAULTS[key];
    if (!state.panel) hide();
  });
  chrome.storage.local.get(DEFAULTS).then((saved) => {
    Object.assign(state, saved);
    for (const video of document.querySelectorAll('video')) if (video.readyState) start(video); else info(video);
    for (const video of videos.keys()) if (video.readyState) start(video);
  });
})();
