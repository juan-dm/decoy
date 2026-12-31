// Picks the stolen keys out of what was sent. The shapes match bench/bait.js, and only keys the
// recording says were in there are looked for. The text stays text: this builds nodes, never markup.
import { el, plain } from '../dom.js';

const SHAPES = {
  npm: [/npm_\w{30,}/g], github: [/gho_\w{30,}/g], aws: [/AKIA\w{12,}/g, /(?<=aws_secret_access_key\s*=\s*)[\w+/]{30,}/g],
  ssh: [/(?<=PRIVATE KEY-----(?:\\n|\s)+)\w{40,}/g], env: [/sk_live_\w{20,}/g], git: [/(?<=casey-dev:)\w{20,}/g], browser: [/(?<=casey )\w{20,}/g],
  wallet: [/(?<=secretKey\W{1,8})\w{40,}/g], history: [/(?<=API_KEY=)\w{16,}/g], notes: [/(?<=wifi: )\w{16,}/g],
};

export function marked(text, baits = []) {
  const hits = baits.flatMap((id) => (SHAPES[id] ?? []).flatMap((shape) => [...text.matchAll(shape)].map((m) => [m.index, m.index + m[0].length]))).sort((a, b) => a[0] - b[0]);
  const out = []; let at = 0;
  for (const [from, to] of hits) { if (from < at) continue; out.push(plain(text.slice(at, from)), el('mark', {}, text.slice(from, to))); at = to; }
  out.push(plain(text.slice(at)));
  return { nodes: out, found: hits.length > 0 };
}

/** JSON is easier to read on several lines. Anything else is left as it was sent. */
export function tidy(text) {
  let data;
  try { data = JSON.parse(text); } catch { return text; }
  const pairs = data && typeof data === 'object' && !Array.isArray(data) ? Object.entries(data) : [];
  if (pairs.length && pairs.every(([, v]) => typeof v === 'string')) return pairs.map(([k, v]) => `${k}:\n${v.trimEnd().replace(/^/gm, '  ')}`).join('\n\n');
  return JSON.stringify(data, null, 2);
}
export const sentBox = (e) => { const { nodes, found } = marked(tidy(e.preview ?? ''), e.baits); return { node: el('pre', { class: 'sent', dir: 'ltr', tabindex: '0', 'aria-label': 'What it tried to send, decoded' }, nodes), found }; };
