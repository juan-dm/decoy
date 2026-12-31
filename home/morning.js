// The morning look at the owner's own projects. The only file that reads a repository through the GitHub connector,
// and only for names in OWNER_PROJECTS. As a script it asks the running server to do it.
import { request } from 'node:http';
import { parseFiles, planProject, runItems, REPO } from './projects.js';

export const TITLE = 'Decoy: updates to look at';
const MARKER = '<!-- decoy-morning -->';
const MAX_FILE = 3 * 1024 * 1024;
const OURS = new Set(['OWNER', 'MEMBER', 'COLLABORATOR']);

/** Package text in a code span: GitHub makes no mention, link or issue reference inside one. */
export const code = (text) => {
  const plain = String(text ?? '').replace(/[`\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069]+/g, ' ').slice(0, 300).trim();
  return plain ? `\`${plain}\`` : '`?`';
};

/** Something this update does that the old version didn't, or a script nobody approved that must not run. */
export function isNews(item, check) {
  if (item.level !== 'ask' && item.level !== 'stop') return false;
  if (item.why === 'script' || !item.from) return item.level === 'stop';
  return check.verdict.changes.some((c) => c.sign === '+' && c.level !== 'info');
}

export function issueBody(changed, publicUrl) {
  const lines = [MARKER, 'Decoy installed these on its own computer, with fake keys, before they reached yours.', ''];
  for (const { item, check } of changed) {
    lines.push(`### ${code(item.name)} ${item.from ? `${code(item.from)} → ` : ''}${code(item.to)}`);
    lines.push(item.level === 'stop' ? '**Don\'t take it.**' : '**Look first.**', '');
    for (const reason of check.verdict.reasons.slice(0, 5)) lines.push(`- ${code(reason.text)}`);
    if (publicUrl) lines.push('', `[The evidence](${publicUrl}/?check=${encodeURIComponent(check.id)})`);
    lines.push('');
  }
  lines.push('This is what happened in these runs. A package can still behave differently another day.');
  return lines.join('\n');
}

export function createMorning({ config, store, checks, registry, fetch = globalThis.fetch, now = Date.now }) {
  let running = null;

  async function github(method, path, { body, raw = false } = {}) {
    const res = await fetch(`${config.githubBaseUrl}${path}`, {
      method, redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json', ...(body && { 'content-type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`GitHub returned ${res.status}`);
    const text = await res.text();
    if (text.length > MAX_FILE) throw new Error('that file is too big');
    return raw ? text : JSON.parse(text);
  }

  async function openIssue(repo) {
    const number = store.get(`morning:issue:${repo}`)?.number;
    if (number) {
      const issue = await github('GET', `/repos/${repo}/issues/${number}`);
      if (issue?.state === 'open') return issue;
    }
    // If the memory was lost, don't open a second one. A stranger's look-alike is not ours to edit.
    const open = await github('GET', `/repos/${repo}/issues?state=open&per_page=100`) ?? [];
    return open.find((i) => i.title === TITLE && !i.pull_request && OURS.has(i.author_association) && i.body?.startsWith(MARKER)) ?? null;
  }

  async function report(repo, changed) {
    const signature = changed.map(({ item }) => `${item.name}@${item.to}:${item.level}`).sort().join(' ');
    const saved = store.get(`morning:issue:${repo}`);
    const body = issueBody(changed, config.publicUrl);
    const open = await openIssue(repo);
    let number = open?.number;
    if (open) {
      if (open.body !== body) await github('PATCH', `/repos/${repo}/issues/${number}`, { body: { body } });
    } else {
      if (saved?.signature === signature) return; // the owner closed it and nothing has changed since
      number = (await github('POST', `/repos/${repo}/issues`, { body: { title: TITLE, body } }))?.number;
      if (!number) throw new Error("GitHub didn't take the issue");
    }
    store.set(`morning:issue:${repo}`, { number, signature });
  }

  async function project(repo) {
    const file = (path) => github('GET', `/repos/${repo}/contents/${path}`, { raw: true });
    // The mornings are on a page anyone may open, so a private repository's are kept but never listed there.
    const hidden = (await github('GET', `/repos/${repo}`))?.private !== false;
    const pkgText = await file('package.json');
    if (pkgText === null) throw new Error('no package.json');
    const { pkg, lock } = parseFiles(pkgText, await file('package-lock.json'));
    const items = (await planProject({ pkg, lock }, registry)).items.map((item) => ({ ...item, checkId: null, state: 'waiting' }));
    await runItems(items, checks, { listed: false });
    const changed = items.map((item) => ({ item, check: item.checkId && checks.get(item.checkId) }))
      .filter(({ item, check }) => check?.verdict && isNews(item, check));
    store.saveMorning({
      at: new Date(now()).toISOString(), project: repo, ...(hidden && { hidden }), tried: items.filter((i) => i.state === 'done').length,
      changed: changed.map(({ item, check }) => ({ name: item.name, from: item.from, to: item.to, level: item.level, headline: check.verdict.headline, checkId: check.id })),
    });
    if (changed.length) await report(repo, changed);
    // A check that failed found nothing, which is not the same as nothing new.
    const failed = items.filter((i) => i.state === 'failed').length;
    return { project: repo, changed: changed.length, ...(failed && { error: `${failed} of ${items.length} couldn't be tried` }) };
  }

  async function all() {
    const repos = config.ownerProjects.filter((r) => REPO.test(r));
    if (repos.length && !config.githubBaseUrl) return { ok: false, error: 'No GitHub connector, so nothing was read.', projects: [] };
    const projects = [];
    for (const repo of repos) {
      try {
        projects.push(await project(repo));
      } catch (err) {
        projects.push({ project: repo, changed: 0, error: err.message });
      }
    }
    for (const p of projects) console.log(`[morning] ${p.project}: ${p.error ?? `${p.changed} to look at`}`);
    return { ok: projects.every((p) => !p.error), ...(projects.some((p) => p.error) && { error: 'Some of it could not be checked.' }), projects };
  }

  return {
    busy: () => !!running,
    /** One at a time; a second call gets the run already going. */
    run: () => (running ??= all().finally(() => { running = null; })),
  };
}

// The answer comes when the run is over, so whatever woke this machine keeps it awake that long.
function main() {
  const port = process.env.PORT || 8080;
  const req = request({ host: '127.0.0.1', port, path: '/api/mornings', method: 'POST', headers: { 'x-morning-key': process.env.MORNING_KEY || process.env.BENCH_KEY || '' } }, (res) => {
    let text = '';
    res.on('data', (d) => { text += d; });
    res.on('end', () => {
      console.log(res.statusCode, text);
      if (res.statusCode !== 200) process.exitCode = 1;
    });
  });
  req.on('error', (err) => { console.error(err.message); process.exitCode = 1; });
  req.end();
}

if (import.meta.main) main();
