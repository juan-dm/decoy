// Talks to home. Every failure becomes one plain sentence with a kind the screens can act on.
export class ApiError extends Error { constructor(message, status) { super(message); this.status = status; } }

async function call(path, options = {}) {
  let res;
  try { res = await fetch(path, { ...options, headers: options.body ? { 'content-type': 'application/json' } : {} }); }
  catch (error) { if (error.name === 'AbortError') throw error; throw new ApiError("Decoy can't be reached right now. Check your connection and try again.", 0); }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? 'Decoy ran into a problem. Try again in a minute.', res.status);
  return data;
}
const post = (path, body) => call(path, { method: 'POST', body: JSON.stringify(body) });

export const status = () => call('/api/status');
export const recent = () => call('/api/recent');
export const mornings = () => call('/api/mornings');
export const startCheck = (body) => post('/api/checks', body);
export const startProject = (body) => post('/api/projects', body);
export const ask = (id, text) => post(`/api/checks/${encodeURIComponent(id)}/ask`, { text });
export const others = (id) => call(`/api/checks/${encodeURIComponent(id)}/others`);
export const project = (id, options) => call(`/api/projects/${encodeURIComponent(id)}`, options);

const finished = new Map(); // finished checks never change
export async function check(id, options) {
  if (finished.has(id)) return finished.get(id);
  const view = await call(`/api/checks/${encodeURIComponent(id)}`, options);
  if (view.state === 'done') { finished.set(id, view); if (finished.size > 60) finished.delete(finished.keys().next().value); }
  return view;
}

/** Lists only carry headlines, so each print is fetched once, a few at a time. */
let running = 0; const line = [];
export function checkSoon(id) {
  return new Promise((ok, no) => { line.push(() => check(id).then(ok, no).finally(() => { running--; next(); })); next(); });
}
function next() { while (running < 4 && line.length) { running++; line.shift()(); } }

const FINAL = new Set(['done', 'failed']);
/** Asks every 400 ms while something is running, and not once more after that. */
export function follow(read, onView, onError) {
  const stop = new AbortController();
  let misses = 0, timer = 0;
  (async function again() {
    try {
      const view = await read({ signal: stop.signal });
      if (stop.signal.aborted) return;
      misses = 0;
      onView(view);
      if (FINAL.has(view.state)) return;
    } catch (error) {
      if (stop.signal.aborted) return;
      if (error.status === 404 || ++misses >= 4) { onError(error); return; }
    }
    timer = setTimeout(again, misses ? 1200 * misses : 400);
  })();
  return () => { stop.abort(); clearTimeout(timer); };
}
