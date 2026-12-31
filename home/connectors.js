// Finds which services the owner connected in the Fly dashboard. Keys stay in Fly's gateway; we only learn an address.
// Every connector is called through it: http://sprite.internal/v1/gateway/<provider>/<connection>/<path>
import { spriteEnv } from './sprite-env.js';

export const GATEWAY = 'http://sprite.internal/v1/gateway/';

async function gateway(provider, run) {
  try {
    const found = JSON.parse(await run(['connectors', 'find', provider], 10_000));
    // The search is a loose one, so the best match may be another service altogether.
    if (found.match !== 'connected' || found.connector?.provider !== provider) return '';
    const url = String(found.connector.gateway_base_url ?? '').replace(/\/+$/, '');
    if (!url.startsWith(GATEWAY)) throw new Error('its address is not the gateway');
    return url;
  } catch (err) {
    console.error(`[connectors] ${provider}: ${err.message}`);
    return '';
  }
}

/** Fills in the addresses that weren't set by hand. Each service is optional. */
export async function findConnectors(config, run = spriteEnv) {
  const [model, github, box, pinecone] = await Promise.all([
    config.modelAccount && !config.modelBaseUrl ? gateway('cloudflare_workers_ai', run) : '',
    config.githubBaseUrl || gateway('github', run),
    config.boxBaseUrl || gateway('box', run),
    config.pineconeBaseUrl || gateway('pinecone', run),
  ]);
  if (model) config.modelBaseUrl = `${model}/accounts/${config.modelAccount}`;
  Object.assign(config, { githubBaseUrl: github, boxBaseUrl: box, pineconeBaseUrl: pinecone });
  console.log(`[connectors] model ${config.modelBaseUrl ? 'on' : 'off'}, github ${github ? 'on' : 'off'}, box ${box ? 'on' : 'off'}, pinecone ${pinecone ? 'on' : 'off'}`);
  return config;
}
