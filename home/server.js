// The home server: the page, the API and the queue. The decoy machine does the dangerous part.
import http from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { loadConfig } from './config.js';
import { createStore } from './store.js';
import { createRegistry } from './registry.js';
import { createBench } from './bench.js';
import { createRuns } from './runs.js';
import { createChecks } from './checks.js';
import { createProjects } from './projects.js';
import { createMorning } from './morning.js';
import { createBrain } from './brain/index.js';
import { createBox } from './box.js';
import { createMemory } from './memory.js';
import { createAfter } from './after.js';
import { createLimiter } from './limits.js';
import { HttpError, json, readJson, send, serveStatic } from './http.js';
import { keepLooking } from './connectors.js';
import { spriteEnv } from './sprite-env.js';
import { stayAwake } from './awake.js';
import { STAGED } from '../bench/run.js';

const HOUR = 3_600_000;
const HOOK = fileURLToPath(new URL('../hook/decoy.mjs', import.meta.url));
const WEB = fileURLToPath(new URL('../web/', import.meta.url));
const SAMPLE = { name: 'tiny-invoice', from: STAGED['tiny-invoice'][0], to: STAGED['tiny-invoice'][1] };

const clientIp = (req) => String(req.headers['fly-client-ip'] || req.socket.remoteAddress || '');

function crossOrigin(req) {
  // Set by the browser itself, so it is right even behind a proxy that rewrites Host.
  const site = req.headers['sec-fetch-site'];
  if (site) return site !== 'same-origin' && site !== 'none';
  const { origin, host } = req.headers;
  if (origin === undefined) return false;
  try {
    return new URL(origin).host !== host;
  } catch {
    return true;
  }
}

/** What a promise gives, or null when it takes longer than that. */
function soon(promise, ms) {
  let timer;
  return Promise.race([promise, new Promise((done) => { timer = setTimeout(done, ms, null); })]).finally(() => clearTimeout(timer));
}

const sameKey = (given, key) => {
  const a = Buffer.from(String(given ?? '')), b = Buffer.from(key);
  return key !== '' && a.length === b.length && timingSafeEqual(a, b);
};

/** The next time the clock in `timeZone` shows `hour`, if someone said when the morning run is. */
export function nextMorning(hour, timeZone, now = Date.now()) {
  if (hour === null) return null;
  const clock = new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hourCycle: 'h23', timeZone });
  const first = (Math.floor(now / HOUR) + 1) * HOUR;
  for (let at = first; at < first + 48 * HOUR; at += HOUR) if (Number(clock.format(at)) === hour) return new Date(at).toISOString();
  return null;
}

/** Everything wired up. Tests pass their own bench, registry and fetch. */
export function createApp({ config, store = createStore(config), bench = createBench(config), registry, fetch, githubFetch = fetch, webDir = WEB, run = spriteEnv }) {
  registry ??= createRegistry({ fetch });
  const runs = createRuns({ store, bench, config });
  const brain = createBrain(config, store, { fetch });
  const memory = createMemory({ config, store, fetch });
  const after = createAfter({ config, store, memory, box: createBox({ config, store, fetch }) });
  const checks = createChecks({ store, registry, runs, brain, onListed: after.check });
  const projects = createProjects({ checks, runs, registry, fetch });
  const morning = createMorning({ config, store, checks, registry, fetch: githubFetch, onReport: after.morning });
  const limiter = createLimiter();
  const stopAwake = config.bench === 'sprite' ? stayAwake({ busy: () => runs.busy() || morning.busy() || after.busy(), run, touch: () => (runs.busy() || morning.busy()) && bench.ping() }) : () => {};

  const limit = (req, what, max) => {
    // If the proxy doesn't say who is asking, everyone looks like one visitor and shares a bigger allowance.
    const crowd = config.bench === 'sprite' && !req.headers['fly-client-ip'];
    if (!limiter.allow(`${what}:${clientIp(req)}`, crowd ? max * 10 : max, HOUR)) throw new HttpError(429, "That's a lot in one hour. Give it a little while.");
  };

  /** Asked before each new run, so one visitor can't use up everyone's day. */
  const share = (req) => {
    const crowd = config.bench === 'sprite' && !req.headers['fly-client-ip'], who = clientIp(req);
    return () => limiter.allow(`runs:${who}`, crowd ? config.runsPerDay * 10 : config.runsPerDay, 24 * HOUR);
  };

  let pinged = { at: 0, state: 'down' };
  async function benchState() {
    if (runs.busy()) return 'busy';
    if (Date.now() - pinged.at > 2000) {
      const answer = await bench.ping();
      pinged = { at: Date.now(), state: !answer ? 'down' : answer.busy ? 'busy' : 'ready' };
    }
    return pinged.state;
  }

  const pageUrl = (req, id) => {
    const host = /^[A-Za-z0-9.:[\]-]{1,200}$/.test(req.headers.host ?? '') ? req.headers.host : `127.0.0.1:${config.port}`;
    const proto = String(req.headers['x-forwarded-proto'] ?? '').split(',')[0].trim() === 'https' ? 'https' : 'http';
    return `${config.publicUrl || `${proto}://${host}`}/?check=${id}`;
  };

  async function verdict(req, res, query) {
    limit(req, 'check', config.checksPerHour);
    const handle = await checks.create({ name: query.get('name') ?? '', to: query.get('to') || undefined, from: query.get('from') || undefined }, { listed: false, allow: share(req) }); // what someone installs is theirs to know
    const url = pageUrl(req, handle.id);
    let timer;
    const view = await Promise.race([handle.done, new Promise((done) => { timer = setTimeout(done, config.verdictWaitMs); })]);
    clearTimeout(timer);
    if (!view) return json(res, 202, { waiting: true, url });
    if (!view.verdict) return json(res, 502, { error: view.error ?? 'That check failed.', url });
    const { level, headline, reasons, commands } = view.verdict;
    json(res, 200, { level, headline, reasons: reasons.map((r) => r.text), commands, url, name: view.name, from: view.from, to: view.to, ...(view.staged && { staged: true }) });
  }

  async function api(req, res, path, query) {
    const get = req.method === 'GET' || req.method === 'HEAD';
    let m;
    if (get && path === '/api/status') {
      const { tried, versions } = store.counts();
      return json(res, 200, { bench: await benchState(), brain: brain.name, uses: [brain.name === 'model' && 'model', !!config.boxBaseUrl && 'box', memory.enabled() && 'pinecone'].filter(Boolean), tried, versions, sample: SAMPLE });
    }
    if (get && path === '/api/recent') return json(res, 200, { checks: checks.recent() });
    if (get && path === '/api/mornings') {
      return json(res, 200, { mornings: store.mornings().map((m) => (config.showProjects ? m : { ...m, project: '' })), next: config.ownerProjects.length ? nextMorning(config.morningHour, config.morningZone) : null });
    }
    // This GET starts runs, so another site's page must not be able to call it.
    if (get && path === '/api/verdict') {
      if (crossOrigin(req)) throw new HttpError(403, 'That came from another site.');
      return verdict(req, res, query);
    }
    if (get && (m = /^\/api\/(checks|projects)\/([\w-]{1,40})$/.exec(path))) {
      const found = m[1] === 'checks' ? checks.get(m[2]) : projects.get(m[2]);
      if (!found) throw new HttpError(404, "Decoy doesn't have that one.");
      return json(res, 200, found);
    }
    if (get && (m = /^\/api\/checks\/([\w-]{1,40})\/others$/.exec(path))) {
      if (crossOrigin(req)) throw new HttpError(403, 'That came from another site.');
      limit(req, 'others', config.othersPerHour);
      const check = checks.get(m[1]);
      if (!check) throw new HttpError(404, "Decoy doesn't have that one.");
      if (!check.verdict) throw new HttpError(409, 'Wait until the check has an answer.');
      return json(res, 200, { others: await memory.others(check), filed: store.isListed(check.id) ? after.filed(check) : null });
    }
    if (req.method !== 'POST') throw new HttpError(404, "There's nothing at that address.");

    if (path === '/api/mornings') {
      if (!sameKey(req.headers['x-morning-key'], config.morningKey)) throw new HttpError(403, 'That needs the morning key.');
      if (morning.busy()) throw new HttpError(409, 'The morning run is already going.');
      const { ok, ...result } = await morning.run();
      return json(res, ok ? 200 : 502, result);
    }
    if (crossOrigin(req)) throw new HttpError(403, 'That came from another site.');
    if (path === '/api/checks') {
      limit(req, 'check', config.checksPerHour);
      const { name, to, from } = await readJson(req);
      const handle = await checks.create({ name, to, from }, { allow: share(req) });
      return json(res, 202, { id: handle.id });
    }
    if (path === '/api/projects') {
      limit(req, 'project', config.projectsPerHour);
      return json(res, 202, { id: projects.create(await readJson(req, 3 * 1024 * 1024), { allow: share(req) }) });
    }
    if ((m = /^\/api\/checks\/([\w-]{1,40})\/ask$/.exec(path))) {
      limit(req, 'ask', config.asksPerHour);
      const { text } = await readJson(req);
      if (typeof text !== 'string' || !text.trim()) throw new HttpError(400, 'Ask a question first.');
      const check = checks.get(m[1]);
      if (!check) throw new HttpError(404, "Decoy doesn't have that one.");
      if (!check.verdict) throw new HttpError(409, 'Wait until the check has an answer.');
      return json(res, 200, await brain.answer(check, text.slice(0, 500), await soon(memory.others(check), 4000)));
    }
    throw new HttpError(404, "There's nothing at that address.");
  }

  const server = http.createServer(async (req, res) => {
    try {
      const { pathname, searchParams } = new URL(req.url, 'http://home');
      if (pathname.startsWith('/api/')) return await api(req, res, pathname, searchParams);
      if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(404, "There's nothing at that address.");
      // Two files need to know their own address: the hook people download, and the picture shown when the page is shared.
      if (pathname === '/decoy.mjs') {
        const hook = await readFile(HOOK, 'utf8');
        return send(res, 200, config.publicUrl ? hook.replace("'http://127.0.0.1:8080'", `'${config.publicUrl}'`) : hook, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-cache' });
      }
      if (config.publicUrl && (pathname === '/' || pathname === '/index.html')) {
        const page = await readFile(`${webDir}/index.html`, 'utf8');
        return send(res, 200, page.replace('content="/og.png"', `content="${config.publicUrl}/og.png"`), { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-cache' });
      }
      await serveStatic(res, webDir, pathname);
    } catch (err) {
      if (!(err instanceof HttpError)) console.error(`[server] ${err.stack ?? err}`);
      json(res, err instanceof HttpError ? err.status : 500, { error: err instanceof HttpError ? err.message : 'Something went wrong here.' });
    }
  });

  return {
    server, after, checks, projects, runs, morning, store,
    listen: (port = config.port, host = config.host) => new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port, host, () => resolve(server.address()));
    }),
    close: () => new Promise((done) => {
      stopAwake();
      after.close();
      limiter.close();
      server.close(done);
      server.closeAllConnections();
    }),
  };
}

if (import.meta.main) {
  const config = loadConfig();
  const app = createApp({ config });
  const address = await app.listen();
  app.after.start();
  if (config.bench === 'sprite') keepLooking(config, { onLook: app.after.start });
  console.log(`Decoy is on http://${config.host}:${address.port}`);
}
