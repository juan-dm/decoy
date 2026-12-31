// What npm knows about a package: its versions and tags. Never asks about staged packages.
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { NAME, STAGED, VERSION } from '../bench/run.js';
import { HttpError } from './http.js';

const npmHome = [join(dirname(process.execPath), '../lib/node_modules/npm'), '/usr/lib/node_modules/npm', '/usr/local/lib/node_modules/npm', '/opt/homebrew/lib/node_modules/npm']
  .find((p) => existsSync(join(p, 'package.json')));
if (!npmHome) throw new Error('No npm found next to this Node.');
export const semver = createRequire(join(npmHome, 'package.json'))('semver');

const CACHE_MS = 10 * 60_000;
const MAX_BYTES = 40 * 1024 * 1024; // the biggest packument summaries are over 10 MB
const MAX_CACHED = 300;

export const validName = (name) => typeof name === 'string' && name.length <= 214 && NAME.test(name);
export const isStaged = (name) => Object.hasOwn(STAGED, name);

async function readLimited(res, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    if ((size += chunk.length) > limit) throw new Error('too big');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export function createRegistry({ fetch = globalThis.fetch, now = Date.now, timeoutMs = 10_000 } = {}) {
  const cache = new Map();

  async function load(name) {
    let res;
    try {
      res = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}`, {
        headers: { accept: 'application/vnd.npm.install-v1+json' }, redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
      });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = JSON.parse(await readLimited(res, MAX_BYTES));
      // Only the little we use is kept.
      return { tags: { ...data['dist-tags'] }, versions: Object.keys(data.versions ?? {}).filter((v) => VERSION.test(v)) };
    } catch (err) {
      console.error(`[registry] ${err.message}`);
      throw new HttpError(503, "npm isn't answering right now. Try again in a minute.");
    }
  }

  async function info(name) {
    if (isStaged(name)) return { tags: { latest: STAGED[name].at(-1) }, versions: [...STAGED[name]] };
    const hit = cache.get(name);
    if (hit && hit.until > now()) return hit.value;
    const value = load(name);
    if (cache.size >= MAX_CACHED) cache.delete(cache.keys().next().value);
    cache.set(name, { value, until: now() + CACHE_MS });
    value.catch(() => cache.delete(name));
    return value;
  }

  /** The exact version a tag, version or range means, highest first choice. */
  async function resolve(name, wanted = 'latest') {
    if (!validName(name)) throw new HttpError(400, "That isn't a package name.");
    if (typeof wanted !== 'string' || wanted.length > 100) throw new HttpError(400, "That isn't a version.");
    const known = await info(name);
    if (!known) throw new HttpError(404, `npm has no package called ${name}.`);
    const text = wanted.trim() || 'latest';
    const tag = Object.hasOwn(known.tags, text) ? known.tags[text] : undefined;
    let version = tag ?? (known.versions.includes(text) ? text : undefined);
    if (!version && semver.validRange(text)) {
      const latest = known.tags.latest;
      // npm prefers the tagged release when the range allows it.
      version = latest && semver.satisfies(latest, text) ? latest : semver.maxSatisfying(known.versions, text);
    }
    if (!version || !known.versions.includes(version)) throw new HttpError(404, `npm has no version of ${name} that matches that.`);
    return version;
  }

  return { info, resolve };
}
