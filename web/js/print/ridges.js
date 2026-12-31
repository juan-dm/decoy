// The ridges: rings around the package, pulled towards whatever it reached for.
const SAMPLES = 240;
const COS = new Float32Array(SAMPLES + 1), SIN = new Float32Array(SAMPLES + 1);
for (let i = 0; i <= SAMPLES; i++) { const a = (i / SAMPLES) * Math.PI * 2 - Math.PI / 2; COS[i] = Math.cos(a); SIN[i] = Math.sin(a); }

const bells = new Map();
/** How strongly a mark at `angle` pulls on each direction, from 0 to 1. */
export function bell(angle, spread) {
  const key = `${angle}/${spread}`;
  let w = bells.get(key);
  if (w) return w;
  w = new Float32Array(SAMPLES + 1);
  for (let i = 0; i <= SAMPLES; i++) {
    let d = Math.abs((i / SAMPLES) * 360 - angle) % 360;
    if (d > 180) d = 360 - d;
    w[i] = Math.exp(-(d * d) / (2 * spread * spread));
  }
  if (bells.size > 600) bells.clear();
  bells.set(key, w);
  return w;
}

export const ringRadius = (i, count) => 0.115 + (0.85 * i) / (count - 1);

/** Fills `out` with one ring's radius in every direction. `pulls` are {weights, reach, strength}. */
export function shapeRing(base, pulls, out) {
  out.fill(base);
  for (const { weights, reach, strength } of pulls) {
    if (strength <= 0) continue;
    if (base < reach) {
      const pull = strength * (0.42 + 0.58 * (base / reach)); // rings near the target gather there, inner ones follow more loosely
      for (let i = 0; i <= SAMPLES; i++) if (weights[i] > 0.004 && out[i] < reach) out[i] += (reach - out[i]) * weights[i] * pull;
    } else {
      const give = 0.05 * strength * Math.exp((reach - base) / 0.06); // rings beyond the target are nudged, not crossed
      if (give > 0.001) for (let i = 0; i <= SAMPLES; i++) out[i] += Math.min(give * weights[i], Math.max(0, 0.985 - out[i]));
    }
  }
  return out;
}

export const newRing = () => new Float32Array(SAMPLES + 1);

export function traceRing(ctx, ring, size, from = 0, to = SAMPLES) {
  for (let i = from; i <= to; i++) {
    const j = ((i % SAMPLES) + SAMPLES) % SAMPLES, r = ring[j] * size;
    if (i === from) ctx.moveTo(COS[j] * r, SIN[j] * r); else ctx.lineTo(COS[j] * r, SIN[j] * r);
  }
}
export const sampleAt = (angle) => Math.round((angle / 360) * SAMPLES);
export const perDegree = SAMPLES / 360;
