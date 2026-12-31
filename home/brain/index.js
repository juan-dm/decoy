// The model, when there is one. It picks an extra try and finds words; it never sets the level.
import { complete } from './gemini.js';
import { choose } from './choose.js';
import { explain } from './explain.js';
import { answer } from './answer.js';

export function createBrain(config, store, { fetch } = {}) {
  const enabled = () => config.modelProvider === 'gemini' && !!config.modelBaseUrl && !!config.modelName;

  /** The model's answer, or null on any problem, so callers fall back. */
  async function ask(system, user) {
    if (!enabled() || !store.reserve('model', config.modelDailyCalls)) return null;
    try {
      return await complete({ baseUrl: config.modelBaseUrl, model: config.modelName, system, user, fetch, signal: AbortSignal.timeout(config.modelTimeoutMs) }) || null;
    } catch (err) {
      // Without this line a wrong address or a dead key would look just like working rules.
      console.error(`[brain] ${/^model returned \d+$/.test(err.message) ? err.message : err.name}`);
      return null;
    }
  }

  return {
    get name() { return enabled() ? 'gemini' : 'rules'; },
    choose: (input) => choose(input, ask),
    explain: (input) => explain(input, ask),
    answer: (check, question) => answer(check, question, ask),
  };
}
