// Which other packages behave like this one? Pinecone, through its connector, finds the nearest ones.
// It gets numbers, a name and a version, and only for checks that are on the public list.
import { likeness, telling, vectorOf, SIZE } from './traits.js';

const INDEX = 'decoy-behaviour';
const SPACE = 'v1'; // a new way of making the numbers gets a new space
const SHOWN = 3;

export function createMemory({ config, store, fetch = globalThis.fetch }) {
  let ready = null;
  const cache = new Map();

  async function call(method, path, body, ms = 20_000) {
    return fetch(`${config.pineconeBaseUrl}${path}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(ms),
      headers: { 'content-type': 'application/json' }, ...(body && { body: JSON.stringify(body) }),
    });
  }
  async function done(res, what) {
    if (!res.ok) throw new Error(`Pinecone returned ${res.status} to ${what}`);
    return res.json();
  }

  /** Makes the index the first time. "Already there" is fine. */
  const prepare = () => (ready ??= (async () => {
    const res = await call('POST', '/indexes', { name: INDEX, dimension: SIZE, metric: 'cosine', spec: { serverless: { cloud: 'aws', region: 'us-east-1' } } });
    if (!res.ok && res.status !== 409) throw new Error(`Pinecone returned ${res.status} to create`);
  })().catch((err) => { ready = null; throw err; }));

  async function nearest(run, facts) {
    const { matches = [] } = await done(await call('POST', `/indexes/${INDEX}/query`, { namespace: SPACE, vector: vectorOf(run), topK: 20, includeMetadata: true }, 6000), 'query');
    const found = [], names = new Set([run.name]);
    for (const { metadata } of matches) {
      if (found.length === SHOWN) break;
      if (typeof metadata?.name !== 'string' || names.has(metadata.name)) continue;
      // Our own list decides what may be shown, and the recording decides what is said about it.
      const check = store.publicCheck(metadata.name, metadata.version);
      const fact = check?.runs?.to && !check.staged && likeness(facts, check.runs.to);
      if (!fact) continue;
      names.add(check.name);
      found.push({ id: check.id, name: check.name, version: check.to, text: fact.text });
    }
    return found;
  }

  return {
    name: 'pinecone',
    enabled: () => !!config.pineconeBaseUrl,

    async remember(view) {
      const values = !view.staged && view.runs.to && vectorOf(view.runs.to);
      if (!values) return;
      await prepare();
      await done(await call('POST', `/indexes/${INDEX}/vectors/upsert`, { namespace: SPACE, vectors: [{ id: `${view.name}@${view.to}`, values, metadata: { name: view.name, version: view.to } }] }), 'upsert');
      cache.clear();
    },

    /** Packages that did the same kind of thing. Null when there is nothing to compare or nobody to ask. */
    async others(view) {
      if (!config.pineconeBaseUrl || view.verdict.level === 'quiet') return null;
      const facts = telling(view);
      if (!facts.length) return null;
      if (cache.has(view.id)) return cache.get(view.id);
      if (!store.reserve('search', config.dailySearches)) return null;
      try {
        const found = await nearest(view.runs.to, facts);
        if (cache.size >= 500) cache.delete(cache.keys().next().value);
        cache.set(view.id, found);
        return found;
      } catch (err) {
        console.error(`[memory] ${err.message}`);
        return null;
      }
    },
  };
}
