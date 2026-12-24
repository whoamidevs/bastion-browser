//! Белый фон для страниц, которые своего не задали.
//!
//! Фон webview вкладки — цвет темы Bastion, чтобы между страницами не мигало белым
//! (см. `webview::styled`). Но страница без своего фона рассчитывает на белый, как в
//! других браузерах: в тёмной теме её чёрный текст оказывался на почти чёрном.
//!
//! Скрипт главного фрейма кладёт белый под такую страницу, только если у `html` и
//! `body` нет ни цвета, ни картинки фона, а текст тёмный. Страницы со своей тёмной
//! темой (`color-scheme: dark`) пишут светлым, их скрипт не трогает. Пока белый
//! лежит, скрипт следит за страницей: появился свой фон — белый убирается, иначе
//! фон `body` перестал бы закрывать всё окно.

pub const PAGE_SCRIPT: &str = r#"(() => {
  // WebView2 ставит скрипты и во фреймы: там фон родителя, он и нужен.
  if (window !== window.top || !/^(https?|file|data|blob|about):$/.test(location.protocol)) return;
  const D = document;
  let sheet;
  let watch;
  let queued = false;
  const parse = (color) => {
    const m = /^rgba?\(([^)]*)\)$/.exec(color);
    return m && m[1].split(/[\s,/]+/).filter(Boolean).map(parseFloat);
  };
  // Прозрачный цвет и нет картинки. Непонятный цвет (oklch() и другие) — свой фон.
  const bare = (el) => {
    const s = getComputedStyle(el);
    const c = parse(s.backgroundColor);
    return s.backgroundImage === 'none' && !!c && c[3] === 0;
  };
  const dark = (el) => {
    const c = parse(getComputedStyle(el).color);
    return !!c && (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255 < 0.5;
  };
  const check = () => {
    try {
      const root = D.documentElement;
      if (!(D.body instanceof HTMLBodyElement)) return;
      // Свой лист на время проверки выключен: иначе увидели бы собственный белый.
      if (sheet) sheet.disabled = true;
      const need = bare(root) && bare(D.body) && dark(D.body);
      if (!need) return;
      if (!sheet) {
        sheet = new CSSStyleSheet();
        sheet.replaceSync('html{background-color:#fff!important}');
      }
      if (!D.adoptedStyleSheets.includes(sheet)) D.adoptedStyleSheets = [...D.adoptedStyleSheets, sheet];
      sheet.disabled = false;
      if (watch) return;
      watch = new MutationObserver(later);
      const attrs = { attributes: true, attributeFilter: ['class', 'style', 'bgcolor', 'background', 'data-theme'] };
      watch.observe(root, attrs);
      watch.observe(D.body, attrs);
      if (D.head) watch.observe(D.head, { childList: true, subtree: true, characterData: true });
      // Стили, добавленные в <head> позже, действуют, когда загрузятся.
      D.addEventListener('load', (e) => { if (e.target?.localName === 'link') later(); }, true);
    } catch {}
  };
  const later = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; check(); });
  };
  if (D.readyState === 'loading') D.addEventListener('DOMContentLoaded', check, { once: true });
  else check();
  addEventListener('load', check, { once: true });
})();"#;
