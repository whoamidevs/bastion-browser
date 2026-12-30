// Реклама самого YouTube перед роликом и посреди него (см. youtube.rs). Стоит в страницах
// вкладок раньше скриптов сайта, на других сайтах сразу выходит.
(() => {
  if (!/(^|\.)youtube(-nocookie)?\.com$/.test(location.hostname) || location.protocol !== 'https:') return;
  const W = window;
  const D = document;
  const call = Reflect.apply;
  const quiet = (f) => { try { return f(); } catch {} };

  // ---------- реклама не доходит до плеера ----------
  // Что показать до ролика и посреди него, сайт присылает в описании самого ролика, с того же
  // адреса: запросом это не остановить. Убираем эти поля раньше, чем их увидит плеер.
  const ADS = ['adPlacements', 'adSlots', 'playerAds', 'adBreakHeartbeatParams'];
  const strip = (o) => { for (const k of ADS) if (k in o) delete o[k]; };
  const isObject = (o) => !!o && typeof o === 'object';
  const clean = (o) => {
    quiet(() => {
      for (const x of Array.isArray(o) ? o : [o]) {
        if (!isObject(x)) continue;
        strip(x);
        if (isObject(x.playerResponse)) strip(x.playerResponse);
      }
    });
    return o;
  };
  // Proxy, а не своя функция: `toString()` у неё остаётся как у настоящей.
  const wrap = (owner, name, apply) => quiet(() => { owner[name] = new Proxy(owner[name], { apply }); });
  wrap(JSON, 'parse', (f, self, args) => clean(call(f, self, args)));
  wrap(Response.prototype, 'json', (f, self, args) => call(f, self, args).then(clean));
  // Описание первого ролика лежит прямо в странице: `var ytInitialPlayerResponse = {…}`.
  quiet(() => {
    let first;
    Object.defineProperty(W, 'ytInitialPlayerResponse', {
      configurable: true, enumerable: true, get: () => first, set(v) { first = clean(v); },
    });
  });

  // ---------- всё-таки пошла — перематываем ----------
  const isAd = (player) => player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting');
  function skip(video) {
    const player = video.closest('.html5-video-player');
    if (!player || !isAd(player)) return;
    const length = video.duration;
    if (!Number.isFinite(length) || length <= 0 || video.currentTime >= length - 0.3) return;
    // Реклама и ролик идут в одном <video>. На стыке метка рекламы ещё стоит, а в нём уже ролик:
    // узнаём его по длине и не трогаем.
    const own = Number(quiet(() => player.getPlayerResponse().videoDetails.lengthSeconds));
    if (!(own > 0) || Math.abs(own - length) <= 1.5) return;
    video.currentTime = length;
  }
  for (const type of ['loadedmetadata', 'durationchange', 'playing', 'timeupdate']) {
    D.addEventListener(type, (e) => { if (e.target instanceof HTMLVideoElement) quiet(() => skip(e.target)); }, true);
  }
})();
