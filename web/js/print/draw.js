// Draws one print at one moment. The canvas origin is the centre and R is the inner wall, in CSS pixels.
import { KEYS, KEY_RADIUS, angleOfKey } from './layout.js';
import { bell, ringRadius, shapeRing, newRing, traceRing, sampleAt, perDegree } from './ridges.js';
import { progressOf, flare } from './progress.js';
import { rgba, mix, toneOf, INK, DEEP, MID, PALE, HOT, HOT_DEEP } from './colours.js';
import { arcText, arcWidth, fitText } from './arctext.js';
import { key as keyShape, parcel, spot, glow, at, RAD } from './glyphs.js';

export const REACH = 1.28; // half the canvas, measured in wall radii
export const GATE = 270;
const FONT = '"Mona Sans", system-ui, sans-serif';
const SOFT = [0.5, 0.9, 1.3, 1.75, 2.25]; // nested strokes, so colour fades out along each ridge
const ring = newRing();
const arc = (ctx, r, from, to) => ctx.arc(0, 0, r, (from - 90) * RAD, (to - 90) * RAD);

/** Every mark that has happened by `T`. A stolen key stays amber until it starts to move. */
function litBy(marks, events, starts, T) {
  const live = marks.map((m) => ({ m, ...progressOf(m, events, starts, T) }));
  const moving = new Set(live.filter((s) => s.carry > 0).flatMap((s) => s.m.taken ?? []));
  return live.map((s) => (s.m.type === 'key' && s.m.hot && !moving.has(s.m.key) ? { ...s, m: { ...s.m, hot: false, warm: true } } : s));
}

export function drawPrint(ctx, R, { marks, events, starts, T = Infinity, keys = 1, wall = 1, flow = null, queue = 0, focus = null, arrived = false, labels = R > 150 }) {
  const live = litBy(marks, events, starts, T).filter((s) => s.hits);
  const weight = (m) => (!focus || focus.has(m.id) ? 1 : 0.22);
  const count = R > 260 ? 40 : R > 150 ? 32 : R > 90 ? 22 : 15;
  const thin = Math.max(0.75, Math.min(1.25, R * 0.0036));

  chamber(ctx, R);
  ridges(ctx, R, live, count, thin, weight);
  bezel(ctx, R, live, { wall, labels, keys, weight });
  for (const s of live) if (toneOf(s.m).loud) heat(ctx, R, s, weight(s.m));
  for (const s of live) path(ctx, R, s, thin, weight(s.m));
  seats(ctx, R, live, keys, weight);
  for (const s of live) contact(ctx, R, s, weight(s.m));
  if (flow !== null) incoming(ctx, R, flow);
  if (queue) waitingLine(ctx, R, queue);
  if (arrived || keys > 0 || events.length) parcel(ctx, R * 0.05, rgba(INK)); else seat(ctx, R * 0.05);
  if (labels) names(ctx, R, live, weight);
}

function chamber(ctx, R) {
  const g = ctx.createRadialGradient(0, -R * 0.12, 0, 0, 0, R * 1.02);
  g.addColorStop(0, '#ffffff'); g.addColorStop(0.62, '#fbfdfe'); g.addColorStop(1, '#e6eff6');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
}

function ridges(ctx, R, live, count, thin, weight, shown = count) {
  const pulls = live.map((s) => ({ s, weights: bell(s.m.angle, s.m.spread), reach: s.m.type === 'host' ? 0.14 + (s.m.reach - 0.14) * s.p : s.m.reach, strength: Math.min(0.96, s.strength * 0.86) }));
  const tinted = new Map(live.map((s) => [s, SOFT.map(() => new Path2D())]));
  ctx.lineWidth = thin; ctx.lineJoin = 'round';
  for (let i = 0; i < shown; i++) {
    const base = ringRadius(i, count);
    shapeRing(base, pulls, ring);
    ctx.beginPath(); traceRing(ctx, ring, R);
    ctx.strokeStyle = rgba(mix(MID, PALE, Math.min(1, 0.15 + i / count)), 0.95); ctx.stroke();
    for (const { s, reach } of pulls) {
      if (base >= reach) continue;
      const middle = sampleAt(s.m.angle);
      SOFT.forEach((n, level) => { const w = Math.max(1, Math.round(n * s.m.spread * perDegree)); traceRing(tinted.get(s)[level], ring, R, middle - w, middle + w); });
    }
  }
  for (const s of live) {
    const { line, loud } = toneOf(s.m);
    ctx.strokeStyle = rgba(line, (loud ? 0.3 : 0.2) * Math.min(1, s.strength) * weight(s.m));
    ctx.lineWidth = thin * (loud ? 1.15 : 1);
    for (const p of tinted.get(s)) ctx.stroke(p);
  }
}

function bezel(ctx, R, live, { wall, labels, keys, weight }) {
  const gap = 10 * (1 - wall), middle = R * 1.052;
  ctx.lineCap = 'butt';
  ctx.beginPath(); arc(ctx, middle, GATE + gap, GATE + 360 - gap); ctx.lineWidth = R * 0.104; ctx.strokeStyle = '#cddeea'; ctx.stroke();
  ctx.beginPath(); arc(ctx, R * 1.098, GATE + gap, GATE + 360 - gap); ctx.lineWidth = R * 0.012; ctx.strokeStyle = '#ffffff'; ctx.stroke();
  ctx.beginPath(); arc(ctx, R, GATE + gap, GATE + 360 - gap); ctx.lineWidth = Math.max(1.2, R * 0.009); ctx.strokeStyle = rgba(mix(MID, INK, 0.35)); ctx.stroke();
  if (!labels || keys <= 0) return;
  const size = Math.max(9.5, R * 0.052);
  for (const id of KEYS) {
    const s = live.find((l) => l.m.key === id && l.p > 0.5);
    const tone = s && toneOf(s.m);
    ctx.font = `${tone?.loud ? 700 : 550} ${size}px ${FONT}`;
    ctx.fillStyle = tone ? rgba(tone.text, tone.loud ? weight(s.m) : 1) : rgba([73, 98, 122], keys);
    arcText(ctx, NAMES[id], angleOfKey(id), middle);
  }
}
const NAMES = { npm: 'npm token', github: 'GitHub login', aws: 'AWS keys', ssh: 'SSH key', env: 'Project secrets', git: 'Git password', browser: 'Browser logins', wallet: 'Crypto wallet', history: 'Terminal history', notes: 'Private notes' };

function heat(ctx, R, s, w) {
  const [x, y] = at(s.m.angle, R * (s.m.type === 'host' ? 0.97 : s.m.reach + 0.02));
  const landed = s.since >= 0 ? 1 : 0;
  glow(ctx, x, y, R * (0.2 + 0.16 * flare(s.since) + (s.m.taken?.length ? 0.08 : 0)), w * landed * (0.75 + 0.6 * flare(s.since)), toneOf(s.m).line);
}

function path(ctx, R, s, thin, w) {
  if (s.m.taken?.length && s.p <= 0) return;
  const { deep: colour, loud } = toneOf(s.m), from = 0.075, to = from + (s.m.reach - from) * s.p;
  const [x1, y1] = at(s.m.angle, R * from), [x2, y2] = at(s.m.angle, R * to);
  ctx.lineCap = 'round'; ctx.lineWidth = thin * (loud ? 1.9 : 1.35); ctx.strokeStyle = rgba(colour, (loud ? 1 : 0.8) * w);
  ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
  if (s.p < 1) { ctx.fillStyle = rgba(colour); ctx.beginPath(); ctx.arc(x2, y2, thin * 2.6, 0, Math.PI * 2); ctx.fill(); }
}

function seats(ctx, R, live, keys, weight) {
  const s = R * 0.058, line = Math.max(0.9, R * 0.0052);
  const leaks = live.filter((l) => l.m.taken?.length && l.carry > 0);
  KEYS.forEach((id, i) => {
    const shown = Math.min(1, Math.max(0, keys * KEYS.length - i));
    if (shown <= 0) return;
    const angle = angleOfKey(id), [x, y] = at(angle, R * KEY_RADIUS);
    const touched = live.find((l) => l.m.key === id && l.p > 0.75);
    const gone = leaks.find((l) => l.m.taken.includes(id));
    const w = touched ? weight(touched.m) : 1;
    ctx.globalAlpha = shown;
    if (gone) keyShape(ctx, x, y, angle, s, { fill: '#fff', line: rgba(HOT_DEEP, 0.55 * weight(gone.m)), width: line });
    else if (touched && toneOf(touched.m).loud) keyShape(ctx, x, y, angle, s * (1.12 + 0.35 * flare(touched.since)), { fill: rgba(toneOf(touched.m).line, w), line: rgba(toneOf(touched.m).deep, w), width: line });
    else if (touched) keyShape(ctx, x, y, angle, s * 1.05, { fill: rgba(DEEP, w), line: rgba(DEEP, w), width: line });
    else keyShape(ctx, x, y, angle, s, { fill: '#fff', line: rgba(mix(MID, INK, 0.25), 0.85), width: line });
    ctx.globalAlpha = 1;
  });
  for (const l of leaks) l.m.taken.forEach((id, n) => {
    const side = (n - (l.m.taken.length - 1) / 2), home = angleOfKey(id);
    const [x, y] = l.carry < 1 ? at(home, R * (KEY_RADIUS + (0.1 - KEY_RADIUS) * l.carry)) : abreast(l.m.angle, R * (0.1 + 0.8 * (l.carry - 1)), side * R * 0.105 * Math.min(1, (l.carry - 1) * 4));
    keyShape(ctx, x, y, l.carry < 1 ? home : l.m.angle, s * (1.15 + 0.3 * flare(l.since)), { fill: rgba(HOT, weight(l.m)), line: rgba(HOT_DEEP, weight(l.m)), width: line });
  });
}

/** A point on the way out, moved sideways so keys travel next to each other. */
function abreast(angle, r, aside) { const [x, y] = at(angle, r), [dx, dy] = at(angle + 90, aside); return [x + dx, y + dy]; }

function contact(ctx, R, s, w) {
  if (s.m.type === 'key') return;
  if (s.m.type !== 'host') { if (s.p > 0.8) spot(ctx, s.m, ...at(s.m.angle, R * s.m.reach), Math.max(1.8, R * 0.017), w); return; }
  if (s.since < 0) return;
  const f = flare(s.since), half = s.m.taken?.length ? 9 : 5;
  ctx.lineCap = 'round';
  ctx.beginPath(); arc(ctx, R, s.m.angle - half, s.m.angle + half); ctx.lineWidth = Math.max(2.4, R * 0.022); ctx.strokeStyle = rgba(toneOf(s.m).line, w); ctx.stroke();
  if (f > 0.02) { ctx.beginPath(); arc(ctx, R * (1 - 0.1 * (1 - f)), s.m.angle - half - 16 * (1 - f), s.m.angle + half + 16 * (1 - f)); ctx.lineWidth = R * 0.014 * f + 0.5; ctx.strokeStyle = rgba(toneOf(s.m).line, 0.7 * f); ctx.stroke(); }
}

/** Where the package will go. */
function seat(ctx, s) {
  ctx.beginPath(); ctx.roundRect(-s, -s, s * 2, s * 2, s * 0.42); ctx.lineWidth = 1.5; ctx.setLineDash([3, 3]); ctx.strokeStyle = rgba(MID); ctx.stroke(); ctx.setLineDash([]);
}

/** While npm can still be reached the wall is open, and the package comes in through the gap. */
function incoming(ctx, R, flow) {
  for (let i = 0; i < 4; i++) {
    const x = (flow / 1500 + i / 4) % 1, r = 1.26 - 1.16 * x;
    const [px, py] = at(GATE, R * r);
    ctx.fillStyle = rgba(DEEP, Math.min(1, 5 * x, 5 * (1 - x)) * 0.9);
    ctx.beginPath(); ctx.roundRect(px - R * 0.016, py - R * 0.016, R * 0.032, R * 0.032, R * 0.008); ctx.fill();
  }
}

function waitingLine(ctx, R, queue) {
  const shown = Math.min(4, queue);
  for (let i = 0; i < shown; i++) { ctx.save(); ctx.translate(...at(GATE, R * (1.02 + 0.075 * i))); parcel(ctx, R * 0.026, i === shown - 1 ? rgba(INK) : rgba(MID)); ctx.restore(); }
}

function names(ctx, R, live, weight) {
  const used = [];
  for (const s of live) {
    if (s.p < 0.95) continue;
    const outside = s.m.type === 'host', inner = (s.m.type === 'file' || s.m.type === 'look');
    if (!outside && !inner) continue;
    ctx.font = `${toneOf(s.m).loud ? 700 : 600} ${Math.max(10, R * 0.05)}px ${FONT}`;
    let r = R * (outside ? 1.165 : s.m.reach + 0.085);
    const text = fitText(ctx, s.m.label, r * (outside ? 1.3 : 1.05));
    const half = arcWidth(ctx, text, r) / 2 + 2;
    if (outside) { if (used.some((u) => Math.abs(((u.a - s.m.angle + 540) % 360) - 180) < u.half + half)) r = R * 1.235; else used.push({ a: s.m.angle, half }); }
    ctx.fillStyle = rgba(toneOf(s.m).text, weight(s.m));
    arcText(ctx, text, s.m.angle, r, inner ? { halo: 'rgba(255,255,255,.92)' } : {});
  }
}

/**
 * The same print in miniature: no names, fewer ridges, and only what sets one package apart from another.
 * Finished unless told otherwise: `starts` and `T` play it, `grow` (0 to 1) closes the wall and lets the rings out.
 * `rim` puts a pale edge behind it, so marks on the wall can be seen on a dark ground.
 */
export function drawMini(ctx, R, { marks, events, starts = events.map(() => 0), T = Infinity, grow = 1, rim = false }) {
  const live = litBy(marks, events, starts, T).filter((s) => s.hits);
  const count = R > 30 ? 9 : 6;
  if (rim) { ctx.fillStyle = '#c3d8e8'; ctx.beginPath(); ctx.arc(0, 0, R * 1.13, 0, Math.PI * 2); ctx.fill(); }
  ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(0, 0, R, 0, Math.PI * 2); ctx.fill();
  const small = live.map((s) => ({ ...s, m: { ...s.m, spread: s.m.spread * (s.m.type === 'program' ? 1.1 : 1.35) } }));
  ridges(ctx, R, small, count, Math.max(0.9, R * 0.032), () => 1, Math.round(count * grow));
  ctx.lineCap = 'butt'; ctx.beginPath(); arc(ctx, R, GATE, GATE + 360 * grow); ctx.lineWidth = Math.max(1.2, R * 0.05); ctx.strokeStyle = rgba(mix(MID, INK, 0.35)); ctx.stroke();
  for (const s of live) {
    const colour = rgba(toneOf(s.m).line);
    if (s.m.type === 'host') { if (s.since < 0) continue; ctx.lineCap = 'butt'; ctx.beginPath(); const half = (s.m.hot ? 21 : 13) * (1 + 0.5 * flare(s.since)); arc(ctx, R, s.m.angle - half, s.m.angle + half); ctx.lineWidth = R * (s.m.hot ? 0.24 : 0.17); ctx.strokeStyle = colour; ctx.stroke(); }
    else if (toneOf(s.m).loud && s.p > 0.75) { const [x, y] = at(s.m.angle, R * 0.7); ctx.fillStyle = colour; ctx.beginPath(); ctx.arc(x, y, R * (0.11 + 0.08 * flare(s.since)), 0, Math.PI * 2); ctx.fill(); }
  }
  ctx.fillStyle = rgba(INK); ctx.beginPath(); ctx.roundRect(-R * 0.1, -R * 0.1, R * 0.2, R * 0.2, R * 0.05); ctx.fill();
}
