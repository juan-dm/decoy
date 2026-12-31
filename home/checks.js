// One check: what would you get, what do you have, run both, judge, say it in plain words.
import { randomBytes } from 'node:crypto';
import { judge } from './rules.js';
import { BenchError } from './bench.js';
import { isStaged, validName } from './registry.js';
import { HttpError } from './http.js';
import { VERSION } from '../bench/run.js';

export const installScripts = (run) => [...new Set((run?.events ?? []).filter((e) => e.kind === 'script' && e.act === 'install').map((e) => e.pkg))];

// Names inside a run come out of packages, and these lines get pasted into a terminal.
const pasteable = (line) => /^npm (install|approve-scripts)( (--save-exact|(@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*(@[0-9A-Za-z][0-9A-Za-z.+-]*)?))+$/.test(line);

export function createChecks({ store, registry, runs, brain, onListed = () => {} }) {
  const live = new Map();
  const byKey = new Map(); // finished or not, so the same question gets the same answer

  function view(check) {
    const jobs = Object.entries(check.jobs);
    const started = jobs.filter(([, job]) => job.started);
    const state = check.state ?? (started.length ? 'running' : 'waiting');
    const ahead = state === 'waiting' && jobs.length ? Math.min(...jobs.map(([, job]) => runs.aheadOf(job))) : 0;
    return {
      id: check.id, name: check.name, staged: isStaged(check.name), state, ahead,
      ...(check.error && { error: check.error }),
      from: check.from, to: check.to,
      runs: Object.fromEntries(started.map(([side, job]) => [side, job.view])),
      ...(check.extraWhy && { extraWhy: check.extraWhy }),
      verdict: check.verdict ?? null,
    };
  }

  function settle(check, state, error) {
    check.state = state;
    if (error) check.error = error;
    store.saveCheck(check.key, view(check), check.listed);
    live.delete(check.id);
    if (state === 'failed' || check.missed) byKey.delete(check.key); // the next one to ask gets a full try
    check.finish(view(check));
    if (state === 'done' && check.listed) onListed(view(check));
  }

  async function work(check) {
    try {
      const [from, to] = await Promise.all([check.jobs.from?.promise, check.jobs.to.promise]);
      let extra = [];
      let verdict = judge({ to, from });
      const again = await brain.choose({ to, from, level: verdict.level });
      if (again) {
        try {
          check.jobs.extra = runs.get(check.name, check.to, { ci: true, front: true, share: 'extra' });
          check.extraWhy = again.why;
          extra = [await check.jobs.extra.promise];
          verdict = judge({ to, from, extra });
        } catch (err) {
          // The check still stands on the runs it has.
          // But a try that was called for and didn't happen is something the reader has to know.
          console.error(`[checks] extra run of ${check.name}@${check.to}: ${err.message}`);
          verdict = judge({ to, from, missed: true });
          check.missed = true;
          delete check.jobs.extra;
          delete check.extraWhy;
        }
      }
      // The staged package isn't on npm. Anyone could claim that name there, so nobody gets a line that installs it.
      verdict.commands = isStaged(check.name) ? [] : verdict.commands.filter((c) => pasteable(c.line));
      const { said, saidBy } = await brain.explain({ name: check.name, from: check.from, to: check.to, verdict, scripts: installScripts(to) });
      check.verdict = { ...verdict, said, saidBy };
      settle(check, 'done');
    } catch (err) {
      const plain = err instanceof BenchError || err instanceof HttpError;
      if (!plain) console.error(`[checks] ${check.name}: ${err.stack ?? err}`);
      settle(check, 'failed', plain ? err.message : 'Something went wrong with this check.');
    }
  }

  /** Puts the runs in line. Throws if there is no room, leaving the check as it was. */
  function start(check) {
    if (check.started || check.state) return;
    const sides = [...(check.from ? [['from', check.from]] : []), ['to', check.to]];
    const fresh = sides.filter(([, v]) => !runs.known(check.name, v, false)).length;
    if (fresh && !runs.room(fresh)) throw new HttpError(503, 'The line is full right now. Try again in a few minutes.');
    for (const [side, version] of sides) check.jobs[side] = runs.get(check.name, version, { share: check.owner ? 'owner' : 'visitor', allow: check.allow });
    check.started = true;
    work(check);
  }

  /**
   * @param listed false keeps it out of the public list of recent checks. Only a name typed on the start page is listed.
   * @param owner  true for the morning run, which has a part of the day's runs to itself
   * @param allow  asked before each new run; false means this visitor has had their share
   * @param hold   true makes the id without queueing anything yet; call `start` later
   */
  async function create({ name, to, from } = {}, { listed = true, hold = false, owner = false, allow } = {}) {
    if (!validName(name)) throw new HttpError(400, "That isn't a package name.");
    for (const v of [to, from]) {
      if (v !== undefined && v !== null && typeof v !== 'string') throw new HttpError(400, "That isn't a version.");
    }
    const toVersion = await registry.resolve(name, to || 'latest');
    let fromVersion = from ? await registry.resolve(name, from) : null;
    if (fromVersion === toVersion) fromVersion = null;
    if (![toVersion, fromVersion ?? '0'].every((v) => VERSION.test(v))) throw new HttpError(400, "That isn't a version.");
    const key = `${name} ${fromVersion ?? ''} ${toVersion}`;

    let made = false;
    let check = live.get(byKey.get(key));
    if (!check) {
      const saved = byKey.has(key) && runs.known(name, toVersion) && store.getCheck(byKey.get(key));
      if (saved) {
        if (listed) {
          store.saveCheck(key, saved, true);
          onListed(saved);
        }
        return { id: saved.id, start: () => {}, done: Promise.resolve(saved) };
      }
      check = { id: randomBytes(9).toString('base64url'), key, name, from: fromVersion, to: toVersion, listed, owner, allow, jobs: {} };
      made = true;
      check.done = new Promise((finish) => { check.finish = finish; });
      live.set(check.id, check);
      byKey.set(key, check.id);
    }
    check.listed ||= listed;
    const handle = {
      id: check.id,
      done: check.done,
      start: () => start(check),
      fail: (message) => { if (!check.state && !check.started) settle(check, 'failed', message); },
    };
    if (!hold) {
      try {
        start(check);
      } catch (err) {
        if (made) handle.fail(err.message); // someone else's check goes on waiting for its turn
        throw err;
      }
    }
    return handle;
  }

  return {
    create,
    get: (id) => (live.has(id) ? view(live.get(id)) : store.getCheck(id)),
    recent: () => store.recent().map(({ view: v, at }) => ({
      id: v.id, name: v.name, from: v.from, to: v.to, level: v.verdict.level, headline: v.verdict.headline,
      reason: v.verdict.reasons[0]?.text ?? '', at: new Date(at).toISOString(),
    })),
  };
}
