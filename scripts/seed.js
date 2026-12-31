// Fills Decoy's memory with packages people know, so a first visitor gets answers at once.
// Usage: node scripts/seed.js [http://127.0.0.1:8080]   Safe to run again: what it knows is not tried twice.
const base = process.argv[2] ?? 'http://127.0.0.1:8080';
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

// The last ones end up first in the public list, so the telling ones go last.
export const SEEDS = `
react next vue svelte vite typescript tailwindcss postcss eslint prettier jest vitest webpack turbo tsx nodemon
express fastify axios zod dotenv ws socket.io mongoose pg redis stripe openai ai @anthropic-ai/sdk
@supabase/supabase-js firebase @prisma/client prisma drizzle-orm better-sqlite3 sqlite3 electron playwright cypress
vercel wrangler firebase-tools @openai/codex @google/gemini-cli @anthropic-ai/claude-code ngrok nx core-js husky
chalk@5.3.0..5.6.2 lodash@4.17.20..4.17.21 esbuild@0.27.2..latest puppeteer@24.0.0..latest
bcrypt@5.1.1..6.0.0 sharp@0.32.6..0.33.5
`.trim().split(/\s+/).map((text) => {
  const [, name, from, to] = /^(@?[^@]+)(?:@(.+)\.\.(.+))?$/.exec(text);
  return { name, ...(from && { from, to }) };
});

async function call(path, body) {
  const res = await fetch(base + path, body && { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  return { status: res.status, ...await res.json() };
}

async function check(seed) {
  const { id, error } = await call('/api/checks', seed);
  if (!id) return { error };
  for (;;) {
    const view = await call(`/api/checks/${id}`);
    if (view.state === 'done' || view.state === 'failed') return view;
    await sleep(500);
  }
}

if (import.meta.main) {
  for (const seed of SEEDS) {
    const began = Date.now();
    const view = await check(seed).catch((err) => ({ error: err.message }));
    const seconds = ((Date.now() - began) / 1000).toFixed(1).padStart(5);
    console.log(`${seconds}s ${(view.verdict?.level ?? 'FAILED').padEnd(6)} ${seed.name} ${view.from ?? ''} ${view.to ?? ''} | ${view.verdict ? view.verdict.reasons.filter((r) => r.level !== 'info').map((r) => r.text).join(' ; ') : view.error}`);
    if (!view.verdict) process.exitCode = 1;
  }
}
