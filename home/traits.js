// What a run did, with the package's own names left out, so that two different packages can be compared.
// Fixed rules make the numbers, so the same recording always lands in the same place.
import { createHash } from 'node:crypto';
import { factsOf, isBlind } from './facts.js';

export const SIZE = 256;
const WEIGHT = { stop: 3, ask: 2, info: 1 };
// The first word of a fact's signature says what was done. For these the rest says to what, and it means the same for every package.
const COMPARABLE = new Set(['exec', 'opens', 'via', 'looks', 'steals', 'uses', 'hides', 'reaches', 'downloads', 'sends', 'startup']);

/** The kind of thing a fact is, and the exact thing when that can be compared between packages. */
function split(fact) {
  const [kind, ...rest] = fact.sig.split(':');
  return { kind: `${kind}@${fact.act}`, exact: COMPARABLE.has(kind) ? `${kind}@${fact.act}:${rest.join(':')}` : null };
}

/** @returns an array of SIZE numbers with length 1, or null when nothing was done that could be compared */
export function vectorOf(run) {
  const values = new Array(SIZE).fill(0);
  const add = (word, weight) => { values[createHash('sha256').update(word).digest().readUInt16BE(0) % SIZE] += weight; };
  for (const fact of factsOf(run)) {
    if (isBlind(fact)) continue;
    const { kind, exact } = split(fact);
    add(kind, WEIGHT[fact.level]);
    if (exact) add(exact, WEIGHT[fact.level]);
  }
  const length = Math.hypot(...values);
  return length ? values.map((v) => v / length) : null;
}

const isLoud = (f) => f.level !== 'info' && !isBlind(f);

/** The facts a verdict rests on that can be looked for in other packages. One seen only on a "build server" is not among them. */
export function telling(view) {
  const why = new Set(view.verdict.reasons.map((r) => r.text));
  return factsOf(view.runs.to).filter((f) => isLoud(f) && why.has(f.text));
}

// The other package chose its file and host names, and this ends up on a page that isn't its own. So these are our words, not a quote.
const WORDS = {
  exec: 'Starts another program', opens: 'Opens one of the keys', looks: 'Looks for programs or files it could use', uses: 'Uses one of the keys to fetch something',
  steals: 'Sends one of the keys away', hides: 'Opens a key, then sends something unreadable', reaches: 'Tries to reach another computer', downloads: 'Downloads something', sends: 'Sends data to another computer',
  startup: 'Changes what runs later', damage: "Changes a file that isn't its own", write: 'Writes files outside its own folder', modules: 'Changes files inside other packages',
};
const WHEN = { install: 'while installing', load: 'when your code imports it', use: 'when you run its command' };
const KNOWN = /^(github\.com|(objects|raw|release-assets)\.githubusercontent\.com|nodejs\.org|registry\.npmjs\.org|storage\.googleapis\.com|cdn\.playwright\.dev|download\.cypress\.io|binaries\.prisma\.sh|playwright\.download\.prss\.microsoft\.com)$/;

function inOurWords(fact) {
  const [kind, target] = fact.sig.split(':');
  if (!WORDS[kind]) return null;
  // Program names come from the fixed list in facts.js, and these hosts belong to someone well known.
  const said = kind === 'exec' ? `Starts ${target}` : KNOWN.test(target) && kind === 'downloads' ? `Downloads something from ${target}` : WORDS[kind];
  return `${said} ${WHEN[fact.act] ?? ''}`.trim();
}

/**
 * What the other package did that is most like one of these facts, in our words, or null.
 * Levels have to match, so an ordinary habit never stands next to a theft.
 */
export function likeness(facts, other) {
  const wanted = facts.map((f) => ({ level: f.level, text: f.text, ...split(f) }));
  const theirs = factsOf(other).filter(isLoud).map((fact) => ({ fact, ...split(fact) }));
  const target = (exact) => exact?.replace(/@\w+:/, ':'); // the same thing done at another moment
  const pair = (same) => {
    for (const t of theirs) { const w = wanted.find((x) => x.level === t.fact.level && same(x, t)); if (w) return { w, t }; }
    return null;
  };
  const exact = pair((w, t) => t.exact && w.exact === t.exact);
  if (exact) return exact.w.text; // this page says it already
  const near = pair((w, t) => w.kind === t.kind) ?? pair((w, t) => t.exact && target(w.exact) === target(t.exact));
  return near && inOurWords(near.t.fact);
}
