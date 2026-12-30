// Чем один слепок отличается от другого. node diff.js <образец.json> <слепок.json>
const [a, b] = process.argv.slice(2).map((f) => JSON.parse(require('fs').readFileSync(f, 'utf8')));
const cut = (s) => (s === undefined ? '—' : String(s).length > 260 ? `${String(s).slice(0, 260)}…` : String(s));
const list = (s) => { try { const v = JSON.parse(s); return Array.isArray(v) ? v : null; } catch { return null; } };
let n = 0;
for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
  if (a[k] === b[k]) continue;
  n++;
  const [x, y] = [list(a[k]), list(b[k])];
  if (/ключи$/.test(k) && a[k] && b[k]) {
    const [p, q] = [a[k].split(','), b[k].split(',')];
    const [gone, extra] = [p.filter((v) => !q.includes(v)), q.filter((v) => !p.includes(v))];
    console.log(`${k}: ${gone.length || extra.length ? `нет ${gone.join(' ') || '—'}; лишние ${extra.join(' ') || '—'}` : `другой порядок с ${p.findIndex((v, i) => v !== q[i])}-го`}`);
  } else if (x && y && x.length === y.length && x.length > 5) {
    // Описание функции: только разошедшиеся места.
    console.log(`${k}: ${x.map((v, i) => (JSON.stringify(v) === JSON.stringify(y[i]) ? '' : `[${i}] ${cut(JSON.stringify(v))} → ${cut(JSON.stringify(y[i]))}`)).filter(Boolean).join('; ')}`);
  } else console.log(`${k}: ${cut(a[k])} → ${cut(b[k])}`);
}
console.log(`отличий: ${n}`);
