import { resolve } from 'node:path';

const int = (value, fallback, min = 0) => {
  const n = Number(value);
  return value !== undefined && value !== '' && Number.isInteger(n) && n >= min ? n : fallback;
};
const oneOf = (value, allowed) => (allowed.includes(value) ? value : allowed[0]);
const zone = (value) => {
  try {
    return new Intl.DateTimeFormat('en-GB', { timeZone: value || 'UTC' }).resolvedOptions().timeZone;
  } catch {
    return 'UTC';
  }
};
const url = (value) => (value ?? '').trim().replace(/\/+$/, '');
// This one is written into a page and a script, so only a plain address will do.
const address = (value) => (/^https?:\/\/[A-Za-z0-9.-]+(:\d+)?$/.test(url(value)) ? url(value) : '');
const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;

export function loadConfig(env = process.env) {
  return {
    port: int(env.PORT, 8080),
    host: env.HOST || '127.0.0.1',
    dataDir: resolve(env.DATA_DIR || '.data'),
    bench: oneOf(env.BENCH, ['local', 'sprite']),
    benchUrl: url(env.BENCH_URL) || (env.BENCH === 'sprite' ? `http://bench--${env.DECOY_SPRITE || 'casey'}.sprite.internal` : 'http://127.0.0.1:19000'),
    benchKey: env.BENCH_KEY || '',
    sprite: env.DECOY_SPRITE || 'casey',
    checkpoint: env.DECOY_CHECKPOINT || '',
    ownerProjects: (env.OWNER_PROJECTS || '').split(',').map((s) => s.trim()).filter((s) => REPO.test(s)),
    // The page never names the owner's repositories unless they ask for it.
    showProjects: env.SHOW_PROJECTS === '1',
    // Without its own key the morning call uses the bench's: the deployment keeps one secret file.
    morningKey: env.MORNING_KEY || env.BENCH_KEY || '',
    morningHour: /^([01]?\d|2[0-3])$/.test(env.MORNING_HOUR ?? '') ? Number(env.MORNING_HOUR) : null,
    morningZone: zone(env.MORNING_TZ),
    publicUrl: address(env.PUBLIC_URL),
    githubBaseUrl: url(env.GITHUB_BASE_URL),
    boxBaseUrl: url(env.BOX_BASE_URL),
    pineconeBaseUrl: url(env.PINECONE_BASE_URL),
    dailyRuns: int(env.DAILY_RUNS, 400),
    keptRuns: Math.min(40, Math.floor(int(env.DAILY_RUNS, 400) / 5)),
    dailyDemos: int(env.DAILY_DEMOS, 120),
    runsPerDay: int(env.RUNS_PER_VISITOR, 60),
    dailyReports: int(env.DAILY_REPORTS, 100),
    dailySearches: int(env.DAILY_SEARCHES, 2000),
    modelBaseUrl: url(env.MODEL_BASE_URL),
    modelName: env.MODEL_NAME || '@cf/google/gemma-4-26b-a4b-it',
    // Which Cloudflare account the model runs in. An identifier, not a key.
    modelAccount: /^[0-9a-f]{32}$/.test(env.CLOUDFLARE_ACCOUNT_ID ?? '') ? env.CLOUDFLARE_ACCOUNT_ID : '',
    modelDailyCalls: int(env.MODEL_DAILY_CALLS, 1000),
    // Not read from the environment; tests shorten them.
    modelTimeoutMs: 5000,
    modelRestMs: 60_000,
    // The bench allows two minutes to fetch and a minute for each of three acts.
    runTimeoutMs: 330_000,
    retryDelayMs: 1000,
    backInMs: 90_000,
    queueMax: 40,
    demoFreshMs: 180_000,
    checksPerHour: 30,
    projectsPerHour: 6,
    asksPerHour: 25,
    othersPerHour: 200,
    verdictWaitMs: 50_000,
  };
}
