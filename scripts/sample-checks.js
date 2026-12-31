// Builds docs-and-design samples from recorded bench runs: node scripts/sample-checks.js
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { judge } from '../home/rules.js';

export function runFrom(text, as) {
  const lines = text.split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const fetched = lines.find((l) => l.type === 'fetched');
  if (!fetched || !lines.some((l) => l.type === 'done')) return null;
  return { name: fetched.name, version: fetched.version, description: fetched.description, packages: fetched.packages, as, state: 'done', ms: lines.at(-1).ms,
    baits: lines.find((l) => l.type === 'planted').baits, events: lines.filter((l) => l.type === 'event').map(({ type, ...e }) => e) };
}
const read = (file) => runFrom(readFileSync(new URL(`../samples/${file}`, import.meta.url), 'utf8'));
if (import.meta.main) {
  const out = {};
  out.update = { from: read('tiny-invoice_1.4.2.ndjson'), to: read('tiny-invoice_1.4.3.ndjson') };
  for (const f of readdirSync(new URL('../samples/', import.meta.url))) if (f.endsWith('.ndjson') && !f.startsWith('tiny')) { const to = read(f); if (to) out[f.replace('.ndjson', '')] = { to }; }
  for (const [id, runs] of Object.entries(out)) {
    const verdict = judge(runs);
    if (id === 'update') verdict.commands = []; // staged: not on npm, so never a line to paste
    console.log(id.padEnd(26), verdict.level.padEnd(6), verdict.headline, '|', verdict.reasons.map((r) => r.text).join(' ; ').slice(0, 260));
    out[id] = { id, name: runs.to.name, state: 'done', ahead: 0, runs, verdict: { ...verdict, said: null, saidBy: 'rules' } };
  }
  writeFileSync(new URL('../samples/checks.json', import.meta.url), JSON.stringify(out, null, 1));
}
