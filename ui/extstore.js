'use strict';
// «Настройки → Расширения → От Bastion»: карточки расширений из каталога на GitHub
// (src/app/extensions/gallery.rs). Установка, обновление и удаление — прямо на карточке.
function createExtStore(ax, { sheet, request }) {
  const $ = (s, r = document) => r.querySelector(s);
  let items = null;
  let error = '';
  let loading = false;
  let installed = new Map();
  let busy = false;
  /// Что ставится сейчас; Bastion ставит по одному.
  let installing = null;
  let confirming = null;

  const sectionHtml = () => `
    <div class="xg-list" id="xgList"></div>
    <div class="note xg-note" id="xgNote" hidden>${icon('globe')}<span></span></div>
    <p class="xg-foot">Расширения скачиваются с GitHub, только когда вы нажимаете «Установить». Их код открыт, как и код Bastion.</p>`;

  function load() {
    if (loading) return;
    loading = true;
    ax.send({ cmd: 'extension_gallery' });
  }
  function onItems(message) {
    loading = false;
    items = message.items;
    error = message.error || '';
    draw();
  }
  function onInstall(on) {
    if (!on) installing = null;
    busy = on;
    draw();
  }
  function render(list, working) {
    installed = new Map(list.map((item) => [item.id, item]));
    busy = working || !!installing;
    draw();
  }

  function older(a, b) {
    const [x, y] = [a, b].map((v) => String(v).split('.').map(Number));
    for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) < (y[i] || 0);
    return false;
  }
  function draw() {
    const list = $('#xgList', sheet);
    if (!list) return;
    const note = $('#xgNote', sheet);
    note.hidden = !error;
    $('span', note).textContent = error ? `${error} Показан последний известный список.` : '';
    if (!items) { list.innerHTML = '<div class="xg-wait">Загружаю список…</div>'; return; }
    $('.xg-wait', list)?.remove();
    const cards = new Map(Array.from(list.children, (card) => [card.dataset.slug, card]));
    for (const item of items) {
      let card = cards.get(item.slug);
      if (!card) {
        card = document.createElement('article');
        card.className = 'xg srow';
        card.dataset.slug = item.slug;
        card.dataset.kw = 'расширение плагин';
        card.innerHTML = `
          <img alt="">
          <div class="xg-t"><b></b><p></p></div>
          <div class="xg-do">
            <button type="button" class="btn primary" data-act="xg-install"></button>
            <button type="button" class="btn" data-act="extension-open">Открыть</button>
            <input type="checkbox" class="tg">
          </div>
          <details><summary>Подробнее</summary>
            <p class="xg-how"></p><p class="xg-access"></p>
            <div class="xg-end"><small></small><button type="button" class="btn ghost" data-act="xg-remove"></button></div>
          </details>`;
      }
      cards.delete(item.slug);
      list.append(card);
      fill(card, item);
    }
    for (const card of cards.values()) card.remove();
  }
  function fill(card, item) {
    const own = installed.get(item.id);
    const now = installing === item.slug;
    const update = own && own.version && older(own.version, item.version);
    const image = $('img', card);
    if (image.getAttribute('src') !== item.icon) image.src = item.icon;
    $('.xg-t b', card).textContent = item.name;
    $('.xg-t p', card).textContent = item.about;
    $('.xg-how', card).textContent = item.how;
    $('.xg-access', card).textContent = item.access;
    const size = `${Math.max(1, Math.round(item.size / 1024))} КБ`;
    $('.xg-end small', card).textContent = own ? `Версия ${own.version || item.version}` : `Версия ${item.version}, ${size}`;
    const install = $('[data-act="xg-install"]', card);
    install.hidden = !!own && !update;
    install.disabled = busy || !item.fits;
    install.classList.toggle('busy', now);
    install.textContent = now ? 'Загрузка…' : !item.fits ? `Нужен Bastion ${item.min_bastion}` : update ? 'Обновить' : 'Установить';
    const open = $('[data-act="extension-open"]', card);
    open.hidden = !own || !own.can_open || update;
    open.disabled = busy || !own?.enabled;
    open.dataset.extensionId = item.id;
    const toggle = $('.tg', card);
    toggle.hidden = !own;
    toggle.disabled = busy;
    toggle.checked = !!own?.enabled;
    toggle.dataset.extensionToggle = item.id;
    toggle.setAttribute('aria-label', `${item.name}: включено`);
    const remove = $('[data-act="xg-remove"]', card);
    remove.hidden = !own;
    remove.disabled = busy;
    remove.textContent = confirming === item.slug ? 'Удалить вместе с данными' : 'Удалить';
    remove.classList.toggle('danger', confirming === item.slug);
  }

  function act(button) {
    const { slug } = button.closest('.xg').dataset;
    const item = items.find((other) => other.slug === slug);
    if (busy || !item) return;
    if (button.dataset.act === 'xg-install') {
      installing = slug;
      busy = true;
      draw();
      ax.send({ cmd: 'extension_gallery_install', slug });
    } else if (confirming !== slug) {
      // Вместе с расширением пропадают его данные: выделения, списки сайтов.
      confirming = slug;
      draw();
      setTimeout(() => { if (confirming === slug) { confirming = null; draw(); } }, 4000);
    } else {
      confirming = null;
      request({ cmd: 'extension_remove', id: item.id });
    }
  }

  return { sectionHtml, load, onItems, onInstall, render, act };
}
