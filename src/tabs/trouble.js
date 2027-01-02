// Что с открывшейся страницей: пустая, не пустила, просит выключить блокировщик, без картинок.
// Выполняется по разу через несколько секунд после загрузки (src/tabs/trouble.rs). Наружу
// уходят только числа и признаки, текста страницы в ответе нет.
(() => {
  const d = document;
  const body = d.body;
  const [W, H] = [innerWidth, innerHeight];
  const nav = performance.getEntriesByType('navigation')[0];
  const out = { status: (nav && nav.responseStatus) || 0, text: 0, media: false, input: false, bones: 0, dead: 0, alive: 0, says: '' };
  // Сам файл, а не страница: SVG, текст, JSON, картинка, звук. «Пустым» он бывает и целый
  // (api.ipify.org — одна строчка), а у SVG нет и `body`. Страницу без места на экране
  // тоже не судим.
  const file = !/html/i.test(d.contentType);
  if (!body || !W || !H) { out.media = file || !W || !H; return out; }
  // Место на экране: рисуется, виден и не меньше w×h.
  const seen = (e, w, h) => {
    const r = e.getBoundingClientRect();
    return r.width >= w && r.height >= h && r.bottom > 0 && r.right > 0 && r.top < H && r.left < W && (!e.checkVisibility || e.checkVisibility({ opacityProperty: true, visibilityProperty: true }));
  };
  // Видимый текст: считаем, пока он не наберётся, дальше уже не важно.
  const ENOUGH = 1500;
  let text = '';
  const walk = d.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(), i = 0; n && i < 6000 && text.length < ENOUGH; n = walk.nextNode(), i++) {
    const t = n.data.trim();
    const p = n.parentElement;
    if (!t || !p || /^(script|style|noscript|template|title)$/i.test(p.tagName)) continue;
    if (p.checkVisibility ? !p.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : !p.getClientRects().length) continue;
    text += `${t} `;
  }
  out.text = Math.min(text.length, ENOUGH);
  const some = (css, w, h) => [...d.querySelectorAll(css)].slice(0, 400).some((e) => seen(e, w, h));
  out.input = some('input:not([type=hidden]),textarea,select', 20, 10);
  out.media = file || some('video,canvas,iframe,object,embed', 200, 120) || [...d.images].slice(0, 400).some((i) => i.naturalWidth > 1 && seen(i, 80, 60));
  if (!out.media && text.length < 300) {
    // Страница из веб-компонентов или картинок-фонов: видна, хотя текста в ней не нашлось.
    for (const [x, y] of [[0.5, 0.5], [0.25, 0.3], [0.75, 0.3], [0.25, 0.7], [0.75, 0.7]]) {
      for (let e = d.elementFromPoint(W * x, H * y); e && e !== body && e !== d.documentElement; e = e.parentElement) {
        if (e.shadowRoot || /^(svg|path|img|video|canvas)$/i.test(e.tagName) || /url\(/.test(getComputedStyle(e).backgroundImage)) { out.media = true; break; }
      }
    }
  }
  out.bones = [...d.querySelectorAll('[class*="skeleton" i],[class*="shimmer" i],[data-testid*="skeleton" i]')].slice(0, 300).filter((e) => seen(e, 24, 8)).length;
  for (const i of d.images) {
    if (!i.complete || !/^https?:/.test(i.currentSrc || i.src)) continue;
    if (i.naturalWidth) out.alive++; else if (i.getClientRects().length) out.dead++;
  }

  // ---------- что страница говорит ----------
  const REFUSED = /access (to this page has been |is )?denied|access to \S+ is forbidden|you (have been|are|were) (been )?(temporarily )?blocked|(sorry|unfortunately),? you('ve| have) been blocked|unusual (traffic|activity)|pardon our interruption|(verify|confirm|make sure|prove|check)( that)? (you('re| are)|you’re) (a )?(human|not a (ro)?bot)|are you (a )?(robot|human)|human verification|request (was |has been )?blocked|automated (access|requests|queries)|доступ (к (сайту|странице|ресурсу) )?(временно )?(ограничен|запрещ[её]н|заблокирован)|(вы|что вы) не робот|необычн(ая|ую|ый) (активность|трафик)|подозрительн(ая|ую|ый) (активность|трафик)|checking your browser|zugriff verweigert|accès refusé|acceso denegado|accesso negato|acesso negado/i;
  const CRASHED = /client-side exception has occurred|unexpected application error|something went wrong|chunkloaderror|что-то пошло не так|произошла ошибка|algo salió mal|algo deu errado|une erreur est survenue|etwas ist schiefgelaufen/i;
  const DOWN = /bad gateway|gateway time-?out|service (is )?(temporarily )?unavailable|internal server error|web server is down|error 5(0[0-4]|2\d)|ошибка 5(0[0-4]|2\d)|технические работы|under maintenance|scheduled maintenance/i;
  const ADS = /ad[\s-]?block|adguard|ublock|блокировщик|блокировк[аиу] рекламы|werbeblocker|bloque(ador|ur) d[e']\s?(anuncios|publicit)|広告ブロック/i;
  const PLEASE = /disabl|turn(ed|ing)? (it |your ad ?blocker )?off|deactivat|whitelist|allow(list)?|paus(e|ing)|отключ|выключ|разреш|добавьте|deaktiv|ausschalten|d[eé]sactiv|無効/i;
  // Проверка движка сама себя закрывает через несколько секунд — Rust смотрит ещё раз.
  if (text.length < 1200 && (REFUSED.test(text) || REFUSED.test(d.title))) out.says = 'refused';
  else if (text.length < 600 && DOWN.test(`${d.title} ${text}`)) out.says = 'down';
  else if (text.length < 400 && CRASHED.test(text)) out.says = 'crashed';
  else {
    // Окно поверх страницы: что нарисовано посередине и к чему оно приколото.
    const walls = new Set(d.querySelectorAll('dialog[open]'));
    for (const y of [0.35, 0.5, 0.65]) {
      for (let e = d.elementFromPoint(W / 2, H * y); e && e !== body; e = e.parentElement) {
        if (/fixed|sticky/.test(getComputedStyle(e).position)) { walls.add(e); break; }
      }
    }
    if (text.length < 900) walls.add(body);
    for (const e of walls) {
      const r = e.getBoundingClientRect();
      if (r.width * r.height < W * H * 0.08) continue;
      const t = (e.innerText || '').slice(0, 3000);
      if (t.length < 2000 && ADS.test(t) && PLEASE.test(t)) { out.says = 'adwall'; break; }
    }
  }
  return out;
})()
