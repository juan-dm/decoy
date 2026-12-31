// When each recorded event plays. Order and spacing come from the recording. Long waits are shortened
// and short ones stretched, because a real theft takes 60 milliseconds and nobody could follow it.
import { takenIn } from './layout.js';

export const LASTS = { script: 350, exec: 420, files: 480, write: 560, startup: 700, damage: 700, look: 600, bait: 650, send: 1350, lookup: 900, connect: 900, refused: 900, end: 300, cut: 100 };
const PLAIN_SEND = 850;

export const lastsFor = (e) => (e.kind === 'send' && !takenIn(e).length ? PLAIN_SEND : LASTS[e.kind] ?? 400);

export function gapBefore(e, previous) {
  if (!previous) return 0;
  if (takenIn(previous).length) return LASTS.send; // nothing else happens while a stolen key is on its way
  const gap = Math.max(0, e.t - previous.t);
  const pause = previous.kind === 'bait' && e.kind === 'send' ? 500 : 0; // let the opened key be seen before it leaves
  if (e.kind === 'script') return 520; // each script starts its own clock
  return Math.min(780, 150 + 70 * Math.log2(1 + gap / 4)) + pause;
}

/** Start times in playback milliseconds, plus the moment everything has settled. */
export function scheduleOf(events, { begin = 0, budget = 6500 } = {}) {
  const starts = [];
  let at = begin;
  events.forEach((e, i) => { at += gapBefore(e, events[i - 1]); starts.push(at); });
  const span = at - begin;
  const pace = span > budget ? budget / span : 1;
  const paced = starts.map((s) => begin + (s - begin) * pace);
  return { starts: paced, end: events.reduce((end, e, i) => Math.max(end, paced[i] + lastsFor(e)), begin) + 700 };
}
