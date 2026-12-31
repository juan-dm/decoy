// Blue is ordinary. Amber is worth a look: it opened a key and nothing more is known. Red is only for what a rule can prove:
// a key on its way out, or a file changed that wasn't its own. Real packages are drawn here, so red has to be earned.
export const INK = [12, 30, 51];
export const DEEP = [15, 76, 129];
export const MID = [58, 134, 190];
export const PALE = [186, 212, 231];
export const HOT = [255, 67, 20];
export const HOT_DEEP = [214, 45, 0];
export const WARM = [240, 150, 0];
export const WARM_DEEP = [190, 105, 0];

export const rgba = ([r, g, b], a = 1) => `rgba(${r},${g},${b},${a})`;
export const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));

const HOT_TONE = { line: HOT, deep: HOT_DEEP, text: [190, 38, 0], loud: true };
const WARM_TONE = { line: WARM, deep: WARM_DEEP, text: [140, 74, 0], loud: true };
const COOL_TONE = { line: DEEP, deep: DEEP, text: INK, loud: false };
export const toneOf = (mark) => (mark.hot ? HOT_TONE : mark.warm ? WARM_TONE : COOL_TONE);
