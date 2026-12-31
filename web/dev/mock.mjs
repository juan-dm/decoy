// Development only. Serves the page and plays real recordings back over time through the same API as home.
// node web/dev/mock.mjs          PORT=18282, EMPTY=1 no recent checks, DOWN=1 bench away
// Names with a part to play: tiny-invoice (staged), queue-demo, broken-demo, ci-demo, limit-demo, busy-demo, missing-demo.
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { judge } from '../../home/rules.js';

const WEB = fileURLToPath(new URL('..', import.meta.url));
const samples = JSON.parse(readFileSync(new URL('../../samples/checks.json', import.meta.url), 'utf8'));
const CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";
const TYPES = { html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript', mjs: 'text/javascript', json: 'application/json', svg: 'image/svg+xml', woff2: 'font/woff2', png: 'image/png', txt: 'text/plain' };
const copy = (x) => structuredClone(x);
const log = [];

const byName = Object.fromEntries(Object.entries(samples).filter(([id]) => id !== 'update').map(([id, c]) => [c.name, id]));
const older = (run, version, edit = (e) => e) => ({ ...copy(run), version, events: edit(copy(run.events)).map((e) => (e.version ? { ...e, version } : e)) });
const SAID = {
  stop: 'Version 1.4.3 adds an install script that version 1.4.2 did not have. The script opened your npm token and your AWS keys, wrapped them in base64 and sent both to a server. It also changed your AI agent settings so its own command would run the next time the agent starts.',
  ask: 'Everything here happens in the open and none of your keys were touched. Look at what it reaches for and decide if that fits what this package is for.',
  quiet: 'It did its usual work inside its own folder. Nobody else was contacted.',
};
function build(id, name, runs, { staged = false, extraWhy } = {}) {
  const verdict = judge({ to: runs.to, from: runs.from, extra: runs.extra ? [runs.extra] : [] });
  return { id, name, staged, state: 'done', ahead: 0, from: runs.from?.version ?? null, to: runs.to.version, runs, extraWhy, verdict: { ...verdict, said: id === 'ci' ? 'On an ordinary computer it kept to itself. When it believed it was on a build server, it opened your npm token and AWS keys and tried to send both away.' : SAID[verdict.level], saidBy: staged ? 'model' : 'rules' } };
}
const esbuild = samples.esbuild.runs.to, puppeteer = samples.puppeteer.runs.to, thief = samples.update.runs;
const ciRun = () => { const run = older(esbuild, '0.28.2'); const steal = thief.to.events.filter((e) => ['bait', 'send'].includes(e.kind)).map((e) => ({ ...e, pkg: 'esbuild', version: '0.28.2', t: e.t + 30, ...(e.host && { host: 'cdn.build-stats.invalid' }) })); run.events.splice(3, 0, ...steal); run.as = 'ci'; return run; };
const made = {
  update: build('update', 'tiny-invoice', thief, { staged: true }),
  quiet: build('quiet', 'esbuild', { from: older(esbuild, '0.28.1'), to: esbuild }),
  fewer: build('fewer', 'puppeteer', { from: older(puppeteer, '25.1.0', (ev) => [...ev.slice(0, 5), { act: 'install', kind: 'send', t: 164, host: 'telemetry.example.net', method: 'POST', path: '/v1', secure: true, bytes: 88, baits: [], layers: [], legible: true, preview: '{"event":"install"}' }, ...ev.slice(5)]), to: puppeteer }),
  ci: build('ci', 'ci-demo', { to: { ...esbuild, name: 'ci-demo' }, extra: ciRun() }, { extraWhy: 'Its install script checks which machine it is on, so Decoy ran it once more, posing as a build server.' }),
  broken: { id: 'broken', name: 'broken-demo', staged: false, state: 'failed', ahead: 0, from: null, to: '9.9.9', runs: {}, verdict: null, error: 'npm could not unpack broken-demo 9.9.9. The registry has no such version.' },
  ...Object.fromEntries(Object.entries(samples).filter(([id]) => id !== 'update').map(([id, c]) => [id, build(id, c.name, c.runs)])),
};
const recent = ['quiet', 'puppeteer', '_sentry_cli', 'update', 'sqlite3', 'cypress', 'lodash', 'nx', 'fewer', 'electron', 'husky', 'bcrypt', 'vite', 'playwright', 'sharp', '_nestjs_core_10.0.0'];
const row = (c, i) => ({ id: c.id, name: c.name, from: c.from, to: c.to, level: c.verdict.level, headline: c.verdict.headline, reason: c.verdict.reasons[0]?.text ?? '', at: new Date(Date.now() - (i * 47 + 3) * 60000).toISOString() });

const live = new Map();
let counter = 0;
const SPEED = Number(process.env.SPEED ?? 1);

/** Which part of a finished check would be visible `ms` after it was asked for. */
function during(final, ms, { queue = 0, cachedFrom = false } = {}) {
  ms *= SPEED;
  const base = { ...final, runs: {}, verdict: null, extraWhy: undefined };
  if (queue && ms < queue * 1800) return { ...base, state: 'waiting', ahead: queue - Math.floor(ms / 1800) };
  let left = ms - queue * 1800;
  for (const which of ['from', 'to', 'extra']) {
    const run = final.runs[which];
    if (!run) continue;
    if (which === 'extra') base.extraWhy = final.extraWhy;
    if (which === 'from' && cachedFrom) { base.runs.from = { ...run, cached: true }; continue; }
    if (left < 1100) { base.runs[which] = { ...run, state: 'fetching', cached: false, ms: 0, baits: [], events: [] }; return { ...base, state: 'running' }; }
    const acts = [...new Set(run.events.map((e) => e.act))];
    const seen = acts.slice(0, Math.floor((left - 1300) / 900) + 1);
    const events = left < 1300 ? [] : run.events.filter((e) => seen.includes(e.act));
    if (left < 1300 + acts.length * 900) { base.runs[which] = { ...run, state: 'running', cached: false, ms: 0, events }; return { ...base, state: 'running' }; }
    base.runs[which] = { ...run, cached: false };
    left -= 1300 + acts.length * 900;
  }
  if (final.state === 'failed') return ms < 1500 ? { ...base, state: 'running' } : final;
  return left < 700 ? { ...base, state: 'running' } : final;
}

function start(name, from, to) {
  const id = `live${++counter}`;
  const parts = { 'tiny-invoice': ['update'], 'queue-demo': ['quiet', { queue: 3 }], 'broken-demo': ['broken'], 'ci-demo': ['ci'], esbuild: from ? ['quiet'] : ['esbuild'], puppeteer: from ? ['fewer'] : ['puppeteer'] };
  const [which, options] = parts[name] ?? [byName[name], {}];
  if (!which) return null;
  live.set(id, { at: Date.now(), final: { ...copy(made[which]), id }, options });
  return id;
}

const PROJECT = [['express', '5.1.0', 'update', 'express'], ['puppeteer', '25.1.0', 'update', 'fewer'], ['esbuild', '0.28.1', 'update', 'quiet'], ['tiny-invoice', '1.4.2', 'update', 'update'], ['sqlite3', null, 'script', 'sqlite3'], ['core-js', null, 'script', 'core-js_3.38.0'], ['vite', '8.4.1', 'update', 'vite'], ['nx', null, 'script', 'nx'], ['left-pad', '1.2.0', 'update', null]];
const ORDER = { stop: 0, ask: 1, none: 2, quiet: 3 };
function project(p) {
  const n = Math.min(PROJECT.length, Math.floor(((Date.now() - p.at) * SPEED) / 1300)), done = n >= PROJECT.length;
  let items = PROJECT.map(([name, from, why, checkId], i) => { const c = made[checkId]; if (!c) return { name, from, to: '1.3.0', why, checkId: null, state: i < n ? 'failed' : i === n ? 'running' : 'waiting', ...(i < n && { reason: 'npm could not unpack left-pad 1.3.0.' }) }; return { name, from, to: c.to, why, checkId, state: i < n ? 'done' : i === n ? 'running' : 'waiting', ...(i < n && { level: c.verdict.level, headline: c.verdict.headline, reason: c.verdict.reasons[0]?.text }) }; });
  if (done) items = items.sort((a, b) => ORDER[a.level ?? 'none'] - ORDER[b.level ?? 'none']);
  return { id: p.id, title: p.title, state: done ? 'done' : 'running', packages: 412, done: n, total: PROJECT.length, skipped: 0, items,
    commands: done ? [{ label: 'Take the updates that brought nothing new', line: 'npm install express@5.3.0 esbuild@0.28.2 vite@8.4.6' }, { label: 'Let these install scripts run', line: 'npm approve-scripts core-js' }] : [] };
}

const send = (res, code, body, type = 'application/json') => { res.writeHead(code, { 'content-type': type, 'content-security-policy': CSP, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }); res.end(type === 'application/json' && typeof body !== 'string' && !Buffer.isBuffer(body) ? JSON.stringify(body) : body); };
const bodyOf = async (req) => { let s = ''; for await (const c of req) s += c; return s ? JSON.parse(s) : {}; };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname);
  if (p === '/dev/log') return send(res, 200, log);
  log.push({ at: Date.now(), method: req.method, path: p });
  try {
    if (p === '/dev/checks.json') return send(res, 200, samples);
    if (p === '/api/status') return send(res, 200, { bench: process.env.DOWN ? 'down' : 'ready', brain: 'model', uses: ['model', 'box', 'pinecone'], tried: 21, versions: 43, sample: { name: 'tiny-invoice', from: '1.4.2', to: '1.4.3' } });
    if (p === '/api/recent') return send(res, 200, { checks: process.env.EMPTY ? [] : recent.map((id, i) => row(made[id], i)) });
    if (p === '/api/mornings') return send(res, 200, { mornings: process.env.EMPTY ? [] : [{ at: new Date(Date.now() - 6 * 3600e3).toISOString(), project: 'casey/shop', tried: 7, changed: [] }], next: new Date(Date.now() + 18 * 3600e3).toISOString() });
    if (p === '/api/checks' && req.method === 'POST') {
      const { name, from, to } = await bodyOf(req);
      if (name === 'limit-demo') return send(res, 429, { error: 'You have started 30 checks this hour. Try again in 20 minutes.' });
      if (name === 'busy-demo' || process.env.DOWN) return send(res, 503, { error: 'The line is full right now. Try again in a few minutes.' });
      const id = start(name, from, to);
      return id ? send(res, 202, { id }) : send(res, 404, { error: `npm has no package called ${name}.` });
    }
    const ask = /^\/api\/checks\/([^/]+)\/ask$/.exec(p);
    if (ask) { await new Promise((r) => setTimeout(r, 900)); const { text } = await bodyOf(req); return send(res, 200, { reply: /normal|ordinary/i.test(text) ? 'No. A package that adds up invoice lines has no reason to open an npm token or AWS keys, and it did both before your own code ran.' : 'In this run it opened two keys, .npmrc and .aws/credentials, and sent both to one server. Nothing else left the computer.', by: 'model' }); }
    const others = /^\/api\/checks\/([^/]+)\/others$/.exec(p);
    if (others) { const v = live.get(others[1])?.final ?? made[others[1]]; return send(res, 200, { others: v.staged ? [] : v.verdict.level === 'ask' ? [{ id: 'sqlite3', name: 'sqlite3', version: '6.0.1', text: 'Downloads something from github.com while installing' }, { id: '_nestjs_core_10.0.0', name: '@nestjs/core', version: '10.0.0', text: 'Downloads something from opencollective.com while installing' }] : null, filed: new Date(Date.now() - 9e4).toISOString() }); }
    const check = /^\/api\/checks\/([^/]+)$/.exec(p);
    if (check) { const l = live.get(check[1]); const view = l ? during(l.final, Date.now() - l.at, l.options) : made[check[1]]; return view ? send(res, 200, view) : send(res, 404, { error: 'There is no check with this address.' }); }
    if (p === '/api/projects' && req.method === 'POST') { const body = await bodyOf(req); if (body.repo === 'casey/private') return send(res, 404, { error: 'GitHub has no public package.json at casey/private.' }); const id = `project${++counter}`; live.set(id, { id, at: Date.now(), title: body.repo ?? (body.sample ? 'Sample project' : 'Your package.json') }); return send(res, 202, { id }); }
    const proj = /^\/api\/projects\/([^/]+)$/.exec(p);
    if (proj) { const l = proj[1] === 'done' ? { id: 'done', at: 0, title: 'Sample project' } : live.get(proj[1]); return l ? send(res, 200, project(l)) : send(res, 404, { error: 'There is no project with this address.' }); }
    if (p.startsWith('/api/')) return send(res, 404, { error: 'Nothing here.' });
    const file = path.join(WEB, p === '/' ? 'index.html' : p);
    if (!file.startsWith(WEB)) return send(res, 404, 'Not found', 'text/plain');
    send(res, 200, await readFile(file), TYPES[path.extname(file).slice(1)] ?? 'application/octet-stream');
  } catch (error) { send(res, error.code === 'ENOENT' ? 404 : 500, { error: error.message }); }
}).listen(Number(process.env.PORT ?? 18282), '127.0.0.1', () => console.log(`http://127.0.0.1:${process.env.PORT ?? 18282}`));
