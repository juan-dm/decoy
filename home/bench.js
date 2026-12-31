// Runs one job on the decoy machine and streams back what happens. On Sprites, rolls the machine back afterwards.
import { request } from 'node:http';
import { spriteEnv } from './sprite-env.js';

const MAX_BYTES = 8 * 1024 * 1024;
const MAX_LINE = 256 * 1024;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** `missing` means npm has no such thing, so there is no point trying again. */
export class BenchError extends Error {
  constructor(message, { missing = false, busy = false } = {}) { super(message); this.missing = missing; this.busy = busy; }
}

const unreachable = () => new BenchError("Decoy's test computer isn't answering. Try again in a minute.");
const broke = () => new BenchError('The run broke off before it finished, so Decoy has nothing to say about it.');

export function createBench(config, { run = spriteEnv } = {}) {
  const sprite = config.bench === 'sprite';
  if (sprite && !config.checkpoint) throw new Error('BENCH=sprite needs DECOY_CHECKPOINT and BENCH_KEY.');
  const base = new URL(config.benchUrl);

  // No connection pooling: pooled sockets fail after the machine is restored.
  const options = (path, method) => ({ host: base.hostname, port: base.port || 80, path, method, agent: false, headers: { 'x-bench-key': config.benchKey } });

  function ping(timeoutMs = 3000) {
    return new Promise((done) => {
      const req = request(options('/ping', 'GET'), (res) => {
        let text = '';
        res.on('data', (d) => { if ((text += d).length > 2000) req.destroy(); });
        res.on('end', () => {
          try { done(res.statusCode === 200 ? JSON.parse(text) : null); } catch { done(null); }
        });
        res.on('error', () => done(null));
      });
      const timer = setTimeout(() => req.destroy(), timeoutMs);
      req.on('close', () => { clearTimeout(timer); done(null); });
      req.on('error', () => done(null));
      req.end();
    });
  }

  /** Resolves once a `done` line arrives. Anything short of that is an error, never a quiet run. */
  function attempt(job, onLine) {
    return new Promise((resolve, reject) => {
      const payload = JSON.stringify(job);
      let settled = false;
      const finish = (err) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        req.destroy();
        if (err) reject(err); else resolve();
      };
      const opts = options('/run', 'POST');
      Object.assign(opts.headers, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(payload) });
      const req = request(opts, (res) => {
        if (res.statusCode === 409) return finish(new BenchError("Decoy's test computer is busy.", { busy: true }));
        if (res.statusCode !== 200) return finish(unreachable());
        let rest = '', size = 0;
        const take = (line) => {
          if (settled || !line) return;
          let entry;
          try { entry = JSON.parse(line); } catch { return finish(broke()); }
          if (entry.type === 'failed') return finish(new BenchError(String(entry.why || 'The run broke.').slice(0, 300), { missing: entry.missing === true }));
          onLine(entry);
          if (entry.type === 'done') finish();
        };
        res.setEncoding('utf8');
        res.on('data', (chunk) => {
          size += chunk.length;
          if (size > MAX_BYTES) return finish(broke());
          const lines = (rest + chunk).split('\n');
          rest = lines.pop();
          if (rest.length > MAX_LINE) return finish(broke());
          lines.forEach(take);
        });
        res.on('end', () => { take(rest); finish(broke()); });
        res.on('error', () => finish(broke()));
      });
      // Whole-run limit only: the stream is quiet for long stretches while a package runs.
      const timer = setTimeout(() => finish(broke()), config.runTimeoutMs);
      req.on('error', () => finish(unreachable()));
      req.end(payload);
    });
  }

  let oldBoot;
  // After a restart we don't know what ran on it last, so a Sprite starts out as used.
  let dirty = sprite;

  async function restore() {
    const before = oldBoot;
    await run(['sprite', 'restore', config.sprite, config.checkpoint], 60_000);
    const deadline = Date.now() + config.backInMs;
    while (Date.now() < deadline) {
      const boot = (await ping(5000))?.boot;
      if (boot && boot !== before) {
        oldBoot = boot;
        // Without an old id, an answer doesn't prove this is the restored one. The next try has one.
        if (!before) throw new Error('could not tell whether the restore happened');
        dirty = false;
        return;
      }
      await sleep(200);
    }
    throw new Error('the test computer did not come back in time');
  }

  async function rollback() {
    if (!sprite || !dirty) return;
    oldBoot ??= (await ping(10_000))?.boot;
    try {
      await restore();
    } catch (err) {
      console.error(`[bench] restore: ${err.message}`);
      throw new BenchError("Decoy couldn't reset its test computer, so it won't run anything on it yet.");
    }
  }

  return {
    ping,
    /** Makes sure the machine is clean. Nothing runs on a machine a package has already touched. */
    rollback,
    async run(job, onLine) {
      await rollback();
      if (sprite) {
        oldBoot = (await ping(60_000))?.boot;
        if (!oldBoot) throw unreachable();
        dirty = true;
      }
      return attempt(job, onLine);
    },
  };
}
