// Finds which services the owner connected in the Fly dashboard. Keys stay in Fly's gateway; we only learn an address.
// Every connector is called through it: http://sprite.internal/v1/gateway/<provider>/<connection>/<path>
import { spriteEnv } from './sprite-env.js';

export const GATEWAY = 'http://sprite.internal/v1/gateway/';

/** The address, '' when it isn't connected, or null when nobody answered and it is worth asking again. */
async function gateway(provider, run) {
  let found;
  try {
    found = JSON.parse(await run(['connectors', 'find', provider], 10_000));
  } catch (err) {
    console.error(`[connectors] ${provider}: ${err.message}`);
    return null;
  }
  // The search is a loose one, so the best match may be another service altogether.
  if (found.match !== 'connected' || found.connector?.provider !== provider) return '';
  const url = String(found.connector.gateway_base_url ?? '').replace(/\/+$/, '');
  if (url.startsWith(GATEWAY)) return url;
  console.error(`[connectors] ${provider}: its address is not the gateway`);
  return '';
}

/**
 * Fills in the addresses that weren't set by hand. Each service is optional.
 * @returns whether every question got an answer
 */
export async function findConnectors(config, run = spriteEnv) {
  const wanted = [
    ['githubBaseUrl', 'github', (url) => url],
    ['boxBaseUrl', 'box', (url) => url],
    ['pineconeBaseUrl', 'pinecone', (url) => url],
    ...(config.modelAccount ? [['modelBaseUrl', 'cloudflare_workers_ai', (url) => `${url}/accounts/${config.modelAccount}`]] : []),
  ].filter(([field]) => !config[field]);
  const answers = await Promise.all(wanted.map(async ([field, provider, address]) => {
    const url = await gateway(provider, run);
    if (url) config[field] = address(url);
    return url !== null;
  }));
  const on = (url) => (url ? 'on' : 'off');
  console.log(`[connectors] model ${on(config.modelBaseUrl)}, github ${on(config.githubBaseUrl)}, box ${on(config.boxBaseUrl)}, pinecone ${on(config.pineconeBaseUrl)}`);
  return answers.every(Boolean);
}

/** Looks now, and again later for as long as one of them didn't answer. A slow moment at the start must not switch a service off. */
export async function keepLooking(config, { run = spriteEnv, onLook = () => {}, waits = [30_000, 120_000, 600_000] } = {}) {
  for (let i = 0; ; i++) {
    const all = await findConnectors(config, run);
    onLook();
    if (all) return;
    await new Promise((done) => { setTimeout(done, waits[Math.min(i, waits.length - 1)]).unref(); });
  }
}
