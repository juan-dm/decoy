// What happens once an answer is out: the report goes to Box and the behaviour into Pinecone.
// The list of what is left to do is in the store, so a restart, a nap or a service that is down only delays it.
import { checkName, checkReport, fileName, morningReport } from './report.js';

const MINUTE = 60_000;
const TRIES = 9; // the waits double, so the last one comes about four hours after the first

export function createAfter({ config, store, box, memory, now = Date.now, everyMs = MINUTE }) {
  let working = false;
  const services = { box, memory };
  const filedKey = (view) => `box:filed:${checkName(view)}`;
  const knownKey = (view) => `memory:known:${view.name}@${view.to}`;
  const today = () => new Date(now()).toISOString().slice(0, 10);

  async function fileCheck(view) {
    const name = checkName(view);
    await box.file('checks', [
      { name: `${name}.md`, text: checkReport(view, config.publicUrl), type: 'text/markdown' },
      { name: `${name}.recording.json`, text: JSON.stringify(view.runs, null, 1), type: 'application/json' },
    ]);
    store.set(filedKey(view), new Date(now()).toISOString());
  }
  const fileMorning = (report) => box.file('mornings', [
    { name: `${fileName(`${report.at.slice(0, 10)} ${report.project}`)}.md`, text: morningReport(report, config.publicUrl), type: 'text/markdown' },
  ]);

  async function perform({ service, data }) {
    if (data.morning) return fileMorning(data.morning);
    const view = store.getCheck(data.id);
    if (!view?.verdict) return; // cleared in the meantime
    if (service === 'box') return fileCheck(view);
    await memory.remember(view);
    store.set(knownKey(view), true);
  }

  /** One at a time, never in the way of a check. */
  async function work() {
    if (working) return;
    working = true;
    try {
      for (;;) {
        const job = store.nextTodo(Object.keys(services).filter((s) => services[s].enabled()));
        if (!job) break;
        if (job.service === 'box' && !job.data.morning && !store.reserve('reports', config.dailyReports)) {
          store.putOff(job, now() + 60 * MINUTE, job.tries);
          continue;
        }
        try {
          await perform(job);
          store.finishTodo(job);
        } catch (err) {
          console.error(`[after] ${job.service}: ${err.message}`);
          if (job.tries + 1 >= TRIES) store.finishTodo(job);
          else store.putOff(job, now() + MINUTE * 2 ** job.tries, job.tries + 1);
        }
      }
    } finally {
      working = false;
    }
  }
  const start = () => { work().catch((err) => console.error(`[after] ${err.stack ?? err}`)); };
  const timer = setInterval(start, everyMs);
  timer.unref();

  return {
    busy: () => working,
    /** Goes on with what is left. Called when a service has been found. */
    start,

    /** Only for checks on the public list. What the hook or a project asks about is nobody else's business. */
    check(view) {
      const key = checkName(view);
      if (!view.staged && !store.get(knownKey(view))) store.addTodo('memory', key, { id: view.id });
      if (store.get(filedKey(view))?.slice(0, 10) !== today()) store.addTodo('box', key, { id: view.id });
      start();
    },
    morning(report) {
      store.addTodo('box', `morning ${report.at.slice(0, 10)} ${report.project}`, { morning: report });
      start();
    },
    /** When the report of this check was put in Box, or null. */
    filed: (view) => store.get(filedKey(view)) ?? null,
    close: () => clearInterval(timer),
  };
}
