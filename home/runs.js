// One queue, one run at a time, and a memory: a version that has been tried is never tried again.
import { factsOf } from './facts.js';
import { BenchError } from './bench.js';
import { isStaged } from './registry.js';
import { HttpError } from './http.js';

export const MAX_EVENTS = 300;
const MAX_HELD = 20_000;
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/**
 * Cuts a long run down to `max` events without losing what the verdict rests on. The result keeps its order,
 * so the indexes in a fact point into the list that was actually judged.
 */
export function trimEvents(run, events, max = MAX_EVENTS) {
  if (events.length <= max) return events;
  const facts = factsOf({ ...run, events }); // worst first
  const keep = new Set();
  const take = (i) => { if (keep.size < max) keep.add(i); };
  facts.forEach((f) => take(f.at[0]));
  // Which keys were opened in which act decides what a later send means.
  const opened = new Set();
  events.forEach((e, i) => {
    if (e.kind !== 'bait' || opened.has(`${e.act}:${e.bait}`)) return;
    opened.add(`${e.act}:${e.bait}`);
    take(i);
  });
  facts.forEach((f) => f.at.slice(1).forEach(take));
  for (let i = 0; i < events.length && keep.size < max; i++) keep.add(i);
  return [...keep].sort((a, b) => a - b).map((i) => events[i]);
}

export function createRuns({ store, bench, config, now = Date.now }) {
  const pending = [];
  const inflight = new Map();
  let current = null;

  const keyOf = (name, version, ci) => `${name}@${version}${ci ? ' ci' : ''}`;
  const room = (n = 1) => pending.length + n <= config.queueMax;
  // The staged package is the demo, so visitors get a real run and not a recording. With no room, the last one will do.
  const stale = (name, version, ci) => isStaged(name) && now() - store.runAt(name, version, ci) > config.demoFreshMs && room(3);
  const remembered = (name, version, ci) => (stale(name, version, ci) ? undefined : store.getRun(name, version, ci));
  const known = (name, version, ci = false) => inflight.has(keyOf(name, version, ci)) || !!remembered(name, version, ci);

  const blank = (name, version, ci) => ({ name, version, description: '', packages: 0, ...(ci && { as: 'ci' }), state: 'fetching', cached: false, ms: 0, baits: [], events: [] });

  async function perform(job) {
    const { view, name, version, ci } = job;
    const events = [];
    Object.assign(view, blank(name, version, ci));
    await bench.run({ name, version, ...(ci && { ci: true }) }, (line) => {
      const { type, ...rest } = line;
      if (type === 'fetched') Object.assign(view, { description: String(rest.description ?? ''), packages: rest.packages, state: 'running' });
      else if (type === 'planted') view.baits = rest.baits ?? [];
      else if (type === 'event' && events.length < MAX_HELD) {
        events.push(rest);
        if (view.events.length < MAX_EVENTS) view.events.push(rest);
      } else if (type === 'done') view.ms = rest.ms;
    });
    if (events.length >= MAX_HELD) events.push({ kind: 'cut', act: events.at(-1).act, t: events.at(-1).t });
    view.events = trimEvents(view, events);
    view.state = 'done';
  }

  async function attempt(job) {
    const giveUpOnBusy = Date.now() + config.runTimeoutMs;
    for (let tries = 1; ; tries++) {
      try {
        return await perform(job);
      } catch (err) {
        // Someone else is using the machine. Waiting for it is not a failed try.
        if (err.busy && Date.now() < giveUpOnBusy) tries--;
        else if (err.missing || tries >= 2) throw err;
        await sleep(config.retryDelayMs);
      }
    }
  }

  async function pump() {
    if (current) return;
    current = pending.shift() ?? null;
    if (!current) return;
    const job = current;
    job.started = true;
    try {
      await attempt(job);
      store.saveRun(job.name, job.version, job.ci, job.view);
      inflight.delete(job.key);
      job.resolve(job.view);
    } catch (err) {
      if (!(err instanceof BenchError)) console.error(`[runs] ${job.key}: ${err.stack ?? err}`);
      inflight.delete(job.key);
      const last = job.staged && store.getRun(job.name, job.version, job.ci);
      if (last) {
        job.resolve(Object.assign(job.view, last, { cached: true }));
      } else {
        job.view.state = 'failed';
        job.reject(err instanceof BenchError ? err : new BenchError('The run broke.'));
      }
    }
    // The answer is already out. The next run waits until the machine is clean again.
    await bench.rollback().catch((err) => console.error(`[runs] ${err.message}`));
    current = null;
    pump();
  }

  /**
   * A job for name@version: remembered, already in line, or new.
   * @returns {{view:object, started:boolean, promise:Promise<object>}}
   */
  function get(name, version, { ci = false, front = false, share = 'visitor', allow = () => true } = {}) {
    const key = keyOf(name, version, ci);
    const running = inflight.get(key);
    if (running) return running;
    const old = (run) => {
      const view = { ...run, cached: true };
      return { view, started: true, promise: Promise.resolve(view) };
    };
    const saved = remembered(name, version, ci);
    if (saved) return old(saved);
    if (!room()) throw new HttpError(503, 'The line is full right now. Try again in a few minutes.');
    // The demo has its own small budget, or pressing its button all day would leave nothing for anyone's packages.
    const last = isStaged(name) && store.getRun(name, version, ci);
    if (last && !store.reserve('demo', config.dailyDemos)) return old(last);
    if (!last && share === 'visitor' && !allow()) throw new HttpError(429, "You've had your share of new runs for today. Packages Decoy already knows still work.");
    // What is kept back is for the morning run and for a second try a check turns out to need.
    if (!last && !store.reserve('runs', config.dailyRuns - (share === 'visitor' ? config.keptRuns : 0))) {
      throw new HttpError(429, 'Decoy has done all the new runs it can today. Packages it already knows still work.');
    }
    const job = { key, name, version, ci, staged: isStaged(name), view: blank(name, version, ci), started: false };
    job.promise = new Promise((resolve, reject) => Object.assign(job, { resolve, reject }));
    job.promise.catch(() => {});
    inflight.set(key, job);
    if (front) pending.unshift(job); else pending.push(job);
    pump();
    return job;
  }

  /** Jobs that will run before this one. */
  const aheadOf = (job) => {
    const i = pending.indexOf(job);
    return i < 0 ? 0 : i + (current ? 1 : 0);
  };

  return { get, known, room, aheadOf, busy: () => !!current || pending.length > 0 };
}
