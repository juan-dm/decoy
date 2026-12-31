// The model, when there is one. It picks an extra try and finds words; it never sets the level.
import { createHash } from 'node:crypto';
import { complete } from './cloudflare.js';
import { choose } from './choose.js';
import { explain } from './explain.js';
import { answer } from './answer.js';

export function createBrain(config, store, { fetch } = {}) {
  const enabled = () => !!config.modelBaseUrl && !!config.modelName;
  const replies = new Map(); // the demo is asked for over and over, and its answer only needs wording once

  let restUntil = 0;

  /** The model's answer, or null on any problem, so callers fall back. */
  async function ask(system, user) {
    if (!enabled()) return null;
    const key = createHash('sha256').update(JSON.stringify([system, user])).digest('base64');
    if (replies.has(key)) return replies.get(key);
    if (Date.now() < restUntil) return null;
    if (!store.reserve('model', config.modelDailyCalls)) return null;
    try {
      const reply = await complete({ baseUrl: config.modelBaseUrl, model: config.modelName, system, user, fetch, signal: AbortSignal.timeout(config.modelTimeoutMs) }) || null;
      if (reply) {
        if (replies.size >= 200) replies.delete(replies.keys().next().value);
        replies.set(key, reply);
      }
      return reply;
    } catch (err) {
      // Without this line a wrong address or a dead key would look just like working rules.
      console.error(`[brain] ${/^model returned \d+$/.test(err.message) ? err.message : err.name}`);
      restUntil = Date.now() + config.modelRestMs; // so one slow hour doesn't make every check wait
      return null;
    }
  }

  return {
    get name() { return enabled() ? 'model' : 'rules'; },
    choose: (input) => choose(input, ask),
    explain: (input) => explain(input, ask),
    answer: (check, question, others) => answer(check, question, ask, others),
  };
}
