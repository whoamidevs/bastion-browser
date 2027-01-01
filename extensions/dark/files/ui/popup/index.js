'use strict';
// Окошко Bastion поверх фоновой части Dark Reader: она хранит настройки и красит страницы.
const PLAIN = { mode: 1, brightness: 100, contrast: 100, sepia: 0, grayscale: 0 };
const SLIDERS = ['brightness', 'contrast', 'sepia', 'grayscale'];
let data;

const send = (type, value) => chrome.runtime.sendMessage({ type: `ui-bg-${type}`, data: value });
const host = () => {
  try {
    const url = new URL(data.activeTab.url);
    return /^https?:$/.test(url.protocol) ? url.host.replace(/^www\./, '') : '';
  } catch {
    return '';
  }
};
const press = (id, value) => {
  for (const button of $(id).children) button.setAttribute('aria-pressed', String(button.dataset.v === String(value)));
};

function draw() {
  const { settings, activeTab: tab } = data;
  const { theme, automation } = settings;
  const name = host();
  $('#on').checked = data.isEnabled;
  $('#here').hidden = !name;
  $('#host').textContent = name;
  $('#this').checked = data.isEnabled && data.isActiveTabEnabled;
  $('#this').disabled = !data.isEnabled || tab.isProtected;
  $('#why').textContent = tab.isProtected ? 'Эту страницу менять нельзя'
    : !data.isActiveTabEnabled && (tab.isInDarkList || tab.isDarkThemeDetected) ? 'Уже тёмный сам' : '';
  press('#mode', theme.mode);
  for (const key of SLIDERS) {
    const input = $(`#${key}`);
    if (document.activeElement !== input) input.value = theme[key];
    input.nextElementSibling.textContent = `${theme[key]} %`;
  }
  $('#reset').hidden = Object.entries(PLAIN).every(([key, value]) => theme[key] === value);
  press('#when', automation.enabled ? automation.mode : '');
  press('#sites', settings.enabledByDefault ? 'all' : 'some');
  const key = settings.enabledByDefault ? 'disabledFor' : 'enabledFor';
  const list = settings[key];
  $('#list').hidden = !list.length;
  $('#list').replaceChildren(...list.map((site) => el('div', { className: 'row' }, el('span', {}, site),
    el('button', { className: 'btn', textContent: 'Убрать', onclick: () => send('change-settings', { [key]: list.filter((s) => s !== site) }) }))));
  $('#tip').textContent = automation.enabled && automation.mode === 'system' ? 'Включается вместе с тёмной темой Bastion.'
    : settings.enabledByDefault ? (list.length ? 'На сайтах из списка цвета не меняются.' : '')
      : list.length ? 'Темнеют только сайты из списка.' : 'Откройте нужный сайт и включите его здесь.';
}

$('#on').addEventListener('change', (event) => {
  send('change-settings', { enabled: event.target.checked, automation: { ...data.settings.automation, enabled: false } });
});
$('#this').addEventListener('change', () => send('toggle-active-tab', {}));
$('#mode').addEventListener('click', ({ target }) => target.dataset.v && send('set-theme', { mode: Number(target.dataset.v) }));
for (const key of SLIDERS) {
  $(`#${key}`).addEventListener('input', ({ target }) => {
    target.nextElementSibling.textContent = `${target.value} %`;
    clearTimeout(target.timer);
    target.timer = setTimeout(() => send('set-theme', { [key]: Number(target.value) }), 120);
  });
}
$('#reset').addEventListener('click', () => send('set-theme', PLAIN));
$('#when').addEventListener('click', ({ target }) => {
  const mode = target.dataset.v;
  if (mode === undefined) return;
  send('change-settings', { enabled: true, automation: { ...data.settings.automation, enabled: !!mode, mode } });
});
$('#sites').addEventListener('click', ({ target }) => {
  if (target.dataset.v) send('change-settings', { enabledByDefault: target.dataset.v === 'all' });
});

const show = (fresh) => {
  data = fresh;
  draw();
};
chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === 'bg-ui-changes') show(message.data);
});
send('subscribe-to-changes');
addEventListener('pagehide', () => send('unsubscribe-from-changes'));
send('get-data').then((answer) => show(answer.data));
