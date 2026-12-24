// يلخص سجل wrangler tail (كائنات JSON ورا بعض): طلبات الصوت الناجحة والفاشلة ومددها، بلا بيانات لاعبين
import { readFileSync } from 'node:fs';
const s = readFileSync(process.argv[2], 'utf8');
const evs = [];
let depth = 0, start = 0, str = false, esc = false;
for (let i = 0; i < s.length; i++) {
  const c = s[i];
  if (str) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') str = false; continue; }
  if (c === '"' && depth) str = true;
  else if (c === '{') { if (!depth++) start = i; }
  else if (c === '}' && depth && !--depth) { try { evs.push(JSON.parse(s.slice(start, i + 1))); } catch { /* ناقص */ } }
}
const n = {}, ms = {};
const add = (k) => { n[k] = (n[k] ?? 0) + 1; };
for (const e of evs) {
  add(`outcome ${e.outcome}`);
  for (const l of e.logs ?? []) {
    const m = (l.message ?? []).map(String);
    const t = m.join(' ');
    if (!t.startsWith('voice')) continue;
    if (t.startsWith('voice ok')) {
      const op = `ok ${m[1]}`;
      add(op); (ms[op] ??= []).push(parseInt(m.at(-1)));
    } else add(`ERR ${t.replace(/[0-9a-f]{16,}|[A-Za-z0-9]{24,}/g, '#').slice(0, 170)}`);
  }
}
console.log(`### events ${evs.length}`);
for (const [k, v] of Object.entries(n).sort()) {
  const a = (ms[k] ?? []).sort((x, y) => x - y);
  console.log(`### ${v} × ${k}${a.length ? ` (median ${a[a.length >> 1]}ms, max ${a.at(-1)}ms${a.at(-1) > 2000 ? `, slow: ${a.filter((x) => x > 2000).join(' ')}` : ''})` : ''}`);
}
