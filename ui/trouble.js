'use strict';
// Окошко «Сайт не работает»: страница не открылась, открылась пустой, не пускает или просит
// выключить блокировщик. Замечает и решает, что предложить, Rust (src/app/trouble.rs), сюда
// приходит готовый случай вкладки (trouble), обратно — что выбрал человек.

function createTrouble(ax) {
  const $ = (s, r = document) => r.querySelector(s);
  const { esc } = ax;
  const box = $('#hlp');
  // Случаи по вкладкам: окошко видно только у активной.
  const cases = new Map();
  let shown = '';
  // Кнопки оживают не сразу: щелчок, начатый на странице, не должен попасть в них.
  const ARM_MS = 450;
  let armedAt = 0;

  const proxy = (c) => (c.via === 'warp' || (c.via === 'bypassed' && ax.B.proxy_mode === 'warp') ? 'WARP' : 'прокси');
  // Что случилось: [заголовок, пояснение].
  const WHAT = {
    refused: (c) => [`${c.host} не пускает`, c.steps.includes('no_spoof') ? 'Сайту могла не понравиться подмена данных о браузере' : c.steps.includes('proxied') ? `Он открыт напрямую, мимо ${proxy(c)}` : c.via === 'tor' ? 'Многие сайты не пускают с адресов Tor' : `Сайты часто не пускают с адресов, как у ${proxy(c)}`],
    blank: (c) => [`${c.host} открылся не до конца`, c.steps.includes('no_block') ? 'Странице может не хватать того, что остановил блокировщик' : 'Странице могла помешать защита от слежки'],
    adwall: (c) => [`${c.host} просит выключить блокировщик`, 'Без этого сайт не показывает страницу'],
    images: (c) => [`На ${c.host} не видно картинок`, 'Их мог остановить блокировщик'],
    loop: (c) => [`${c.host} открывается по кругу`, 'Обычно так бывает, когда сайту не нравится защита'],
    down: (c) => [`${c.host} сейчас не работает`, `Сайт ответил ошибкой${c.status ? ` ${c.status}` : ''}. Защита тут ни при чём, попробуйте чуть позже`],
    slow: (c) => [`${c.host} не отвечает`, c.steps.includes('direct') ? `Дело может быть в ${proxy(c)}: этот сайт можно открыть напрямую` : c.steps.includes('proxied') ? `Он открыт напрямую, мимо ${proxy(c)}: этот сайт стоит в списке исключений` : c.steps.includes('circuit') ? 'Он может не пускать с этого адреса Tor. Поможет другая цепочка' : c.steps.includes('warp') ? 'Если его блокирует провайдер, поможет WARP' : 'Сайт перегружен или связь слабая'],
    offline: (c) => [`${c.host} не открылся`, c.steps.includes('direct') ? `С ${proxy(c)} он недоступен, но его можно открыть напрямую` : c.steps.includes('proxied') ? `Напрямую он недоступен. Он стоит в списке сайтов мимо ${proxy(c)}` : c.steps.includes('circuit') ? 'Он может не пускать с этого адреса Tor. Поможет другая цепочка' : 'Если его блокирует провайдер, поможет WARP'],
    proxy: (c) => [`${c.host} не открылся`, 'Прокси не ответил'],
    certificate: (c) => [`${c.host}: плохой сертификат`, 'Сайт не доказал, что он настоящий. Лучше не вводить на нём данные'],
    asked: (c) => (c.steps.length ? ['Попробуем починить', `Начните с первого. Выключится только на ${c.host}, и всё можно вернуть`] : ['Защита тут ни при чём', `На ${c.host} она уже выключена. Похоже, дело в самом сайте`]),
  };
  const STEP = {
    no_block: ['shield', () => 'Открыть без блокировки рекламы'],
    no_spoof: ['eyeOff', () => 'Открыть без защиты от слежки'],
    no_shield: ['shield', () => 'Открыть совсем без защиты'],
    direct: ['globe', (c) => (c.via === 'warp' ? 'Открыть без WARP' : 'Открыть без прокси'), 'Сайт увидит ваш настоящий IP-адрес'],
    proxied: ['shield', (c) => `Открыть через ${proxy(c)}`],
    warp: ['shield', () => 'Включить WARP', 'Все вкладки пойдут через Cloudflare'],
    circuit: ['reload', () => 'Подобрать другую цепочку Tor', 'Загрузки и соединения в других вкладках прервутся'],
    retry: ['reload', () => 'Попробовать ещё раз'],
  };
  // Что сделано — для «Заработало?».
  const DONE = { no_block: 'без блокировки рекламы', no_spoof: 'без защиты от слежки', no_shield: 'совсем без защиты', direct: 'напрямую, мимо прокси' };
  const done = (c) => (c.step === 'proxied' ? `через ${proxy(c)}` : DONE[c.step]);

  function html(c) {
    const head = (ic, title, note, close = true) => `<div class="trp-head"><span class="trp-ic hlp-ic">${icon(ic)}</span>
      <span class="trp-t"><b>${esc(title)}</b>${note ? `<small>${esc(note)}</small>` : ''}</span>${close ? `<button class="ib sm pm-x" data-hlp="close" title="Закрыть">${icon('x')}</button>` : ''}</div>`;
    if (c.stage === 'wait' && c.step === 'circuit') return head('reload', 'Подбираю цепочку Tor', `${c.host} · попытка ${c.circuit} из ${c.circuits}`);
    if (c.stage === 'wait') return head('reload', 'Открываю заново', `${c.host} ${done(c) || ''}`);
    if (c.stage === 'ask') {
      return `${head('check', 'Теперь работает?', `${c.host} открыт ${done(c) || 'заново'}`)}
        <div class="xap-acts pm-acts"><button class="btn ghost" data-hlp="failed">Не помогло</button><span class="grow"></span>
          <button class="btn" data-hlp="undo">${['direct', 'proxied'].includes(c.step) ? 'Вернуть' : 'Вернуть защиту'}</button><button class="btn primary" data-hlp="keep">Да, оставить</button></div>`;
    }
    const [title, note] = c.step === 'circuit' && c.steps.length ? [`${c.host} не пускает`, c.circuit > 1 ? `Не открылся и с ${c.circuit} новыми цепочками Tor` : 'Новая цепочка Tor не помогла'] : c.step && c.steps.length ? ['Не помогло, я всё вернул', 'Попробуйте другое'] : c.step ? ['Это не помогло', `Всё вернул как было. Похоже, ${c.host} сейчас не работает сам по себе`] : (WHAT[c.trouble] || WHAT.blank)(c);
    const steps = c.steps.map((s) => {
      const [ic, name, warn] = STEP[s];
      return `<button class="pm-row hlp-step" data-hlp="do" data-step="${s}">${icon(ic)}<span><b>${esc(name(c))}</b>${warn ? `<small>${esc(warn)}</small>` : ''}</span></button>`;
    }).join('');
    // Сам пришёл — его можно и не звать больше; позвал человек — незачем и предлагать.
    const never = c.trouble !== 'asked' ? '<div class="pm-foot"><button class="lnk" data-hlp="never">Больше не предлагать</button></div>' : '';
    return `${head('alert', title, note)}${steps ? `<div class="pm-list">${steps}</div>` : ''}${never}`;
  }

  function place() {
    const r = $('#omni')?.getBoundingClientRect();
    const w = Math.min(360, innerWidth - 16);
    box.style.width = `${w}px`;
    const seen = r && r.width > 0 && r.bottom > 0;
    const left = seen ? Math.min(Math.max(8, r.right - w), innerWidth - 8 - w) : (innerWidth - w) / 2;
    const up = seen && r.top > innerHeight / 2;
    box.classList.toggle('up', !!up);
    const top = !seen ? 56 : up ? r.top - 8 - box.offsetHeight : r.bottom + 8;
    Object.assign(box.style, { left: `${Math.round(left)}px`, top: `${Math.max(8, Math.round(top))}px` });
  }

  // Активная вкладка сменилась или её случай изменился.
  function sync() {
    const t = ax.activeTab();
    const c = ax.isPage(t) && !t.sleeping ? cases.get(t.id) : null;
    const text = c ? html(c) : '';
    const key = c ? `${t.id}|${text}` : '';
    if (key === shown) { if (c) place(); return; }
    const was = shown;
    shown = key;
    if (!c) {
      box.classList.remove('on');
      ax.setOverlay('hlp', false);
      return;
    }
    box.innerHTML = text;
    armedAt = performance.now() + ARM_MS;
    box.classList.add('on');
    place();
    if (!was) ax.setOverlay('hlp', true);
  }

  function onTrouble(m) {
    if (m.view) cases.set(m.id, m.view); else cases.delete(m.id);
    sync();
  }
  // Вкладок больше нет — случаи не нужны.
  function prune(ids) {
    for (const id of cases.keys()) if (!ids.has(id)) cases.delete(id);
  }

  box.addEventListener('click', (e) => {
    const b = e.target.closest('[data-hlp]');
    if (!b || performance.now() < armedAt) return;
    ax.send({ cmd: 'trouble', act: b.dataset.hlp, step: b.dataset.step || null });
  });
  addEventListener('resize', () => { if (shown) requestAnimationFrame(place); });

  return { onTrouble, sync, prune, ask: () => ax.send({ cmd: 'trouble', act: 'ask' }), has: (id) => cases.has(id) };
}
