// Which other packages behave like this one? Pinecone, through its connector, finds the nearest ones.
// It gets numbers, a name and a version, and only for checks that are on the public list.
import { likeness, telling, vectorOf, SIZE } from './traits.js';

const INDEX = 'decoy-behaviour';
const SPACE = 'v1'; // a new way of making the numbers gets a new space
const SHOWN = 3;
const NEAREST = 100;
const REST_MS = 15_000; // how long a failed search is left alone
const SECOND_TRY_MS = 2_500; // a search answers well within this, unless its connection has gone dead

export function createMemory({ config, store, fetch = globalThis.fetch, now = Date.now, secondTryMs = SECOND_TRY_MS }) {
  let ready = null;
  const cache = new Map(); // check id -> { answer: a promise, until }

  async function call(path, body, ms = 20_000) {
    return fetch(`${config.pineconeBaseUrl}${path}`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(ms), headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    });
  }
  async function done(res, what) {
    if (!res.ok) throw new Error(`Pinecone returned ${res.status} to ${what}`);
    return res.json();
  }

  /** Makes the index the first time. "Already there" is fine. */
  const prepare = () => (ready ??= (async () => {
    const res = await call('/indexes', { name: INDEX, dimension: SIZE, metric: 'cosine', spec: { serverless: { cloud: 'aws', region: 'us-east-1' } } });
    if (!res.ok && res.status !== 409) throw new Error(`Pinecone returned ${res.status} to create`);
  })().catch((err) => { ready = null; throw err; }));

  /** Asks again if the first request is silent for too long, and takes whichever answers. */
  async function search(body) {
    const ask = async () => done(await call(`/indexes/${INDEX}/query`, body, 12_000), 'query');
    const first = ask();
    let timer;
    const silent = new Promise((resolve) => { timer = setTimeout(resolve, secondTryMs, true); });
    try {
      if (await Promise.race([first, silent]) !== true) return await first;
      return await Promise.any([first, ask()]).catch((err) => { throw err.errors[0]; });
    } finally { clearTimeout(timer); }
  }

  async function nearest(run, facts) {
    // Its own other versions are left out by Pinecone, or they would take up all the places.
    const { matches = [] } = await search({ namespace: SPACE, vector: vectorOf(run), topK: NEAREST, includeMetadata: true, filter: { name: { $ne: run.name } } });
    const found = [], names = new Set([run.name]);
    for (const { metadata } of matches) {
      if (found.length === SHOWN) break;
      if (typeof metadata?.name !== 'string' || names.has(metadata.name)) continue;
      // Our own list decides what may be shown, and the recording decides what is said about it.
      const check = store.publicCheck(metadata.name, metadata.version);
      const text = check?.runs?.to && !check.staged && likeness(facts, check.runs.to);
      if (!text) continue;
      names.add(check.name);
      found.push({ id: check.id, name: check.name, version: check.to, text });
    }
    // More may lie beyond the last one, so "none" would be a guess.
    return !found.length && matches.length >= NEAREST ? null : found;
  }

  return {
    enabled: () => !!config.pineconeBaseUrl,

    async remember(view) {
      const values = !view.staged && view.runs.to && vectorOf(view.runs.to);
      if (!values) return;
      await prepare();
      await done(await call(`/indexes/${INDEX}/vectors/upsert`, { namespace: SPACE, vectors: [{ id: `${view.name}@${view.to}`, values, metadata: { name: view.name, version: view.to } }] }), 'upsert');
      cache.clear();
    },

    /** Packages that did the same kind of thing. Null when there is nothing to compare or nobody to ask. */
    async others(view) {
      // What someone installs is theirs to know, even as numbers.
      if (!config.pineconeBaseUrl || view.verdict.level === 'quiet' || !store.isListed(view.id)) return null;
      const facts = telling(view);
      if (!facts.length) return null;
      const known = cache.get(view.id);
      if (known && known.until > now()) return known.answer;
      if (!store.reserve('search', config.dailySearches)) return null;
      if (cache.size >= 500) cache.delete(cache.keys().next().value);
      const entry = { until: Infinity };
      entry.answer = nearest(view.runs.to, facts).catch((err) => {
        console.error(`[memory] ${err.message}`);
        entry.until = now() + REST_MS;
        return null;
      });
      cache.set(view.id, entry);
      return entry.answer;
    },
  };
}
