/** Fixed-window counters per key, kept in memory. */
export function createLimiter({ maxKeys = 50_000 } = {}) {
  const windows = new Map();
  const sweep = setInterval(() => {
    for (const [key, w] of windows) if (w.until <= Date.now()) windows.delete(key);
  }, 60_000);
  sweep.unref();
  return {
    allow(key, max, windowMs) {
      let w = windows.get(key);
      if (!w || w.until <= Date.now()) {
        // Full: the oldest makes room, so nobody can reset everyone's count by flooding it.
        if (windows.size >= maxKeys) windows.delete(windows.keys().next().value);
        windows.delete(key);
        windows.set(key, w = { n: 0, until: Date.now() + windowMs });
      }
      w.n += 1;
      return w.n <= max;
    },
    close: () => clearInterval(sweep),
  };
}
