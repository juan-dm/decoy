// Finds which services the owner connected in the Fly dashboard. Keys stay in Fly's gateway; we only learn an address.
import { spriteEnv } from './sprite-env.js';

async function gateway(name, run) {
  try {
    const found = JSON.parse(await run(['connectors', 'find', name], 10_000));
    return found.match === 'connected' ? (found.connector?.gateway_base_url ?? '').replace(/\/+$/, '') : '';
  } catch (err) {
    console.error(`[connectors] ${name}: ${err.message}`);
    return '';
  }
}

/** Fills in the model and GitHub addresses that weren't set by hand. */
export async function findConnectors(config, run = spriteEnv) {
  if (!config.modelBaseUrl) {
    const url = await gateway('gemini', run);
    if (url) {
      config.modelProvider = 'gemini';
      config.modelBaseUrl = url;
      config.modelName ||= 'gemini-3.5-flash-lite';
    }
  }
  config.githubBaseUrl ||= await gateway('github', run);
  return config;
}
