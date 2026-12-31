// What happens once an answer is out: the report goes to Box and the behaviour into Pinecone.
// One at a time, never in the way of a check, and a service that is down costs nothing but a line in the log.
import { checkName, checkReport, fileName, morningReport } from './report.js';

const LINE_MAX = 60;

export function createAfter({ config, store, box, memory }) {
  const line = [];
  let working = false;

  async function work() {
    working = true;
    while (line.length) {
      const { what, job, again = true } = line.shift();
      try {
        await job();
      } catch (err) {
        console.error(`[after] ${what}: ${err.message}`);
        // A service that just woke up is often slow once. The second try waits behind everything else.
        if (again) line.push({ what, job, again: false });
      }
    }
    working = false;
  }
  const add = (what, job) => {
    if (line.length >= LINE_MAX) return;
    line.push({ what, job });
    if (!working) work();
  };
  const filedKey = (view) => `box:filed:${checkName(view)}`;

  async function fileCheck(view) {
    const name = checkName(view);
    await box.file('checks', [
      { name: `${name}.md`, text: checkReport(view, config.publicUrl), type: 'text/markdown' },
      { name: `${name}.recording.json`, text: JSON.stringify(view.runs, null, 1), type: 'application/json' },
    ]);
    store.set(filedKey(view), new Date().toISOString());
  }

  return {
    busy: () => working,

    /** Only for checks on the public list. What the hook or a project asks about is nobody else's business. */
    check(view) {
      const name = checkName(view);
      if (memory.enabled() && store.reserve(`remember:${name}`, 1)) add('memory', () => memory.remember(view));
      if (box.enabled() && store.reserve(`file:${name}`, 1) && store.reserve('reports', config.dailyReports)) {
        add('box', () => fileCheck(view));
      }
    },
    /** A service connected later than the first checks gets the public ones it missed, once. */
    catchUp() {
      const due = (service) => service.enabled() && !store.get(`caughtup:${service.name}`);
      const services = [memory, box].filter(due);
      if (!services.length) return;
      // Oldest first, so the newest are also the newest in Box.
      for (const { view } of store.recent(200).reverse()) {
        if (services.includes(memory)) line.push({ what: 'memory', job: () => memory.remember(view) });
        if (services.includes(box) && !this.filed(view)) line.push({ what: 'box', job: () => fileCheck(view) });
      }
      // Noted last, so a restart halfway starts over. What is there already is left alone or replaced by the same.
      line.push({ what: 'catching up', job: async () => { for (const s of services) store.set(`caughtup:${s.name}`, true); } });
      if (!working) work();
    },
    morning(report) {
      if (box.enabled()) add('box', () => box.file('mornings', [{ name: `${fileName(`${report.at.slice(0, 10)} ${report.project}`)}.md`, text: morningReport(report, config.publicUrl), type: 'text/markdown' }]));
    },
    /** When the report of this check was put in Box, or null. */
    filed: (view) => store.get(filedKey(view)) ?? null,
  };
}
