'use strict';
// Тихий YouTube: лишнее прячет таблица стилей, поэтому страница не дёргается и ничего не ломается.
(() => {
  const DEFAULTS = { shorts: true, home: false, related: false, comments: false, ends: true, counts: false };
  const state = { ...DEFAULTS };
  const RULES = {
    shorts: `
      ytd-reel-shelf-renderer,ytd-rich-shelf-renderer[is-shorts],ytd-rich-section-renderer:has([is-shorts],a[href^="/shorts/"]),
      grid-shelf-view-model:has(a[href^="/shorts/"]),
      :is(ytd-video-renderer,ytd-grid-video-renderer,ytd-compact-video-renderer,ytd-rich-item-renderer,yt-lockup-view-model,ytd-notification-renderer):has(a[href^="/shorts/"]),
      :is(ytd-guide-entry-renderer,ytd-mini-guide-entry-renderer):has(a[title="Shorts"],a[href^="/shorts"]),
      :is(yt-tab-shape,tp-yt-paper-tab)[tab-title="Shorts"]{display:none!important}`,
    home: 'ytd-browse[page-subtype="home"] ytd-rich-grid-renderer{display:none!important}',
    related: '#related,ytd-watch-next-secondary-results-renderer{display:none!important}',
    comments: 'ytd-comments,ytd-watch-metadata + #comments,ytd-engagement-panel-section-list-renderer[target-id="engagement-panel-comments-section"]{display:none!important}',
    ends: '.ytp-ce-element,.ytp-endscreen-content,.ytp-fullscreen-grid,.ytp-suggestion-set,.ytp-autonav-endscreen-countdown-overlay{display:none!important}',
    counts: `
      ytd-watch-metadata segmented-like-dislike-button-view-model :is([class*="ButtonTextContent"],[class*="button-text-content"]),
      ytd-video-meta-block #metadata-line>span:first-of-type,
      yt-content-metadata-view-model>div:last-child>:nth-child(1 of .ytContentMetadataViewModelMetadataText),
      #owner-sub-count,ytd-watch-metadata #info>span:first-child{visibility:hidden!important}`,
  };
  const style = document.createElement('style');

  function apply() {
    style.textContent = Object.keys(RULES).filter((key) => state[key]).map((key) => RULES[key]).join('\n');
    if (!style.isConnected) (document.head || document.documentElement)?.append(style);
    calm();
    straight();
  }
  /// Shorts по прямой ссылке открываем обычным видео: с перемоткой и без ленты.
  function straight() {
    const id = state.shorts && /^\/shorts\/([\w-]{5,})/.exec(location.pathname)?.[1];
    if (id) location.replace(`/watch?v=${id}`);
  }
  /// На пустой главной подсказываем, куда делась лента.
  let note = null;
  function calm() {
    const show = state.home && location.pathname === '/' && !!document.body;
    if (!show) { note?.remove(); note = null; return; }
    if (note?.isConnected) return;
    note = document.createElement('div');
    const root = note.attachShadow({ mode: 'closed' });
    const css = document.createElement('style');
    css.textContent = ':host{all:initial;position:fixed;left:50%;top:44%;transform:translate(-50%,-50%);z-index:1;pointer-events:none}p{margin:0;max-width:360px;color:#909090;font:16px/1.5 "Segoe UI",system-ui,sans-serif;text-align:center}';
    const text = document.createElement('p');
    text.textContent = 'Лента спрятана. Найдите то, за чем пришли.';
    root.append(css, text);
    document.body.append(note);
  }
  // YouTube меняет страницы без загрузки.
  document.addEventListener('yt-navigate-finish', apply);
  document.addEventListener('DOMContentLoaded', apply);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    for (const [key, { newValue }] of Object.entries(changes)) if (key in DEFAULTS) state[key] = newValue ?? DEFAULTS[key];
    apply();
  });
  chrome.storage.local.get(DEFAULTS).then((saved) => { Object.assign(state, saved); apply(); });
})();
