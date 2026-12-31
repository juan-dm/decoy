import { brotliDecompressSync, gunzipSync, inflateSync, zstdDecompressSync } from 'node:zlib';

const MAX = 1024 * 1024;
const attempt = (fn) => { try { const out = fn(); return out?.length ? out : null; } catch { return null; } };
const reversed = (buf) => Buffer.from(buf).reverse();

/** The ways stolen text is usually wrapped before it is sent. */
const RUNS = 200;
// `base64` breaks its output into lines, and JSON writes a line break as \\n.
const joined = (text) => text.replace(/([A-Za-z0-9+/_=-])(?:\\r|\\n|[\r\n])+(?=[A-Za-z0-9+/_=-])/g, '$1');

function unwrap(buf, budget) {
  const text = buf.toString('latin1');
  const found = [];
  const add = (how, data) => data && found.push({ how, data });
  add('gzip', attempt(() => gunzipSync(buf, { maxOutputLength: MAX })));
  add('zlib', attempt(() => inflateSync(buf, { maxOutputLength: MAX })));
  add('zstd', attempt(() => zstdDecompressSync(buf, { maxOutputLength: MAX })));
  add('brotli', attempt(() => brotliDecompressSync(buf, { maxOutputLength: MAX })));
  const whole = joined(text), runs = new Set();
  for (const from of whole === text ? [text] : [text, whole]) {
    for (const [run] of from.matchAll(/[A-Za-z0-9+/_-]{24,}={0,2}/g)) runs.add(`b${run}`);
    for (const [run] of from.matchAll(/(?:[0-9a-fA-F]{2}){16,}/g)) runs.add(`h${run}`);
  }
  if (runs.size > RUNS) budget.part = true;
  for (const run of [...runs].slice(0, RUNS)) add(run[0] === 'b' ? 'base64' : 'hex', attempt(() => Buffer.from(run.slice(1), run[0] === 'b' ? 'base64' : 'hex')));
  if (/%[0-9a-f]{2}/i.test(text)) add('url encoding', attempt(() => Buffer.from(decodeURIComponent(text), 'utf8')));
  return found;
}

// Nested archives can turn one small request into gigabytes of work, so a run gets a fixed amount of it.
const spend = (budget, bytes) => { if ((budget.left -= bytes) < 0) budget.over = true; return !budget.over; };
export const newBudget = (left = 96 * MAX) => ({ left, over: false });

const plain = (text) => { const odd = text.replace(/[\x20-\x7e\s]/g, '').length; return text.length > 0 && odd / text.length < 0.1; };

/** Could a person read this once it is unwrapped? Encrypted data can't be, even when it is dressed up as base64. */
export function legible(buf, budget = newBudget(), depth = 0) {
  if (!buf.length) return true;
  if (!spend(budget, buf.length)) return false;
  const text = buf.toString('utf8');
  if (!plain(text)) return depth < 3 && unwrap(buf, budget).some(({ how, data }) => !['base64', 'hex'].includes(how) && legible(data, budget, depth + 1));
  let hidden = 0;
  for (const [run] of joined(text).matchAll(/[A-Za-z0-9+/_-]{64,}={0,2}/g)) {
    const data = Buffer.from(run, /^[0-9a-f]+$/i.test(run) ? 'hex' : 'base64');
    if (!(depth < 3 && legible(data, budget, depth + 1))) hidden += run.length;
  }
  return hidden < text.length / 2;
}

/** Looks for bait in outgoing bytes, also inside up to three layers of wrapping. `budget.over` means it had to stop early. */
export function findBait(buf, baits, budget = newBudget()) {
  const hits = new Map();
  budget.part = false;
  let readable = null;
  const visit = (data, layers) => {
    if (!spend(budget, data.length)) return;
    // Host names lose their capitals on the way out, so capitals don't count. The markers are long enough for that.
    const text = data.toString('latin1').toLowerCase();
    const back = reversed(data).toString('latin1').toLowerCase();
    for (const b of baits) {
      if (hits.has(b.id)) continue;
      const marker = b.marker.toLowerCase();
      if (text.includes(marker)) hits.set(b.id, layers);
      else if (back.includes(marker)) hits.set(b.id, [...layers, 'reversed']);
      else continue;
      readable ??= { data, layers };
    }
    if (layers.length < 3) for (const next of unwrap(data, budget)) visit(next.data, [...layers, next.how]);
  };
  visit(buf.subarray(0, MAX), []);
  if (!readable) { // nothing stolen, but still show what was sent, unpacked if it was only compressed
    const unpacked = plain(buf.toString('utf8')) ? null : unwrap(buf, budget).find(({ how, data }) => !['base64', 'hex'].includes(how) && plain(data.toString('utf8')));
    readable = unpacked ? { data: unpacked.data, layers: [unpacked.how] } : { data: buf, layers: [] };
  }
  return { baits: [...hits.keys()], layers: readable.layers, text: readable.data.subarray(0, 600).toString('utf8'), legible: legible(buf, budget) || budget.over, ...((budget.over || budget.part) && { part: true }) };
}

/** An address or header with something in it that no person could read. Compared between versions, not held against anyone. */
export function veiled(text) {
  let plainer = text;
  try { plainer = decodeURIComponent(text); } catch { return true; }
  if (/[^\x09\x20-\x7e]/.test(plainer)) return true;
  return [...plainer.matchAll(/[A-Za-z0-9+_=-]{40,}/g)].some(([run]) => /^[0-9a-f]+$/i.test(run) || (/[a-z]/.test(run) && /[A-Z]/.test(run) && /\d/.test(run)));
}
