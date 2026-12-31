export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const span = (x, a, b) => clamp((x - a) / (b - a));
export const outCubic = (x) => 1 - (1 - x) ** 3;
export const outQuint = (x) => 1 - (1 - x) ** 5;
export const inOut = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);
/** Lands a little past the mark, then comes back. */
export const outBack = (x) => 1 + 2.1 * (x - 1) ** 3 + 1.1 * (x - 1) ** 2;
