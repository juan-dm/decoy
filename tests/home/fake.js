// A bench that replays recorded runs, a registry that knows a few packages, and nothing that touches the network.
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { loadConfig } from '../../home/config.js';
import { createStore } from '../../home/store.js';
import { createApp } from '../../home/server.js';
import { createBench } from '../../home/bench.js';

export const sample = (name) => readFileSync(new URL(`../../samples/${name}.ndjson`, import.meta.url), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));

const slug = (name) => name.replace(/[@/]/g, '_');

/** A recorded run if there is one, otherwise a package that does nothing when installed. */
function recording({ name, version }) {
  const file = [`${slug(name)}_${version}`, slug(name)].find((f) => existsSync(new URL(`../../samples/${f}.ndjson`, import.meta.url)));
  const lines = file ? sample(file) : [{ type: 'fetched', name, version, description: '', packages: 1, ms: 1 }, { type: 'planted', baits: [] }, { type: 'done', ms: 1, acts: ['load'], scripts: 0 }];
  return lines.map((l) => (l.type === 'fetched' ? { ...l, version } : l));
}

export async function fakeBench({ lineDelayMs = 0, script } = {}) {
  const bench = { jobs: [], boot: 'boot-1', key: 'test-key' };
  const server = http.createServer(async (req, res) => {
    if (req.headers['x-bench-key'] !== bench.key) return res.writeHead(401).end();
    if (req.url === '/ping') return res.end(JSON.stringify({ ok: true, boot: bench.boot, busy: false }));
    let body = '';
    for await (const chunk of req) body += chunk;
    const job = JSON.parse(body);
    bench.jobs.push(job);
    const answer = script?.(job, bench.jobs.length) ?? { lines: recording(job) };
    if (answer.status) return res.writeHead(answer.status).end('{}');
    res.writeHead(200, { 'content-type': 'application/x-ndjson' });
    for (const line of answer.lines) {
      if (lineDelayMs) await new Promise((done) => setTimeout(done, lineDelayMs));
      // Cut lines in half, as a network does.
      const text = `${JSON.stringify(line)}\n`;
      res.write(text.slice(0, 7));
      res.write(text.slice(7));
    }
    res.end();
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  bench.url = `http://127.0.0.1:${server.address().port}`;
  bench.close = () => new Promise((done) => { server.close(done); server.closeAllConnections(); });
  return bench;
}

export const PACKAGES = {
  esbuild: ['0.27.2', '0.27.7', '0.28.2'],
  chalk: ['5.3.0', '5.6.2'],
  'core-js': ['3.38.0', '3.52.0'],
  express: ['5.1.0', '5.3.0'],
  puppeteer: ['26.2.0', '26.3.0'],
  sharp: ['0.34.2', '0.34.5', '0.35.6'],
  lodash: ['4.17.20', '4.17.21'],
};

/** Stands in for the whole internet. Every address asked for is written down. */
export function fakeInternet({ packages = PACKAGES, files = {}, model, github, services = {} } = {}) {
  const calls = [];
  const fetch = async (url, options = {}) => {
    const address = String(url);
    calls.push({ url: address, method: options.method ?? 'GET', headers: options.headers ?? {}, body: options.body });
    if (address.startsWith('https://registry.npmjs.org/')) {
      const name = decodeURIComponent(address.slice('https://registry.npmjs.org/'.length));
      if (!Object.hasOwn(packages, name)) return new Response('{}', { status: 404 });
      const versions = packages[name];
      return Response.json({ 'dist-tags': { latest: versions.at(-1) }, versions: Object.fromEntries(versions.map((v) => [v, {}])) });
    }
    if (address.startsWith('https://raw.githubusercontent.com/')) {
      const path = address.slice('https://raw.githubusercontent.com/'.length);
      return path in files ? new Response(files[path]) : new Response('', { status: 404 });
    }
    if (model && address.startsWith('http://model.test/')) {
      return Response.json({ success: true, result: { choices: [{ message: { role: 'assistant', content: model(JSON.parse(options.body)) } }] } });
    }
    const service = Object.keys(services).find((s) => address.startsWith(`http://${s}.test/`));
    if (service) return services[service](address.slice(`http://${service}.test`.length), options);
    if (github && address.startsWith('http://github.test/')) return github(address.slice('http://github.test'.length), options);
    throw new Error(`unexpected address ${address}`);
  };
  return { fetch, calls };
}

export async function startApp({ env = {}, config: over = {}, bench, internet = fakeInternet(), store, run, ...rest } = {}) {
  const fake = bench ?? await fakeBench();
  const config = Object.assign(loadConfig({ BENCH_URL: fake.url, BENCH_KEY: fake.key, ...env }), { retryDelayMs: 20, modelTimeoutMs: 500, runTimeoutMs: 3000 }, over);
  store ??= createStore({ dataDir: ':memory:' });
  const app = createApp({ config, store, bench: createBench(config, { run }), fetch: internet.fetch, run, ...rest });
  const { port } = await app.listen(0, '127.0.0.1');
  const base = `http://127.0.0.1:${port}`;

  const call = async (method, path, body, headers = {}) => {
    const res = await fetch(base + path, {
      method, headers: { ...(body !== undefined && { 'content-type': 'application/json' }), ...headers },
      body: body === undefined ? undefined : typeof body === 'string' ? body : JSON.stringify(body),
    });
    const text = await res.text();
    let data;
    try { data = JSON.parse(text); } catch { data = text; }
    return { status: res.status, data, headers: res.headers };
  };

  const wait = async (path, seen = () => {}) => {
    const deadline = Date.now() + 8000;
    for (;;) {
      const { data } = await call('GET', path);
      seen(data);
      if (data.state === 'done' || data.state === 'failed') return data;
      if (Date.now() > deadline) throw new Error(`still ${data.state}: ${path}`);
      await new Promise((done) => setTimeout(done, 15));
    }
  };

  const check = async (body, seen) => {
    const { status, data } = await call('POST', '/api/checks', body);
    if (status !== 202) return { status, ...data };
    return wait(`/api/checks/${data.id}`, seen);
  };

  return { app, base, bench: fake, internet, store, config, call, wait, check, close: async () => { await app.close(); if (!bench) await fake.close(); } };
}

export const UPDATE = { name: 'tiny-invoice', from: '1.4.2', to: '1.4.3' };
