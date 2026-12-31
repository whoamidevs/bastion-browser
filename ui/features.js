'use strict';
// Какие функции включены: шаг приветствия «Какие функции включить?» и раздел настроек
// «Функции». Снятая галка выключает функцию и убирает её кнопку с панели, поставленная —
// возвращает и то и другое (у ИИ, паролей и расширений — только кнопку). Подробные настройки
// живут в своих разделах, а отдельного списка выбранного нет: галка показывает то, что есть
// на самом деле.
//
// WARP и Tor — только в приветствии: им нужен перезапуск, поэтому выбор ждёт его конца
// (finish). Работает что-то одно, и без галки щита на панели нет.
function createFeatures(ax) {
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

  // ---------- кнопки ----------
  const onBar = (id) => ax.bar.list().includes(id);
  // Возвращаем на обычное место: перед первой из кнопок, что всегда стоят правее.
  function putOnBar(id, on) {
    const list = ax.bar.list().filter((x) => x !== id);
    if (on) {
      const usual = ax.bar.usual();
      const right = usual.slice(usual.indexOf(id) + 1);
      const at = list.findIndex((x) => right.includes(x));
      list.splice(at < 0 ? list.length : at, 0, id);
    }
    ax.bar.set(list);
  }
  // Кнопки внутри адресной строки (barHide, ui/barkit.js).
  const hidden = () => (Array.isArray(ax.A.barHide) ? ax.A.barHide : []);
  const inOmni = (id) => !hidden().includes(id);
  function putInOmni(id, on) {
    ax.A.barHide = [...hidden().filter((x) => x !== id), ...(on ? [] : [id])];
  }

  // ---------- функции ----------
  const LIST = [
    { id: 'adblock', ic: 'shield', t: 'Блокировка рекламы', n: 'Щит в адресной строке показывает, сколько вырезано',
      on: () => ax.B.adblock !== false,
      set(on) { ax.B.adblock = on; if (on) putInOmni('ab', true); } },
    { id: 'shield', ic: 'eyeOff', t: 'Защита от слежки', n: 'Что сайты узнают о вас. Щит тот же, что у рекламы',
      on: () => ax.B.shield !== false,
      set(on) { ax.B.shield = on; if (on) putInOmni('ab', true); } },
    { id: 'ai', ic: 'sparkles', t: 'Панель ИИ', n: 'Google AI Mode сбоку от страницы',
      on: () => onBar('ai'),
      set(on) { putOnBar('ai', on); } },
    { id: 'ds', ic: 'spark', t: 'Двойной поиск', n: 'Запрос уходит и в <span class="se-name">DuckDuckGo</span>, и в Google AI Mode',
      on: () => ax.B.double_search !== false && inOmni('ds'),
      set(on) { ax.B.double_search = on; putInOmni('ds', on); } },
    { id: 'apps', ic: 'sideApps', t: 'Мини-приложения', n: 'Telegram, музыка или любой сайт рядом со страницей',
      on: () => ax.B.web_apps_on !== false && onBar('apps'),
      set(on) { ax.B.web_apps_on = on; putOnBar('apps', on); } },
    { id: 'tr', ic: 'translate', t: 'Перевод страниц', n: 'Кнопка появляется на страницах на другом языке',
      on: () => ax.translate.offered() && inOmni('tr'),
      set(on) { ax.translate.setOffer(on); putInOmni('tr', on); } },
    { id: 'pw', ic: 'key', t: 'Пароли', n: 'Кнопка с ключом: подставить сохранённый вход',
      on: () => inOmni('pw'),
      set(on) { putInOmni('pw', on); } },
    { id: 'ext', ic: 'puzzle', t: 'Расширения', n: 'Свои расширения Bastion и из магазинов Chrome и Firefox',
      has: () => ax.system().platform === 'windows',
      on: () => onBar('ext'),
      set(on) { putOnBar('ext', on); } },
  ];
  const NET = [
    { id: 'warp', ic: 'net', t: 'WARP', n: 'Сайты видят адрес Cloudflare, а не ваш. Бесплатно', has: () => ax.warp.canStart() },
    { id: 'tor', ic: 'net', t: 'Tor', n: 'Скрывает сильнее, но сайты открываются медленнее', has: () => !!ax.system().tor_ready },
  ];
  const has = (f) => !f.has || f.has();

  // ---------- вид ----------
  const tile = (f, attr) => `<label class="fn" data-fn-tile="${f.id}"><span class="fn-ic">${icon(f.ic)}</span><span class="fn-t"><b>${f.t}</b><small>${f.n}</small></span><input type="checkbox" class="tg" ${attr}="${f.id}"></label>`;
  const tiles = () => `<div class="fns">${LIST.map((f) => tile(f, 'data-fn')).join('')}</div>`;
  const netTiles = () => `<div class="fn-net"><h5>Скрыть свой адрес</h5><div class="fns">${NET.map((f) => tile(f, 'data-fn-net')).join('')}</div>
    <p class="fn-note" data-fn-note></p></div>`;
  const NOTE = {
    '': 'По умолчанию выключено. Включить можно и потом: «Настройки → Tor, WARP и прокси».',
    warp: 'После приветствия Bastion скачает клиент WARP и один раз перезапустится. Включая WARP, вы принимаете <button class="netc-a" data-act="warp-terms">условия</button> и <button class="netc-a" data-act="warp-privacy">политику конфиденциальности</button> Cloudflare.',
    tor: 'После приветствия Bastion перезапустится уже через Tor. Расширения и звонки на сайтах в нём не работают.',
  };

  // Что выбрали из WARP и Tor: '' | 'warp' | 'tor'.
  let net = '';
  // Галки, снятые в приветствии: готовый вариант панели, выбранный после, их не вернёт.
  const off = new Set();

  function sync(box) {
    $$('[data-fn]', box).forEach((el) => {
      const f = LIST.find((x) => x.id === el.dataset.fn);
      el.checked = f.on();
      el.closest('.fn').hidden = !has(f);
    });
    if (net && !has(NET.find((f) => f.id === net))) net = '';
    $$('[data-fn-net]', box).forEach((el) => {
      el.checked = el.dataset.fnNet === net;
      el.closest('.fn').hidden = !has(NET.find((f) => f.id === el.dataset.fnNet));
    });
    $$('.fn-net', box).forEach((el) => { el.hidden = !NET.some(has); });
    $$('[data-fn-note]', box).forEach((el) => {
      if (el.dataset.fnNote === net && el.innerHTML) return;
      el.dataset.fnNote = net;
      el.innerHTML = (net === 'warp' && ax.system().store ? NOTE.warp.replace('скачает клиент WARP и', 'подключит WARP и') : NOTE[net]);
    });
  }

  // ---------- выбор ----------
  function apply(changes) {
    for (const [id, on] of changes) LIST.find((f) => f.id === id).set(on);
    ax.applyAppearance();
    ax.saveSettings();
    ax.refresh();
  }
  // true — это была наша галка.
  function onInput(el) {
    if (el.dataset.fn) {
      if (el.checked) off.delete(el.dataset.fn); else off.add(el.dataset.fn);
      apply([[el.dataset.fn, el.checked]]);
      return true;
    }
    if (el.dataset.fnNet) {
      net = el.checked ? el.dataset.fnNet : '';
      ax.refresh();
      // Условия Cloudflare под галкой должны быть видны сразу, а не после прокрутки.
      el.closest('.fn-net').querySelector('[data-fn-note]').scrollIntoView({ block: 'nearest' });
      return true;
    }
    return false;
  }
  // Пришли на шаг заново, а панель успели сменить: снятое остаётся снятым.
  function keep() {
    if (off.size) apply([...off].map((id) => [id, false]));
  }
  // Приветствие закончилось, настройки уже сохранены: теперь можно и перезапускаться.
  function finish() {
    off.clear();
    if (net === 'warp') ax.warp.start();
    else if (net === 'tor') ax.warp.switchTor(true);
    net = '';
  }

  return { tiles, netTiles, sync, onInput, keep, finish, net: () => net };
}
