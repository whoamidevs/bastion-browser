//! Белый фон для страниц, которые своего не задали.
//!
//! Фон webview вкладки — цвет темы Bastion, чтобы между страницами не мигало белым
//! (см. `webview::styled`). Но страница без своего фона рассчитывает на белый, как в
//! других браузерах: в тёмной теме её чёрный текст оказывался на почти чёрном.
//!
//! Скрипт главного фрейма кладёт белый под такую страницу, только если у `html` и
//! `body` нет ни цвета, ни картинки фона, а текст рассчитан на белый. Страницы со своей
//! тёмной темой (`color-scheme: dark`) пишут светлым, их скрипт не трогает. Пока белый
//! лежит, скрипт следит за страницей: появился свой фон — белый убирается, иначе
//! фон `body` перестал бы закрывать всё окно.
//!
//! Первая проверка — с первым же кадром страницы: медленный сайт отдаёт конец документа
//! через секунды, а текст уже виден.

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
  // Светлота текста от 0 до 1. Кроме rgb() браузер отдаёт lab(), oklch() (первое число —
  // светлота) и color(srgb …) — так, как цвет записан у сайта.
  const lightness = (color) => {
    const c = parse(color);
    if (c) return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) / 255;
    const l = /^(ok)?l(?:ab|ch)\(([\d.]+)/.exec(color);
    if (l) return l[1] ? +l[2] : l[2] / 100;
    const s = /^color\([\w-]+ ([\d.]+) ([\d.]+) ([\d.]+)/.exec(color);
    return s ? 0.299 * s[1] + 0.587 * s[2] + 0.114 * s[3] : 1;
  };
  // Текст рассчитан на белый: тёмный или, если своей тёмной темы у страницы нет, серый —
  // основной текст у таких страниц темнее, чем цвет самого body.
  const forWhite = (el) => {
    const s = getComputedStyle(el);
    return lightness(s.color) < (/dark/.test(s.colorScheme) ? 0.5 : 0.8);
  };
  const check = () => {
    try {
      const root = D.documentElement;
      if (!(D.body instanceof HTMLBodyElement)) return;
      // Свой лист на время проверки выключен: иначе увидели бы собственный белый.
      if (sheet) sheet.disabled = true;
      const need = bare(root) && bare(D.body) && forWhite(D.body);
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
      // Дети body — чтобы вернуть свой лист: сайт мог заменить adoptedStyleSheets целиком.
      watch.observe(D.body, { ...attrs, childList: true });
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
  const early = () => {
    if (D.readyState !== 'loading') return;
    if (D.body) check();
    else requestAnimationFrame(early);
  };
  if (D.readyState === 'loading') {
    requestAnimationFrame(early);
    D.addEventListener('DOMContentLoaded', check, { once: true });
  } else check();
  addEventListener('load', check, { once: true });
})();"#;
