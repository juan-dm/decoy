// A package's print as an icon. Finished from the start, unless it is asked to wait and be played.
import { marksOf } from './layout.js';
import { drawMini } from './draw.js';
import { scheduleOf } from './schedule.js';
import { clamp, inOut } from './ease.js';
import { isStill } from './view.js';
import { el } from '../dom.js';

const OPENING = 420; // the wall closes and the rings come out
const LONGEST = 1900, SHORTEST = 700;

/**
 * @param rim  a pale edge, for a dark ground
 * @param wait starts empty; `canvas.play()` draws the run, and can be called again
 */
export function mini(events, size = 52, { rim = false, wait = false } = {}) {
  const d = Math.min(3, Math.max(2, devicePixelRatio || 1));
  const canvas = el('canvas', { class: 'mini', width: size * d, height: size * d, 'aria-hidden': 'true' });
  canvas.style.width = canvas.style.height = `${size}px`;
  const ctx = canvas.getContext('2d'), marks = marksOf(events);
  ctx.scale(d, d); ctx.translate(size / 2, size / 2);
  const draw = (now = {}) => { ctx.clearRect(-size / 2, -size / 2, size, size); drawMini(ctx, size / 2 / 1.14, { marks, events, rim, ...now }); };

  const { starts, end } = scheduleOf(events);
  const lasts = Math.min(LONGEST, Math.max(SHORTEST, end / 2.6));
  let frame = 0;
  canvas.stop = () => { cancelAnimationFrame(frame); frame = 0; };
  canvas.play = () => {
    canvas.stop();
    if (isStill()) { draw(); return; }
    let began;
    const step = (now) => {
      began ??= now;
      const t = now - began;
      if (t >= OPENING + lasts || !canvas.isConnected) { frame = 0; draw(); return; }
      draw({ starts, T: t < OPENING ? -1 : (t - OPENING) / lasts * end, grow: inOut(clamp(t / OPENING)) });
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };
  if (wait && !isStill()) draw({ starts, T: -1, grow: 0 }); else draw();
  return canvas;
}
