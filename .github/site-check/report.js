// Разбор итогов crawl.js: что щит пропустил, где ошибся и что сломала подмена.
// node report.js sites.jsonl [сколько строк в списках]
const fs = require('fs');
const [file, top = 40] = process.argv.slice(2);
const rows = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const host = (u) => { try { return new URL(u).hostname; } catch { return ''; } };
const table = (title, map) => {
  const all = [...map].map(([k, v]) => [k, v instanceof Set ? v : new Set([v])]).sort((a, b) => b[1].size - a[1].size);
  console.log(`\n== ${title} (${all.length})`);
  for (const [k, v] of all.slice(0, top)) console.log(`${String(v.size).padStart(4)}  ${k}  [${[...v].slice(0, 4).join(', ')}]`);
};
const bag = () => { const m = new Map(); m.put = (k, v) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(v); }; return m; };

const live = rows.filter((r) => r.watch.status > 0 && r.watch.status < 400 && (r.watch.text > 300 || r.watch.nodes > 200));
console.log(`сайтов ${rows.length}, открылось ${live.length}; не открылись: ${rows.filter((r) => !live.includes(r)).map((r) => `${r.site}:${r.watch.status || r.watch.fail || '?'}`.slice(0, 40)).join(' ')}`);
const noted = (v) => v.noted.flatMap(([, , m]) => m.k);
const kinds = bag(); const actions = bag(); const records = bag(); const replays = bag();
const marks = bag(); const wrapped = bag(); const listeners = bag(); const missed = bag(); const extra = bag(); const facts = bag(); const fonts = bag();
for (const r of live) {
  const seen = noted(r.watch);
  for (const [kind, by] of seen) { kinds.put(kind, r.site); if (kind === 'actions') actions.put(by, r.site); if (kind === 'record') records.put(by, r.site); if (kind === 'replay') replays.put(by, r.site); }
  for (const [u, m] of Object.entries(r.watch.marks)) for (const n of m) marks.put(`${n}  ${host(u)}`, r.site);
  const truth = {};
  const by = new Map();
  for (const [, , [kind, info, urls]] of r.watch.facts) {
    (truth[kind] ||= []).push([info, urls]);
    facts.put(`${kind} ${/^(nav|fonts|webgl|permissions|screen|audio)/.test(kind) ? info : ''}`, r.site);
    if (kind.startsWith('fonts')) fonts.put(`${kind} ${info} ${host(urls[0] || '')}`, r.site);
    if (kind !== 'listen') continue;
    const hosts = [...new Set(urls.map(host))];
    if (hosts.length > 1) wrapped.put(`${hosts[0]} ← ${hosts[1]}`, r.site);
    for (const u of urls.slice(0, 1)) { if (!by.has(u)) by.set(u, new Set()); by.get(u).add(info.replace(/@.*/, '')); }
  }
  for (const [u, set] of by) if (/mouse(move)|pointermove/.test([...set]) && /key|input/.test([...set])) listeners.put(`${u}  ${[...set].sort()}`, r.site);
  const has = (k) => seen.some(([x]) => x === k);
  for (const [t, k] of [['canvas', 'canvas'], ['gpu', 'gpu'], ['audio', 'audio'], ['timezone', 'timezone'], ['battery', 'battery'], ['rtc', 'rtc'], ['voices', 'voices'], ['media-devices', 'media'], ['ua-details', 'browser']]) {
    if (truth[t] && !has(k)) for (const [info, urls] of truth[t]) missed.put(`${k}: ${info} ${host(urls[0] || '')}`, r.site);
    if (!truth[t] && has(k)) extra.put(k, r.site);
  }
}
table('виды у щита', kinds); table('«следит за мышью» — кто', actions); table('запись страницы у щита', replays); table('программы записи у щита', records);
table('приметы записи в скриптах', marks); table('кто оборачивает addEventListener', wrapped); table('скрипты с мышью и клавишами', listeners);
table('щит пропустил', missed); table('щит придумал', extra); table('все факты', facts); table('шрифты', fonts);
const broke = bag();
for (const r of live) {
  // Случайные имена в тексте ошибки не делают её новой.
  const plain = (e) => e.split('\n')[0].replace(/\b(?=\w*\d)\w{10,}\b/g, '…');
  const old = new Set([...r.plain.errors, ...r.watch.errors].map(plain));
  for (const e of r.max.errors) if (!old.has(plain(e))) broke.put(e.split('\n').slice(0, 2).join(' ').slice(0, 220), r.site);
  if (r.max.text < r.plain.text * 0.4 && r.watch.text > r.plain.text * 0.6) broke.put('мало текста с «Максимумом»', `${r.site} ${r.plain.text}/${r.watch.text}/${r.max.text}`);
  if (r.watch.text < r.plain.text * 0.4 && r.max.text > r.plain.text * 0.6) broke.put('мало текста с «только замечать»', `${r.site} ${r.plain.text}/${r.watch.text}/${r.max.text}`);
}
table('ошибки, которых нет без подмены', broke);
