// How far along each mark is at playback time T. T = Infinity gives the finished print,
// so the live, replayed, still and miniature versions all come from the same function.
import { lastsFor } from './schedule.js';
import { clamp, span, outCubic, outBack, inOut } from './ease.js';

const CARRY_BACK = 0.34, HIT = 0.72; // a stolen key goes back to the package, then out to the wall

export function progressOf(mark, events, starts, T) {
  let best = { p: 0, strength: 0, since: -1, hits: 0 };
  let hits = 0;
  for (const i of mark.at) {
    const s = starts[i];
    if (s === undefined || T < s) continue;
    hits++;
    if (T === Infinity) { best = mark.taken?.length ? { p: 1, strength: 1, carry: 2, since: Infinity } : { p: 1, strength: 1, since: Infinity }; continue; }
    const x = clamp((T - s) / lastsFor(events[i]));
    let now;
    if (mark.taken?.length) {
      const carry = x < CARRY_BACK ? inOut(x / CARRY_BACK) : 1 + inOut(span(x, CARRY_BACK, HIT));
      now = { p: Math.max(0, carry - 1), strength: Math.max(0, carry - 1), carry, since: x >= HIT ? T - s - HIT * lastsFor(events[i]) : -1 };
    } else if (mark.type === 'host') {
      now = { p: outCubic(span(x, 0, HIT)), strength: outCubic(span(x, 0, HIT)), since: x >= HIT ? T - s - HIT * lastsFor(events[i]) : -1 };
    } else {
      now = { p: outCubic(span(x, 0, 0.7)), strength: outBack(span(x, 0.05, 1)), since: x >= 0.6 ? T - s - 0.6 * lastsFor(events[i]) : -1 };
    }
    if (now.p > best.p || best.since < now.since || (now.carry ?? 0) > (best.carry ?? 0)) {
      // A repeat visit never undoes the first one, it only flares again.
      best = { ...now, p: Math.max(best.p, now.p), strength: Math.max(best.strength, now.strength), since: now.since >= 0 ? now.since : best.since };
    }
  }
  best.hits = hits;
  return best;
}
/** 1 at the moment of contact, gone a second later. */
export const flare = (since) => (since < 0 || since === Infinity ? 0 : Math.max(0, 1 - since / 1000) ** 2);
