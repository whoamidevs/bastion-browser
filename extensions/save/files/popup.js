// Окошко Bastion: просит фон SingleFile сохранить страницу под окошком и показывает ход.
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
const buttons = [$('#page'), $('#selection')];
const say = (text, value) => {
  $('#state').hidden = false;
  $('#text').textContent = text;
  $('#bar').hidden = value === undefined;
  if (value === null) $('#bar').removeAttribute('value'); else if (value !== undefined) $('#bar').value = value;
};
const tasks = async () => ((await chrome.runtime.sendMessage({ method: 'downloads.getInfo' })) || []).filter((task) => task.tabId === tab.id);

let site = null;
try {
  site = new URL(tab.url);
} catch { /* адрес не виден: служебная страница */ }
const works = site && /^https?:$/.test(site.protocol);
if (site && works) $('#host').textContent = site.host.replace(/^www\./, '');

let failed = false;
let watching = false;
async function watch() {
  watching = true;
  say('Сохраняю…', null);
  const until = Date.now() + 1500;
  let seen = false;
  for (;;) {
    const now = await tasks().catch(() => []);
    seen ||= now.length > 0;
    if (failed || (!now.length && (seen || Date.now() > until))) break;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  watching = false;
  for (const button of buttons) button.disabled = false;
  $('#page').textContent = 'Сохранить страницу';
  say(failed ? 'Не получилось. Обновите страницу и попробуйте снова.' : 'Готово, файл отправлен в «Загрузки»');
}

chrome.runtime.onMessage.addListener((message, sender) => {
  if (sender.tab?.id !== tab.id || !watching) return;
  if (message.method === 'ui.processProgress' && message.maxIndex) say('Сохраняю…', message.index / message.maxIndex);
  if (message.method === 'ui.processError') failed = true;
});

async function save(selected) {
  failed = false;
  for (const button of buttons) button.disabled = true;
  await chrome.runtime.sendMessage({ method: 'ui.bastionSave', tabId: tab.id, selected });
  await watch();
}
$('#page').addEventListener('click', () => save(false));
$('#selection').addEventListener('click', () => save(true));
$('#options').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('src/ui/pages/options.html') }));

if (!works) {
  for (const button of buttons) button.disabled = true;
  $('#hint').textContent = 'Служебную страницу сохранить нельзя. Откройте любой сайт.';
} else {
  const [picked] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, func: () => String(getSelection()).trim().length }).catch(() => []);
  $('#selection').hidden = !picked?.result;
  if ((await tasks().catch(() => [])).length) {
    for (const button of buttons) button.disabled = true;
    watch();
  }
}
