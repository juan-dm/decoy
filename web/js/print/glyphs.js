// The few shapes a print is made of. Every shape says what was touched, so colour is never the only clue.
import { rgba, mix, toneOf, HOT, INK, MID } from './colours.js';

export const RAD = Math.PI / 180;
export const at = (angle, r) => [Math.sin(angle * RAD) * r, -Math.cos(angle * RAD) * r];

export function key(ctx, x, y, turn, s, { fill, line, width = 1.3 }) {
  ctx.save();
  ctx.translate(x, y); ctx.rotate(turn * RAD); ctx.scale(s, s);
  ctx.beginPath();
  ctx.arc(0, -0.46, 0.42, 0.62 + Math.PI / 2 - 0.35, Math.PI * 2.5 - 0.27);
  ctx.lineTo(0.12, 0.98); ctx.lineTo(-0.12, 0.98); ctx.lineTo(-0.12, 0.8); ctx.lineTo(-0.36, 0.8); ctx.lineTo(-0.36, 0.56); ctx.lineTo(-0.12, 0.56);
  ctx.closePath();
  ctx.moveTo(0.14, -0.52); ctx.arc(0, -0.52, 0.14, 0, Math.PI * 2, true);
  if (fill) { ctx.fillStyle = fill; ctx.fill('evenodd'); }
  ctx.lineWidth = width / s; ctx.strokeStyle = line; ctx.lineJoin = 'round'; ctx.stroke();
  ctx.restore();
}

export function parcel(ctx, s, colour) {
  ctx.beginPath(); ctx.roundRect(-s, -s, s * 2, s * 2, s * 0.42); ctx.fillStyle = colour; ctx.fill();
  ctx.beginPath(); ctx.moveTo(-s, -s * 0.22); ctx.lineTo(s, -s * 0.22); ctx.moveTo(-s * 0.26, -s); ctx.lineTo(-s * 0.26, -s * 0.22); ctx.moveTo(s * 0.26, -s); ctx.lineTo(s * 0.26, -s * 0.22);
  ctx.lineWidth = Math.max(0.8, s * 0.13); ctx.strokeStyle = 'rgba(255,255,255,.85)'; ctx.stroke();
}

export function spot(ctx, mark, x, y, s, size) {
  const { line, deep } = toneOf(mark);
  ctx.fillStyle = rgba(line, size); ctx.strokeStyle = rgba(deep, size); ctx.lineWidth = Math.max(1, s * 0.3);
  ctx.beginPath();
  if (mark.type === 'program') ctx.arc(x, y, s * 0.62, 0, Math.PI * 2);
  else if (mark.type === 'files') for (const [dx, dy] of [[0, -0.9], [0.8, 0.5], [-0.8, 0.5]]) { ctx.moveTo(x + dx * s + s * 0.38, y + dy * s); ctx.arc(x + dx * s, y + dy * s, s * 0.38, 0, Math.PI * 2); }
  else if (mark.type === 'look') { ctx.arc(x, y, s, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill(); ctx.stroke(); return; }
  else if (mark.type === 'file') ctx.roundRect(x - s * 0.9, y - s * 1.1, s * 1.8, s * 2.2, s * 0.3);
  else return;
  ctx.fill();
}

export function glow(ctx, x, y, r, strength, colour = HOT) {
  if (strength <= 0.01) return;
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(colour, 0.42 * strength)); g.addColorStop(0.35, rgba(mix(colour, [255, 255, 255], 0.25), 0.18 * strength)); g.addColorStop(1, rgba(mix(colour, [255, 255, 255], 0.5), 0));
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
}
export { INK, MID };
