// Окошко Bastion: выключает клавиши на открытом сайте тем же правилом, что и страница настроек.
import './lib/utils.js';
import './lib/settings.js';

const { Settings } = globalThis;
const box = document.querySelector('#this');
const why = document.querySelector('#why');
const [[tab]] = await Promise.all([chrome.tabs.query({ active: true, currentWindow: true }), Settings.onLoaded()]);
let site = null;
try {
  site = new URL(tab.url);
} catch { /* адрес не виден: служебная страница */ }

if (site && /^https?:$/.test(site.protocol)) {
  document.querySelector('#host').textContent = site.host.replace(/^www\./, '');
  const pattern = `https?://${site.host}/*`;
  const same = (rule) => rule.pattern === pattern;
  const covers = ({ pattern: text }) => new RegExp(`^${text.replace(/\*/g, '.*')}`).test(site.href);
  const draw = () => {
    const rules = Settings.get('exclusionRules').filter(covers);
    box.checked = !rules.some((rule) => !rule.passKeys);
    box.disabled = !box.checked && !rules.some(same);
    why.textContent = box.disabled ? 'Выключено правилом в настройках' : '';
  };
  box.addEventListener('change', async () => {
    const rules = Settings.get('exclusionRules').filter((rule) => !same(rule));
    await Settings.set('exclusionRules', box.checked ? rules : [...rules, { pattern, passKeys: '' }]);
    draw();
  });
  draw();
} else {
  box.disabled = true;
  why.textContent = 'Здесь клавиши не работают';
}
document.querySelector('#options').addEventListener('click', () => chrome.tabs.create({ url: chrome.runtime.getURL('pages/options.html') }));
