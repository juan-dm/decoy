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
      const { what, job } = line.shift();
      try {
        await job();
      } catch (err) {
        console.error(`[after] ${what}: ${err.message}`);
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

  return {
    busy: () => working,

    /** Only for checks on the public list. What the hook or a project asks about is nobody else's business. */
    check(view) {
      const name = checkName(view);
      if (memory.enabled() && store.reserve(`remember:${name}`, 1)) add('memory', () => memory.remember(view));
      if (box.enabled() && store.reserve(`file:${name}`, 1) && store.reserve('reports', config.dailyReports)) {
        add('box', async () => {
          await box.file('checks', [
            { name: `${name}.md`, text: checkReport(view, config.publicUrl), type: 'text/markdown' },
            { name: `${name}.recording.json`, text: JSON.stringify(view.runs, null, 1), type: 'application/json' },
          ]);
          store.set(filedKey(view), new Date().toISOString());
        });
      }
    },
    morning(report) {
      if (box.enabled()) add('box', () => box.file('mornings', [{ name: `${fileName(`${report.at.slice(0, 10)} ${report.project}`)}.md`, text: morningReport(report, config.publicUrl), type: 'text/markdown' }]));
    },
    /** When the report of this check was put in Box, or null. */
    filed: (view) => store.get(filedKey(view)) ?? null,
  };
}
