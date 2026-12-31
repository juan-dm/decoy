// Every sample at full and miniature size, to judge the drawing on real data.
import { marksOf } from '../js/print/layout.js';
import { drawPrint, drawMini, REACH } from '../js/print/draw.js';
const checks = await (await fetch('/dev/checks.json')).json();
await document.fonts.load('600 12px "Mona Sans"'); await document.fonts.load('700 12px "Mona Sans"');
const canvas = (px) => { const c = document.createElement('canvas'), d = 2; c.width = c.height = px * d; c.style.width = c.style.height = `${px}px`; const x = c.getContext('2d'); x.scale(d, d); x.translate(px / 2, px / 2); return [c, x]; };
const only = new URLSearchParams(location.search).get('only')?.split(',');
for (const [id, check] of Object.entries(checks)) for (const [which, run] of Object.entries(check.runs)) {
  if (only && !only.includes(`${id}.${which}`)) continue;
  const marks = marksOf(run.events), f = document.createElement('figure');
  const [big, b] = canvas(400), [m1, a1] = canvas(56), [m2, a2] = canvas(36);
  const T = Number(new URLSearchParams(location.search).get('t') ?? Infinity);
  drawPrint(b, 200 / REACH, { marks, events: run.events, starts: run.events.map(() => 0), T });
  drawMini(a1, 25, { marks, events: run.events }); drawMini(a2, 16, { marks, events: run.events });
  const cap = document.createElement('figcaption'); cap.textContent = `${id} ${which} ${check.verdict.level}`; cap.append(m1, m2);
  f.append(big, cap); document.querySelector('#sheet').append(f);
}
document.title = 'ready';
