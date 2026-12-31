// The only door into the decoy machine. Needs root, because sealing a run does. Takes package names, never files or commands.
import http from 'node:http';
import { randomUUID, timingSafeEqual } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { NAME, STAGED, VERSION, runPackage } from './run.js';

// From a file on the Sprite, so the key never shows up in a list of processes.
const KEY = process.env.BENCH_KEY || (process.env.BENCH_KEY_FILE ? readFileSync(process.env.BENCH_KEY_FILE, 'utf8').trim() : '');
const PORT = Number(process.env.BENCH_PORT || 9000);
const boot = randomUUID();
const NPM_HOME = [process.env.NPM_HOME, join(dirname(process.execPath), '../lib/node_modules/npm'), '/usr/lib/node_modules/npm', '/usr/local/lib/node_modules/npm'].find((p) => p && existsSync(join(p, 'package.json')));
if (!KEY || !NPM_HOME) throw new Error('Needs BENCH_KEY and an npm next to this Node.');
if (process.getuid() !== 0) throw new Error('Needs root.');

const allowed = (given = '') => { const a = Buffer.from(String(given)), b = Buffer.from(KEY); return a.length === b.length && timingSafeEqual(a, b); };
const answer = (res, status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
let busy = false;

http.createServer(async (req, res) => {
  if (!allowed(req.headers['x-bench-key'])) return answer(res, 401, { error: 'Wrong key.' });
  if (req.method === 'GET' && req.url === '/ping') return answer(res, 200, { ok: true, boot, busy });
  if (req.method !== 'POST' || req.url !== '/run') return answer(res, 404, { error: 'No such door.' });
  let text = '';
  for await (const chunk of req) if ((text += chunk).length > 2000) return answer(res, 413, { error: 'Too big.' });
  let job;
  try { job = JSON.parse(text); } catch { return answer(res, 400, { error: 'Not JSON.' }); }
  const { name, version = '', ci = false } = job ?? {};
  if (typeof name !== 'string' || name.length > 214 || !NAME.test(name) || typeof version !== 'string' || (version && !VERSION.test(version))) return answer(res, 400, { error: 'Not a package name.' });
  const staged = Object.hasOwn(STAGED, name);
  if (staged && !STAGED[name].includes(version)) return answer(res, 404, { error: 'No such version.' });
  if (busy) return answer(res, 409, { error: 'Busy.' });
  busy = true;
  const stop = new AbortController();
  res.on('close', () => stop.abort());
  res.writeHead(200, { 'content-type': 'application/x-ndjson' });
  const emit = (entry) => res.write(`${JSON.stringify(entry)}\n`);
  try {
    await runPackage({ name, version, staged, ci: ci === true }, emit, { npmHome: NPM_HOME, signal: stop.signal });
  } catch (err) {
    console.error(`[run] ${name}@${version}: ${err.message} ${err.detail ?? ''}`);
    emit({ type: 'failed', missing: !!err.missing, why: err.missing !== undefined || err.detail ? err.message : 'The run broke.' });
  } finally { busy = false; res.end(); }
}).listen(PORT, process.env.BENCH_HOST || '127.0.0.1', () => console.log(`bench on ${PORT}, npm at ${NPM_HOME}`));
