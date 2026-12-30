// Разбор обхода с HINTS: на скольких сайтах подсказка «Сайт не работает» пришла бы, не зря ли,
// и что сломалось под защитой, а она промолчала. node hints.js telemetry.jsonl
const fs = require('fs');
const rows = fs.readFileSync(process.argv[2], 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
// Как `Look::trouble` в src/tabs/trouble.rs.
const what = (l) => {
  if (!l) return '';
  const short = l.text < 1200;
  if (l.says === 'refused' || ([403, 429].includes(l.status) && short)) return 'refused';
  if (l.says === 'adwall') return 'adwall';
  if (l.says === 'down' || (l.status >= 500 && l.status < 600 && short)) return 'down';
  if (l.status >= 400) return '';
  if ((l.text < 25 && !l.media && !l.input) || (l.bones >= 4 && l.text < 400) || l.says === 'crashed') return 'blank';
  return l.dead >= 8 && l.dead * 10 >= (l.dead + l.alive) * 6 ? 'images' : '';
};
// Поломка — то, что видно оба раза. Без остановленных запросов картинки ни при чём.
const told = (v) => { const [a, b] = v.looks || []; const t = what(a) && what(b); return t === 'images' && !v.cut ? '' : t || ''; };
const fine = (v) => v.status > 0 && v.status < 400 && v.page && v.page.text > 200;
const poor = (a, b) => fine(a) && (!(b.status > 0 && b.status < 400) || !b.page || b.page.gone || b.page.text < a.page.text * 0.6 || b.page.imgs < a.page.imgs * 0.5 - 1 || b.page.tall < a.page.tall * 0.5);
const open = rows.filter((r) => r.plain.looks && r.plain.looks.length === 2);
console.log(`сайтов ${rows.length}, открылось ${open.length}`);
for (const mode of ['plain', 'base', 'max']) {
  const tips = open.filter((r) => told(r[mode]));
  const count = {};
  for (const r of tips) (count[told(r[mode])] ||= []).push(r.site);
  console.log(`\n== подсказка, ${mode}: ${tips.length}`);
  for (const [k, v] of Object.entries(count)) console.log(`${k} ${v.length}: ${v.join(' ')}`);
  if (mode === 'plain') continue;
  const only = tips.filter((r) => !told(r.plain));
  console.log(`только с защитой (${only.length}): ${only.map((r) => `${r.site}:${told(r[mode])}`).join(' ')}`);
  const worse = open.filter((r) => poor(r.plain, r[mode]));
  console.log(`страница беднее, чем без защиты (${worse.length}), подсказка есть у ${worse.filter((r) => told(r[mode])).length}: ${worse.map((r) => `${r.site}${told(r[mode]) ? '+' : ''} ${r.plain.page.text}/${(r[mode].page || {}).text}`).join(', ')}`);
}
