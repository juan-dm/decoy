// The social preview, drawn with the page's own code. Screenshot at 1200 by 630 to make og.png.
import { marksOf } from '../js/print/layout.js';
import { drawPrint } from '../js/print/draw.js';
const runs = await (await fetch('/data/recordings.json')).json();
await Promise.all(['550', '600', '700'].map((w) => document.fonts.load(`${w} 12px "Mona Sans"`)));
for (const [run, size, x, y] of [[runs.have, 500, 40, 290], [runs.update, 800, 500, 120]]) {
  const c = document.createElement('canvas'); c.width = c.height = size * 2; c.style.width = c.style.height = `${size}px`; c.style.left = `${x}px`; c.style.top = `${y}px`;
  const ctx = c.getContext('2d'); ctx.scale(2, 2); ctx.translate(size / 2, size / 2);
  drawPrint(ctx, size / 2 / 1.28, { marks: marksOf(run.events), events: run.events, starts: run.events.map(() => 0) });
  document.querySelector('#pair').append(c);
}
