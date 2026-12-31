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

/**
 * The other package's own fact that is most like one of these, or null.
 * Levels have to match, so an ordinary habit never stands next to a theft.
 */
export function likeness(facts, other) {
  const wanted = facts.map((f) => ({ level: f.level, ...split(f) }));
  const theirs = factsOf(other).filter(isLoud).map((fact) => ({ fact, ...split(fact) }));
  const target = (exact) => exact?.replace(/@\w+:/, ':'); // the same thing done at another moment
  const by = (same) => theirs.find((t) => wanted.some((w) => w.level === t.fact.level && same(w, t)))?.fact;
  return by((w, t) => t.exact && w.exact === t.exact) ?? by((w, t) => w.kind === t.kind)
    ?? by((w, t) => t.exact && target(w.exact) === target(t.exact)) ?? null;
}
