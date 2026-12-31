'use strict';
// Ищет на странице статью и собирает её заново из разрешённых элементов: без скриптов и стилей сайта.
function findArticle() {
  const SKIP = 'nav,aside,footer,form,button,input,select,textarea,script,style,noscript,template,dialog,svg,[hidden],[aria-hidden="true"],[role="navigation"],[role="complementary"],[role="dialog"],[role="banner"]';
  // Имена блоков, где статьи не бывает. Только целые слова: «shared» внутри «prepared» не в счёт.
  const NOISE = /(^|[\s_-])(comments?|share|sharing|social|related|recommend\w*|promo|banner|advert\w*|ads?|sponsor\w*|subscribe|newsletter|breadcrumbs?|sidebar|menu|cookie\w*|toolbar|pagination|navbox|mw-editsection|reflist)([\s_-]|$)/i;
  const KEEP = new Set(['P', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'UL', 'OL', 'LI', 'BLOCKQUOTE', 'PRE', 'CODE', 'FIGURE', 'FIGCAPTION', 'TABLE', 'THEAD', 'TBODY', 'TR', 'TH', 'TD', 'EM', 'STRONG', 'B', 'I', 'S', 'SUB', 'SUP', 'BR', 'HR', 'DL', 'DT', 'DD', 'MARK', 'KBD']);
  const INLINE = new Set(['A', 'ABBR', 'B', 'BR', 'CODE', 'EM', 'FONT', 'I', 'KBD', 'LABEL', 'MARK', 'Q', 'S', 'SMALL', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U']);
  const length = (node) => node.textContent.replace(/\s+/g, ' ').trim().length;
  const noisy = (node) => node.matches(SKIP) || (NOISE.test(`${typeof node.className === 'string' ? node.className : ''} ${node.id}`) && !node.matches('article,main,body'));

  // Абзац поднимает оценку своих предков: чем дальше, тем слабее. Побеждает самый плотный блок.
  const scores = new Map();
  for (const p of document.querySelectorAll('p,pre,blockquote,li')) {
    const size = length(p);
    if (size < 40 || p.closest(SKIP)) continue;
    const links = [...p.querySelectorAll('a')].reduce((sum, a) => sum + length(a), 0);
    const value = Math.min(size, 900) * (1 - Math.min(1, links / size)) * (p.nodeName === 'LI' ? 0.4 : 1);
    let node = p.parentElement;
    for (let up = 0; node && node !== document.documentElement && up < 5; up++, node = node.parentElement) {
      scores.set(node, (scores.get(node) || 0) + value * [1, 0.8, 0.5, 0.3, 0.2][up]);
    }
  }
  let best = null;
  let top = 0;
  for (const [node, score] of scores) {
    const value = score * (noisy(node) ? 0.2 : 1) * (node.matches('article,[itemprop="articleBody"],main') ? 1.35 : 1);
    if (value > top) { best = node; top = value; }
  }
  if (!best) return null;

  const visible = (node) => node.checkVisibility?.() ?? true;
  const safe = (url) => { try { const made = new URL(url, document.baseURI); return /^https?:$/.test(made.protocol) ? made.href : ''; } catch { return ''; } };
  function picture(img) {
    // Ленивая картинка держит настоящий адрес в data-src.
    const lazy = img.dataset.src || img.dataset.original || img.dataset.lazySrc;
    const src = safe((img.currentSrc?.startsWith('data:') ? '' : img.currentSrc) || lazy || img.src);
    const width = img.naturalWidth || Number(img.getAttribute('width')) || 0;
    if (!src || (width && width < 90)) return null;
    const node = document.createElement('img');
    node.src = src;
    node.alt = img.alt;
    node.loading = 'lazy';
    if (width && width < 400) node.className = 'small';
    return node;
  }
  function copy(from, into, depth = 0) {
    let line = null;
    for (const child of from.childNodes) {
      if (child.nodeType === Node.TEXT_NODE) {
        if (!child.data.trim() && !line && !INLINE.has(from.nodeName) && from.nodeName !== 'P') continue;
        // Текст прямо в блоке без абзаца (так верстают через <br><br>) собираем в абзац.
        if (into.nodeType === Node.DOCUMENT_FRAGMENT_NODE) { if (!line) { line = document.createElement('p'); into.append(line); } line.append(child.data); } else into.append(child.data);
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE || depth > 40) continue;
      if (child.nodeName === 'IMG') { const img = picture(child); if (img) into.append(img); continue; }
      if (noisy(child) || !visible(child)) continue;
      const inline = INLINE.has(child.nodeName);
      if (!inline) line = null;
      let target = into;
      if (inline && into.nodeType === Node.DOCUMENT_FRAGMENT_NODE) {
        if (child.nodeName === 'BR') { if (child.nextSibling?.nodeName === 'BR' || child.previousSibling?.nodeName === 'BR') line = null; else line?.append(document.createElement('br')); continue; }
        if (!line) { if (!length(child) && !child.querySelector('img')) continue; line = document.createElement('p'); into.append(line); }
        target = line;
      }
      let node = null;
      if (child.nodeName === 'A') {
        const href = safe(child.getAttribute('href') || '');
        if (href) { node = document.createElement('a'); node.href = href; }
      } else if (KEEP.has(child.nodeName)) {
        node = document.createElement(child.nodeName === 'H1' ? 'h2' : child.nodeName);
        for (const span of ['colspan', 'rowspan']) if (child.hasAttribute(span)) node.setAttribute(span, child.getAttribute(span));
      }
      if (!node) { copy(child, target, depth + 1); continue; }
      copy(child, node, depth + 1);
      if (node.textContent.trim() || node.querySelector('img') || /^(BR|HR|TD|TH)$/.test(node.nodeName)) target.append(node);
    }
  }
  const body = document.createDocumentFragment();
  copy(best, body);
  const size = length(body);
  if (size < 250) return null;

  const meta = (...names) => names.map((name) => document.querySelector(`meta[property="${name}"],meta[name="${name}"]`)?.content?.trim()).find(Boolean);
  const h1 = [...document.querySelectorAll('h1')].find((node) => length(node) && visible(node));
  const title = (h1 && length(h1) < 220 ? h1.textContent : meta('og:title') || document.title).replace(/\s+/g, ' ').trim();
  // Заголовок показываем сами: повтор в начале текста не нужен.
  const first = body.firstElementChild;
  if (/^H\d$/.test(first?.nodeName) && first.textContent.replace(/\s+/g, ' ').trim() === title) first.remove();
  const author = meta('author', 'article:author');
  return {
    title,
    by: [author && !/^https?:/.test(author) ? author : '', meta('og:site_name') || location.hostname.replace(/^www\./, '')].filter(Boolean).join(' · '),
    body,
    minutes: Math.max(1, Math.round(size / 1100)),
    lang: (document.documentElement.lang || '').slice(0, 2).toLowerCase(),
  };
}
