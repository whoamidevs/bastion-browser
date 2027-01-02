// Собирает итоги run.mjs из папки и печатает, чем Bastion отличился от Edge на тех же сайтах.
// report.mjs <папка>; рядом ложится общий result.json.
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
const result = {};
for (const file of fs.readdirSync(dir).filter((f) => /^result-.*\.json$/.test(f))) {
  for (const [name, { url, ...modes }] of Object.entries(JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8')))) Object.assign(result[name] ||= { url }, modes);
}
fs.writeFileSync(path.join(dir, 'result.json'), JSON.stringify(result, null, 1));

// Расхождения с Edge: что смотреть первым.
for (const [name, row] of Object.entries(result)) {
  for (const mode of ['default', 'off', 'max']) {
    const [a, b] = [row[mode]?.look, row.edge?.look];
    if (!row[mode] || !row.edge) continue;
    const odd = [];
    if (!a || !b || a.gone || b.gone) odd.push(`не сравнить (${row[mode].fail || a?.gone || ''} / ${row.edge.fail || b?.gone || ''})`);
    else {
      if (a.text < b.text * 0.6 && b.text > 300) odd.push(`текста ${a.text} против ${b.text}`);
      if (a.locked && !b.locked) odd.push('прокрутка заперта');
      if (a.cover && !b.cover) odd.push(`накрыто: ${a.cover}`);
      if (a.broken.length > b.broken.length) odd.push(`битые картинки: ${a.broken.join(' ')}`);
      if (a.wide > 20 && b.wide <= 20) odd.push(`шире окна на ${a.wide}`);
      if (a.buttons < b.buttons * 0.5 && b.buttons > 6) odd.push(`кнопок ${a.buttons} против ${b.buttons}`);
      const fresh = row[mode].errors.filter((e) => !row.edge.errors.some((x) => x.split('\n')[0] === e.split('\n')[0]));
      if (fresh.length) odd.push(`ошибки: ${[...new Set(fresh.map((e) => e.split('\n')[0]))].slice(0, 3).join(' | ')}`);
    }
    if (JSON.stringify(row[mode].steps) !== JSON.stringify(row.edge.steps)) odd.push(`шаги: ${JSON.stringify(row[mode].steps)} против ${JSON.stringify(row.edge.steps)}`);
    if (odd.length) console.log(`РАЗНИЦА ${mode} ${name}: ${odd.join('; ')}`);
  }
}
