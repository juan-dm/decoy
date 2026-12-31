// Text along a circle, like the names engraved on a watch bezel. Reads upright on both halves.
const RAD = Math.PI / 180;

export function fitText(ctx, text, width) {
  if (ctx.measureText(text).width <= width) return text;
  let keep = text.length;
  while (keep > 4 && ctx.measureText(`${text.slice(0, keep)}…`).width > width) keep--;
  return `${text.slice(0, keep)}…`;
}

export const arcWidth = (ctx, text, radius) => ctx.measureText(text).width / radius / RAD;

export function arcText(ctx, text, angle, radius, { halo } = {}) {
  const turn = ((angle % 360) + 360) % 360, upside = turn > 100 && turn < 260;
  const glyphs = [...text], widths = glyphs.map((g) => ctx.measureText(g).width), total = ctx.measureText(text).width;
  const scale = total / (widths.reduce((a, b) => a + b, 0) || 1);
  let along = -total / 2;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const turns = widths.map((w) => { const a = angle * RAD + (upside ? -1 : 1) * (along + (w * scale) / 2) / radius; along += w * scale; return a; });
  const each = (paint) => glyphs.forEach((glyph, i) => {
    ctx.save();
    ctx.translate(Math.sin(turns[i]) * radius, -Math.cos(turns[i]) * radius);
    ctx.rotate(upside ? turns[i] + Math.PI : turns[i]);
    paint(glyph);
    ctx.restore();
  });
  // All halos go first, so none of them covers a neighbour.
  if (halo) { ctx.strokeStyle = halo; ctx.lineWidth = 5; ctx.lineJoin = 'round'; each((g) => ctx.strokeText(g, 0, 0)); }
  each((g) => ctx.fillText(g, 0, 0));
}
