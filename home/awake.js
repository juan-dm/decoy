// A Sprite sleeps after 30 quiet seconds, which would stop a queue of runs halfway.
const LEASE_MS = 120_000;
const RENEW_MS = 60_000;

/** While `busy()`, holds this Sprite awake and keeps touching the bench. Short leases, so a crash costs two minutes at most. */
export function stayAwake({ busy, run, touch, everyMs = 10_000 }) {
  let renewAt = 0;
  const tick = () => {
    if (!busy()) return;
    Promise.resolve(touch()).catch(() => {}); // a bench that is down is reported by the run itself
    if (Date.now() < renewAt) return;
    renewAt = Date.now() + RENEW_MS;
    run(['keep-awake', '--for', `${LEASE_MS / 1000}s`]).catch((err) => {
      renewAt = 0;
      console.error(`[awake] ${err.message}`);
    });
  };
  const timer = setInterval(tick, everyMs);
  timer.unref();
  tick();
  return () => clearInterval(timer);
}
