'use strict';
// Мини-приложения (src/web_apps.rs): узкая панель рядом со страницей, где открыт Telegram,
// музыка или любой другой сайт. Сама страница — нативный webview, Rust ставит его ровно на
// #waBody; здесь — шапка со значками приложений, экран «Что открыть» и строки настроек.
// Приложение узнают по адресу: он один и тот же здесь, в настройках и у Rust.
const WA_MAX = 24;
// Чем можно пополнить список в один щелчок; первые три — готовый список (`defaults` в Rust).
const WA_CATALOG = [
  { name: 'Telegram', url: 'https://web.telegram.org/' },
  { name: 'Яндекс Музыка', url: 'https://music.yandex.ru/' },
  { name: 'YouTube Music', url: 'https://music.youtube.com/' },
  { name: 'WhatsApp', url: 'https://web.whatsapp.com/' },
  { name: 'ВКонтакте', url: 'https://vk.com/' },
  { name: 'Discord', url: 'https://discord.com/app' },
  { name: 'Spotify', url: 'https://open.spotify.com/' },
  { name: 'SoundCloud', url: 'https://soundcloud.com/' },
  { name: 'Google Keep', url: 'https://keep.google.com/' },
];
// Сколько странице должно остаться рядом с обеими панелями, приложения и ИИ.
const WA_PAGE = 560;

// Адрес из того, что вписали: без схемы — https. Как `address` в Rust: только сайты и без
// логина с паролем внутри. Не адрес — null.
function webAppUrl(v) {
  const s = String(v || '').trim();
  if (!s || /\s/.test(s)) return null;
  let u;
  try { u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(s) ? s : `https://${s}`); } catch { return null; }
  if (!/^https?:$/.test(u.protocol) || u.username || u.password) return null;
  if (!(u.hostname.includes('.') || u.hostname === 'localhost' || u.hostname.startsWith('['))) return null;
  return u.href.length <= 2048 ? u.href : null;
}
const webAppSite = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };

function createWebApps(ax) {
  const $ = (s, r = document) => r.querySelector(s);
  const { esc, send, ms } = ax;
  const app = $('#app');
  const panel = $('#wa');
  const btn = $('#waBtn');

  // Что прислал Rust: открытое в этом окне приложение, загруженные и звучащие.
  let S = { open: null, live: [], sound: [] };
  // Экран «Что открыть»: сначала, когда ещё ничего не выбирали, и по «+».
  let picking = false;
  // Панель на экране, выезжает ли она и готово ли место для webview.
  let shown = false;
  let timer = 0;
  let ready = false;
  let headKey = '';
  let pickKey = '';

  const list = () => (Array.isArray(ax.B.web_apps) ? ax.B.web_apps : []);
  // Пока значок сайта не загрузился — буква названия, а не адреса: у Telegram это «T», а не «W».
  const mark = (a) => ax.favHtml(a.url).replace(/<b>[^<]*<\/b>/, () => `<b>${esc((a.name[0] || '?').toUpperCase())}</b>`);
  const enabled = () => ax.B.web_apps_on !== false && !ax.incognito;
  const isOpen = () => enabled() && (!!S.open || picking);

  // ---------- открыть и закрыть ----------
  function open(url) {
    picking = false;
    if (ax.A.webappsLast !== url) { ax.A.webappsLast = url; ax.saveSettings(); }
    makeRoom();
    send({ cmd: 'web_app', url });
  }
  function close() {
    picking = false;
    if (S.open) send({ cmd: 'web_app', url: null });
    else render();
  }
  function pick() {
    makeRoom();
    picking = true;
    // Открытое приложение прячется, как при закрытии панели: музыка не прерывается.
    if (S.open) send({ cmd: 'web_app', url: null });
    render();
  }
  // Одним щелчком: последнее приложение, а пока ничего не открывали — выбор.
  function toggle() {
    if (isOpen()) { close(); return; }
    const last = list().find((a) => a.url === ax.A.webappsLast);
    if (last) open(last.url); else pick();
  }
  // Где странице не хватит места рядом с обеими панелями, остаётся одна: открывается эта —
  // закрывается ИИ, и наоборот.
  const tight = (width) => $('#content').offsetWidth - width < WA_PAGE;
  function makeRoom() { if (!isOpen() && tight(Math.min(ax.A.webappsWidth, innerWidth / 2))) ax.closeAi(); }
  function aiOpened() { if (isOpen() && tight(Math.min(ax.A.aiWidth, innerWidth * 0.65))) close(); }

  // ---------- список ----------
  function setList(next) {
    ax.B.web_apps = next;
    ax.saveSettings(true);
    ax.refresh();
  }
  // Добавляет сайт; true — он теперь в списке.
  function add(raw, name) {
    const url = webAppUrl(raw);
    if (!url) { ax.toast(String(raw || '').trim() ? 'Не похоже на адрес сайта' : 'Впишите адрес, например web.telegram.org'); return null; }
    if (list().some((a) => a.url === url)) return url;
    if (list().length >= WA_MAX) { ax.toast(`Не больше ${WA_MAX} приложений: уберите лишние`); return null; }
    const known = WA_CATALOG.find((a) => a.url === url);
    setList([...list(), { name: String(name || known?.name || webAppSite(url)).slice(0, 40), url }]);
    return url;
  }
  function remove(url) {
    setList(list().filter((a) => a.url !== url));
  }
  function rename(url, name) {
    const v = String(name).trim().slice(0, 40) || webAppSite(url);
    setList(list().map((a) => (a.url === url ? { ...a, name: v } : a)));
  }
  const missing = () => WA_CATALOG.filter((c) => !list().some((a) => a.url === c.url));

  // ---------- панель ----------
  function render() {
    btn.hidden = !enabled();
    const on = isOpen();
    btn.classList.toggle('on', on);
    // Спрятанная музыка: точка на кнопке напоминает, откуда звук.
    const hidden = S.sound.filter((u) => u !== S.open);
    btn.classList.toggle('snd', enabled() && !on && hidden.length > 0);
    const names = hidden.map((u) => list().find((a) => a.url === u)?.name || webAppSite(u)).join(', ');
    btn.title = on ? 'Закрыть мини-приложения' : hidden.length ? `Мини-приложения. Играет: ${names}` : 'Мини-приложения: Telegram, музыка и другие сайты рядом со страницей';
    if (on) { renderHead(); renderPick(); }
    panel.classList.toggle('choosing', picking);
    if (on !== shown) slide(on);
    settle();
  }
  function slide(on) {
    shown = on;
    clearTimeout(timer);
    timer = 0;
    app.classList.remove('wa-closing');
    // Как панель ИИ: сначала прячется webview, потом уезжает его место; при открытии —
    // наоборот, webview встаёт, когда панель выехала.
    if (!on && ax.speed()) {
      app.classList.add('wa-closing');
      timer = setTimeout(() => { timer = 0; app.classList.remove('wa-open', 'wa-closing'); ax.queueLayout(); }, ms(420));
      return;
    }
    app.classList.toggle('wa-open', on);
    if (on) enter();
  }
  function enter() {
    clearTimeout(timer);
    timer = setTimeout(() => { timer = 0; settle(); }, ms(420));
  }
  function settle() {
    const want = shown && !timer && !!S.open;
    if (want !== ready) {
      ready = want;
      panel.classList.toggle('ready', ready);
    }
    ax.queueLayout();
  }

  function renderHead() {
    const apps = list();
    const key = JSON.stringify([apps, S, picking]);
    if (key === headKey) return;
    headKey = key;
    $('#waList').innerHTML = apps.map((a) => {
      const cls = ['wa-app', a.url === S.open && 'on', S.live.includes(a.url) && 'live', S.sound.includes(a.url) && 'snd'].filter(Boolean).join(' ');
      const note = S.sound.includes(a.url) ? ' — играет' : S.live.includes(a.url) ? '' : ' — спит';
      return `<button class="${cls}" data-wa="${esc(a.url)}" title="${esc(a.name)}${note}" aria-label="${esc(a.name)}" aria-pressed="${a.url === S.open}">${mark(a)}</button>`;
    }).join('') + `<button class="ib sm wa-add${picking ? ' on' : ''}" data-wa-act="pick" title="Добавить сайт" aria-label="Добавить сайт">${icon('plus')}</button>`;
    $('#waList .on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  // Экран «Что открыть»: свой список, готовые сайты и любой адрес.
  function renderPick() {
    if (!picking) { pickKey = ''; return; }
    const here = webAppUrl(ax.pageUrl());
    const fresh = here && !list().some((a) => a.url === here) ? here : '';
    const key = JSON.stringify([list(), fresh]);
    if (key === pickKey) return;
    pickKey = key;
    const typed = $('#waIn')?.value || '';
    const focused = document.activeElement?.id === 'waIn';
    const tile = (a) => `<button class="wa-tile" data-wa="${esc(a.url)}">${mark(a)}<span>${esc(a.name)}</span></button>`;
    const chip = (a) => `<button class="chip" data-wa-new="${esc(a.url)}">${esc(a.name)}</button>`;
    $('#waPick').innerHTML = `
      ${list().length ? `<h4>Открыть рядом со страницей</h4><div class="wa-tiles">${list().map(tile).join('')}</div>` : ''}
      <h4>Добавить любой сайт</h4>
      <form class="wa-form" id="waForm"><input type="text" id="waIn" placeholder="Адрес сайта" aria-label="Адрес сайта" spellcheck="false" autocomplete="off" maxlength="2048"><button class="btn primary" type="submit">Добавить</button></form>
      <div class="chips">${fresh ? `<button class="chip wa-here" data-wa-new="${esc(fresh)}" title="${esc(fresh)}">Открытая страница: ${esc(webAppSite(fresh))}</button>` : ''}${missing().map(chip).join('')}</div>
      <p class="wa-note">Приложение остаётся рядом, пока вы ходите по вкладкам. Входы в аккаунты общие с вкладками.</p>`;
    $('#waIn').value = typed;
    if (focused) $('#waIn').focus();
  }

  // ---------- события ----------
  btn.addEventListener('click', toggle);
  panel.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.wa) { if (b.dataset.wa !== S.open) open(b.dataset.wa); return; }
    if (b.dataset.waNew) { const url = add(b.dataset.waNew); if (url) open(url); return; }
    switch (b.dataset.waAct) {
      case 'pick': if (picking && list().length) toggle(); else pick(); break;
      case 'back': send({ cmd: 'web_app_back' }); break;
      case 'reload': send({ cmd: 'web_app_reload' }); break;
      case 'pop': send({ cmd: 'web_app_pop_out' }); break;
      case 'close': close(); break;
    }
  });
  panel.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = $('#waIn');
    const url = add(input.value);
    if (!url) { input.focus(); return; }
    input.value = '';
    open(url);
  });
  panel.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } });
  // Приложений больше, чем влезает: колесо прокручивает значки.
  $('#waList').addEventListener('wheel', (e) => { if (!e.deltaX) e.currentTarget.scrollLeft += e.deltaY; }, { passive: true });

  // Без этого протяжка выделяла бы текст открытых рядом настроек.
  $('#waResizer').addEventListener('mousedown', (e) => e.preventDefault());
  $('#waResizer').addEventListener('pointerdown', (e) => {
    const bar = e.currentTarget;
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('drag');
    const from = e.clientX;
    const width = panel.getBoundingClientRect().width;
    const dir = ax.A.webappsSide === 'left' ? 1 : -1;
    const move = (ev) => {
      ax.A.webappsWidth = Math.round(Math.min(Math.max(width + dir * (ev.clientX - from), 280), Math.max(280, innerWidth * 0.5)));
      configure();
    };
    const up = () => {
      bar.classList.remove('drag');
      bar.removeEventListener('pointermove', move);
      bar.removeEventListener('pointerup', up);
      bar.removeEventListener('pointercancel', up);
      ax.saveSettings();
    };
    bar.addEventListener('pointermove', move);
    bar.addEventListener('pointerup', up);
    bar.addEventListener('pointercancel', up);
  });

  // Сторона и ширина (настройки, раскладка). Панель стоит вплотную к странице: справа —
  // между ней и панелью ИИ, слева — между боковыми вкладками и ней.
  function configure() {
    const w = Number(ax.A.webappsWidth);
    document.documentElement.style.setProperty('--wa-w', `${Math.min(1200, Math.max(280, Number.isFinite(w) ? w : 400))}px`);
    const left = ax.A.webappsSide === 'left';
    app.classList.toggle('wa-left', left);
    const content = $('#content');
    const bar = $('#waResizer');
    if (left ? bar.nextElementSibling !== content : content.nextElementSibling !== bar) {
      if (left) content.before(panel, bar); else content.after(bar, panel);
      // На новом месте панель выезжает заново: webview встанет, когда она остановится.
      if (shown) enter();
    }
    settle();
  }

  // ---------- Настройки → Мини-приложения ----------
  const row = (title, note, control, extra = '') =>
    `<div class="srow" ${extra}><span class="sl"><b>${title}</b>${note ? `<small>${note}</small>` : ''}</span><span class="sc">${control}</span></div>`;
  function sectionHtml() {
    return `
      <div class="card">
        ${row('Мини-приложения', 'Кнопка на панели открывает рядом со страницей Telegram, музыку или любой сайт. Выключите — кнопка исчезнет, а открытые приложения выгрузятся из памяти', '<input type="checkbox" class="tg" data-bkey="web_apps_on">', 'data-kw="мини приложения боковая панель сбоку телеграм telegram музыка мессенджер sidebar web panels веб-панели выключить убрать"')}
        <div class="srow" data-wa-on data-kw="мини приложения сторона справа слева панель"><span class="sl"><b>Где панель</b><small>Ширину меняют, потянув за её край</small></span><span class="sc"><span class="seg" data-key="webappsSide"><button data-v="left">Слева</button><button data-v="right">Справа</button></span></span></div>
        <div class="srow" data-wa-on data-kw="мини приложения память сон усыплять телеграм уведомления фон"><span class="sl"><b>Усыплять спрятанные</b><small id="waSleep"></small></span><span class="sc"><input type="checkbox" class="tg" data-bkey="web_apps_sleep"></span></div>
      </div>
      <div data-wa-on><h4>Список</h4><div class="card">
        <div class="srow" data-kw="добавить мини приложение сайт адрес"><span class="inline"><input type="text" id="waSetIn" placeholder="web.telegram.org" spellcheck="false" maxlength="2048" aria-label="Адрес сайта"><button class="btn primary" data-act="wa-add">Добавить</button></span></div>
        <div class="srow col" id="waSetMore"><span class="sl"><small>Или готовое</small></span><span class="chips" id="waSetChips"></span></div>
        <div class="ns-list" id="waSetList"></div>
      </div></div>
      <div class="note" data-wa-on>${icon('cpu')}<span>Открытое приложение занимает память, как вкладка с тем же сайтом: сколько именно — видно в диспетчере задач (Shift+Esc). Пока приложение не открывали или оно спит, оно не занимает ничего.</span></div>`;
  }
  let setKey = '';
  function syncSheet() {
    const box = $('#waSetList');
    if (!box) return;
    const on = ax.B.web_apps_on !== false;
    for (const el of document.querySelectorAll('#sheet [data-wa-on]')) el.hidden = !on;
    const m = +ax.B.sleep_minutes;
    $('#waSleep').textContent = ax.B.web_apps_sleep === false
      ? 'Выключено: спрятанные приложения остаются в памяти, и уведомления приходят всегда'
      : m ? `Через ${m} мин после закрытия панели, как вкладки. Не засыпают, пока играет звук или остался недописанный текст. Спящий Telegram не присылает уведомлений`
        : 'Сон вкладок выключен в разделе «Память», поэтому и приложения не засыпают';
    const key = JSON.stringify(list());
    if (key === setKey) return;
    setKey = key;
    box.innerHTML = list().length
      ? list().map((a) => `<div class="srow"><span class="sl"><input type="text" class="wa-name" data-wa-name="${esc(a.url)}" value="${esc(a.name)}" maxlength="40" spellcheck="false" aria-label="Название"><small>${esc(webAppSite(a.url))}</small></span><span class="sc"><button class="ib sm" data-wa-rm="${esc(a.url)}" title="Убрать" aria-label="Убрать ${esc(a.name)}">${icon('x')}</button></span></div>`).join('')
      : row('Список пуст', 'Добавьте сайт по адресу или готовое приложение', '');
    const more = missing();
    $('#waSetMore').hidden = !more.length;
    $('#waSetChips').innerHTML = more.map((a) => `<button class="chip" data-wa-new="${esc(a.url)}">${esc(a.name)}</button>`).join('');
  }
  const sheet = $('#sheet');
  function addTyped() {
    const input = $('#waSetIn');
    if (add(input.value)) input.value = ''; else input.focus();
  }
  sheet.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b?.dataset.waRm) remove(b.dataset.waRm);
    else if (b?.dataset.waNew) add(b.dataset.waNew);
    else if (b?.dataset.act === 'wa-add') addTyped();
  });
  sheet.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter') return;
    if (e.target.id === 'waSetIn') addTyped();
    else if (e.target.dataset?.waName) e.target.blur();
  });
  sheet.addEventListener('change', (e) => { if (e.target.dataset?.waName) rename(e.target.dataset.waName, e.target.value); });

  return {
    // Свои поля настроек: дальше они живут в общем B и сохраняются вместе с ним.
    onSettings(s) {
      const apps = Array.isArray(s.web_apps) ? s.web_apps : [];
      Object.assign(ax.B, {
        web_apps_on: s.web_apps_on !== false,
        web_apps_sleep: s.web_apps_sleep !== false,
        web_apps: apps.filter((a) => a && typeof a.url === 'string').map((a) => ({ name: String(a.name || ''), url: a.url })),
      });
    },
    onState(m) {
      const v = m && typeof m === 'object' ? m : {};
      const urls = (x) => (Array.isArray(x) ? x : []);
      S = { open: v.open || null, live: urls(v.live), sound: urls(v.sound) };
      // Открыли приложение (или оно открылось в этом окне) — выбор закрывается.
      if (S.open) picking = false;
    },
    render, configure, sectionHtml, syncSheet, aiOpened,
    // Место webview; null — панели нет, она выезжает или в ней выбор.
    body: () => (ready ? $('#waBody') : null),
  };
}
