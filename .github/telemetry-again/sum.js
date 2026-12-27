// Временно: разбор второго обхода. node sum.js <папка с частями> <папка для итогов>
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const [dir, out] = process.argv.slice(2);
fs.mkdirSync(out, { recursive: true });
const files = fs.readdirSync(dir, { recursive: true }).map(String);
const rows = files.filter((f) => f.endsWith('.jsonl')).flatMap((f) => fs.readFileSync(path.join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)));
const base = (h) => { const p = h.split('.'); const n = p.length > 2 && p[p.length - 1].length === 2 && p[p.length - 2].length <= 3 ? 3 : 2; return p.slice(-n).join('.'); };
const live = rows.filter((r) => r.status > 0 && r.status < 400 && r.text > 200);
let A = `сайтов ${rows.length} открылось ${live.length}\n`;
let stop = 0, all = 0; const ss = new Set();
for (const r of rows) for (const q of r.reqs) { all++; if (q.x) { stop++; ss.add(r.site); } }
A += `видов запросов ${all}, остановлено ${stop} на ${ss.size} сайтах\n`;
const jar = {}; let cs = new Set(), rowsC = 0, long = 0;
for (const r of live) for (const c of r.cookies || []) if (c[0] && base(c[0]) !== base(new URL(r.url || `https://${r.site}`).hostname)) { rowsC++; if (c[2] > 300 * 86400) long++; cs.add(r.site); (jar[base(c[0])] ||= new Set()).add(r.site); }
A += `чужие cookie: ${cs.size} сайтов, ${rowsC} записей, ${long} дольше 300 дней: ${Object.entries(jar).sort((a, b) => b[1].size - a[1].size).slice(0, 60).map(([k, v]) => `${k}:${v.size}`).join(' ')}\n`;
const beaconish = (q) => {
  const z = q.z == null ? -1 : +q.z, c = q.c || '';
  if (q.t === 'ping') return 'ping';
  if (q.m === 'POST' && (q.s === 204 || q.s === 202 || (z >= 0 && z <= 60))) return 'post';
  if ((q.t === 'image' || /image\/gif/.test(c)) && (q.s === 204 || (z >= 0 && z <= 120)) && q.u.includes('?')) return 'pixel';
  if ((q.t === 'xhr' || q.t === 'fetch') && q.s === 204 && q.m === 'GET') return 'get204';
  return '';
};
const group = (third) => {
  const G = new Map(); let tot = 0; const sites = new Set();
  for (const r of rows) for (const q of r.reqs) {
    if (q.x) continue; const k = beaconish(q); if (!k) continue; let u; try { u = new URL(q.u); } catch { continue; }
    if ((base(u.hostname) !== base(r.site)) !== third) continue;
    tot += q.n || 1; sites.add(r.site);
    const p = u.pathname.replace(/[0-9a-f]{12,}|\d{3,}/gi, '*').slice(0, 80);
    const key = base(u.hostname); const g = G.get(key) || { n: 0, s: new Set(), p: new Map(), k: new Set() };
    g.n += q.n || 1; g.s.add(r.site); g.k.add(k); g.p.set(u.hostname + p, (g.p.get(u.hostname + p) || 0) + 1); G.set(key, g);
  }
  return `${third ? 'ЧУЖИЕ' : 'СВОИ'} отчёты, что прошли: ${tot} с ${sites.size} сайтов, групп ${G.size}\n` + [...G].sort((a, b) => b[1].s.size - a[1].s.size || b[1].n - a[1].n).slice(0, 420)
    .map(([k, g]) => `${g.s.size} ${g.n} ${k} ${[...g.k].join()} ${[...g.p].sort((a, b) => b[1] - a[1]).slice(0, 3).map((x) => x[0].slice(0, 100)).join(' | ')}`).join('\n') + '\n';
};
A += group(true);
const B = group(false);
// Чужие скрипты, которые грузятся на многих сайтах: вдруг среди них слежка.
const S = new Map();
for (const r of rows) for (const q of r.reqs) if (!q.x && q.t === 'script') { let h; try { h = new URL(q.u).hostname; } catch { continue; } if (base(h) === base(r.site)) continue; (S.get(h) || S.set(h, new Set()).get(h)).add(r.site); }
const C = 'чужие скрипты: ' + [...S].filter(([, v]) => v.size > 2).sort((a, b) => b[1].size - a[1].size).slice(0, 500).map(([k, v]) => `${k}:${v.size}`).join(' ') + '\n';
// Страницы, которые со списками вышли беднее.
const bad = rows.filter((r) => r.look && r.look.broken);
const f = (l) => (l ? `${l.status}/${l.text}/${l.imgs}/${l.tall}` : '-');
const D = `сравнили ${rows.filter((r) => r.look && r.look.plain).length}, разошлись ${rows.filter((r) => r.look && r.look.plain2).length}, дважды ${bad.length}\n` + bad.map((r, i) => {
  const l = r.look; const err = (l.now2.errors || []).filter((e) => !(l.plain2.errors || []).includes(e)).slice(0, 4).join(' ~ ');
  const own = [...new Set(r.reqs.filter((q) => q.x && (q.t === 'script' || q.t === 'xhr' || q.t === 'fetch' || q.t === 'document')).map((q) => `${q.u.replace(/^https?:\/\//, '').split('?')[0].slice(0, 70)} <${q.x.slice(0, 50)}>`))].filter((s) => s.startsWith(base(r.site)) || s.includes(base(r.site).split('.')[0])).slice(0, 6).join(' ; ');
  return `#${i} ${r.site} | ${f(l.plain)} → ${f(l.now)} | ${f(l.plain2)} → ${f(l.now2)} | ${err} | ${own}`;
}).join('\n') + '\n';
for (const [n, t] of Object.entries({ a: A, b: B, c: C, d: D })) fs.writeFileSync(path.join(out, `${n}.txt`), t);
// Снимки парами, по 10 сайтов на лист.
const shots = bad.map((r, i) => [i, r.site.replace(/[^a-z0-9.-]/gi, '_')]).map(([i, n]) => [i, n, ...['plain', 'now'].map((k) => files.find((x) => path.basename(x) === `${n}-${k}.jpg`))]).filter((s) => s[2] || s[3]);
for (let i = 0; i < shots.length; i += 10) {
  const args = ['-background', '#222', '-fill', 'white', '-pointsize', '16'];
  for (const [n, name, p, q] of shots.slice(i, i + 10)) for (const [k, x] of [['как есть', p], ['со списками', q]]) args.push('-label', `#${n} ${name} ${k}`, x ? path.join(dir, x) : 'xc:gray[340x200]');
  try { execFileSync('montage', [...args, '-tile', '4x5', '-geometry', '340x200+3+3', '-quality', '32', path.join(out, `s${i / 10}.jpg`)]); } catch (e) { fs.writeFileSync(path.join(out, `s${i / 10}.txt`), String(e).slice(0, 500)); }
}
