// A whole project: what is waiting to be updated, which install scripts nobody approved, and what to paste at the end.
// Nothing here can use the GitHub connector: strangers' repositories are read the way any stranger could read them.
import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { installScripts } from './checks.js';
import { semver, validName } from './registry.js';
import { HttpError } from './http.js';

export const MAX_ITEMS = 12;
const MAX_FILE = 3 * 1024 * 1024;
const MAX_DIRECT = 150;
const AT_ONCE = 3;
const MAX_PROJECTS = 200;
export const REPO = /^[A-Za-z0-9][A-Za-z0-9-]{0,38}\/(?!\.{1,2}$)[A-Za-z0-9._-]{1,100}$/;
const RANK = { stop: 0, ask: 1, none: 2, quiet: 3 };
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
const object = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});

function parse(text, what) {
  if (typeof text !== 'string') throw new HttpError(400, `Send ${what} as text.`);
  try {
    const data = JSON.parse(text.replace(/^\uFEFF/, ''));
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* falls through to the same sentence */ }
  throw new HttpError(400, `That ${what} isn't valid JSON.`);
}

export const parseFiles = (pkgText, lockText) => ({
  pkg: parse(pkgText, 'package.json'),
  lock: lockText ? parse(lockText, 'package-lock.json') : null,
});

/** `npm:other@^1` means another package under a local name. Git, file and URL dependencies are left alone. */
function spec(dep, range) {
  if (typeof range !== 'string') return null;
  const alias = /^npm:((?:@[^/@]+\/)?[^@]+)(?:@(.*))?$/.exec(range);
  const name = alias ? alias[1] : dep;
  const wanted = alias ? alias[2] ?? '*' : range;
  return validName(dep) && validName(name) && semver.validRange(wanted) !== null ? { dep, name, range: wanted || '*' } : null;
}

const fromNpm = (resolved) => resolved === undefined || /^https:\/\/registry\.(npmjs\.org|yarnpkg\.com)\//.test(resolved);
// The decoy machine runs Linux, so a Mac-only or Windows-only package has nothing to try.
function runsOn(list, ours) {
  if (!Array.isArray(list)) return true;
  const wanted = list.filter((x) => !String(x).startsWith('!'));
  return wanted.length ? ours.some((x) => wanted.includes(x)) : !ours.every((x) => list.includes(`!${x}`));
}

function covered(allow, name, version) {
  return Object.keys(object(allow)).some((key) => {
    const at = key.lastIndexOf('@');
    const bare = at > 0 ? key.slice(0, at) : key;
    const range = at > 0 ? key.slice(at + 1) : '';
    if (bare !== name) return false;
    return !range || range === '*' || range.split('||').some((v) => v.trim() === version);
  });
}

function lockedPackages(lock) {
  if (lock?.packages && typeof lock.packages === 'object') {
    return Object.entries(lock.packages).filter(([path, e]) => path.includes('node_modules/') && e && typeof e === 'object')
      .map(([path, e]) => ({ path, name: e.name ?? path.slice(path.lastIndexOf('node_modules/') + 13), ...e }));
  }
  // The old lockfile doesn't say which packages have install scripts, so only updates can be found.
  return Object.entries(object(lock?.dependencies)).map(([name, e]) => ({ path: `node_modules/${name}`, name, ...object(e) }));
}

/** What there is to try, scripts first. */
export async function planProject({ pkg, lock }, registry) {
  const all = lockedPackages(lock);
  const exact = (v) => typeof v === 'string' && !!semver.valid(v);
  const items = [];
  const seen = new Set();

  for (const e of all) {
    const id = `${e.name}@${e.version}`;
    if (!e.hasInstallScript || e.link || seen.has(id) || !validName(e.name) || !exact(e.version) || !fromNpm(e.resolved)) continue;
    if (!runsOn(e.os, ['linux']) || !runsOn(e.cpu, ['x64', 'arm64']) || covered(pkg.allowScripts, e.name, e.version)) continue;
    seen.add(id);
    items.push({ name: e.name, from: null, to: e.version, why: 'script' });
  }

  const deps = { ...object(pkg.devDependencies), ...object(pkg.optionalDependencies), ...object(pkg.dependencies) };
  const direct = Object.entries(deps).map(([d, r]) => spec(d, r)).filter(Boolean).slice(0, MAX_DIRECT);
  const byPath = new Map(all.map((e) => [e.path, e]));
  const updates = [];
  for (let i = 0; i < direct.length; i += 8) {
    updates.push(...await Promise.all(direct.slice(i, i + 8).map(async ({ dep, name, range }) => {
      const locked = byPath.get(`node_modules/${dep}`);
      if (lock && (!locked || locked.link || !exact(locked.version) || !fromNpm(locked.resolved))) return null;
      let to;
      try {
        to = await registry.resolve(name, range);
      } catch (err) {
        if (err.status === 404 || err.status === 400) return null; // not on npm, so not ours to try
        throw err;
      }
      if (locked && !semver.gt(to, locked.version)) return null;
      return { name, from: locked?.version ?? null, to, why: 'update', ...(dep !== name && { dep }) };
    })));
  }
  items.push(...updates.filter(Boolean));

  return {
    title: typeof pkg.name === 'string' ? pkg.name.slice(0, 214) : 'your project',
    packages: lock ? all.length : direct.length,
    items: items.slice(0, MAX_ITEMS),
    skipped: Math.max(0, items.length - MAX_ITEMS),
  };
}

/**
 * Gives every item a check id at once, then tries them a few at a time so one project can't fill the line.
 * `onUpdate` is called whenever an item changes.
 */
export async function runItems(items, checks, { listed = true, owner = false, allow, onUpdate = () => {}, waitMs = 500 } = {}) {
  const held = [];
  for (const item of items) {
    const entry = { item, handle: null };
    try {
      entry.handle = await checks.create(item, { listed, owner, allow, hold: true });
      item.checkId = entry.handle.id;
    } catch (err) {
      finishItem(item, null, err.status ? err.message : "Decoy couldn't look this one up.");
    }
    held.push(entry);
    onUpdate();
  }
  let next = 0;
  async function worker() {
    for (let entry = held[next++]; entry; entry = held[next++]) {
      const { item, handle } = entry;
      if (!handle) continue;
      const giveUp = Date.now() + 10 * 60_000;
      for (;;) {
        try { handle.start(); break; } catch (err) {
          if (err.status !== 503 || Date.now() > giveUp) { handle.fail(err.message); break; }
          await sleep(waitMs);
        }
      }
      item.state = 'running';
      onUpdate();
      finishItem(item, await handle.done);
      onUpdate();
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
}

function finishItem(item, check, error) {
  if (check?.verdict) {
    const { level, headline, reasons } = check.verdict;
    Object.assign(item, { state: 'done', level, headline, reason: reasons[0]?.text ?? '' });
    item.scripts = installScripts(check.runs.to);
  } else {
    Object.assign(item, { state: 'failed', reason: check?.error ?? error ?? '' });
  }
}

// A shell turns a word that starts with ~ into the home folder.
const PLAIN = /^(@?[a-z0-9])[^\s;&|<>$`'"\\(){}*?!#]*$/i;

/** Only what stayed quiet goes into the lines to paste. */
export function buildCommands(items) {
  const installs = new Map();
  const approve = new Set();
  const updated = new Set();
  // Anything that asked for a second look, in any item, is never approved from here.
  const held = new Set(items.filter((i) => i.level !== 'quiet' && i.why === 'script').map((i) => i.name));
  const heldUpdates = new Set(items.filter((i) => i.level !== 'quiet' && i.why === 'update').map((i) => i.name));
  for (const item of items.filter((i) => i.why === 'update' && i.level === 'quiet')) {
    const dep = item.dep ?? item.name;
    installs.set(dep, item.dep ? `${dep}@npm:${item.name}@${item.to}` : `${dep}@${item.to}`);
    updated.add(item.name);
    for (const name of item.scripts ?? []) if (validName(name) && !heldUpdates.has(name)) approve.add(name);
  }
  for (const item of items.filter((i) => i.why === 'script' && i.level === 'quiet')) {
    // After an update it is the new version's script that counts.
    if (!updated.has(item.name) && validName(item.name)) approve.add(item.name);
  }
  for (const name of [...approve]) if (held.has(name) || !PLAIN.test(name)) approve.delete(name);
  const specs = [...installs].filter(([dep, spec]) => PLAIN.test(dep) && PLAIN.test(spec)).map(([, spec]) => spec).filter((s) => !s.includes('@npm:'));
  const aliases = [...installs].filter(([dep, spec]) => PLAIN.test(dep) && PLAIN.test(spec)).map(([, spec]) => spec).filter((s) => s.includes('@npm:'));
  return [
    ...(specs.length + aliases.length ? [{ label: 'Take the updates that stayed quiet', line: `npm install ${[...specs, ...aliases].join(' ')}` }] : []),
    ...(approve.size ? [{ label: 'Approve the install scripts that stayed quiet', line: `npm approve-scripts ${[...approve].join(' ')}` }] : []),
  ];
}

async function readText(res) {
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    if ((size += chunk.length) > MAX_FILE) throw new HttpError(413, 'Those files are too big for Decoy.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/** Reads a public repository's two files with no login at all. */
export async function readPublicRepo(repo, fetch = globalThis.fetch) {
  const [owner, name] = repo.split('/').map(encodeURIComponent);
  const file = async (path) => {
    let res;
    try {
      res = await fetch(`https://raw.githubusercontent.com/${owner}/${name}/HEAD/${path}`, { redirect: 'error', signal: AbortSignal.timeout(10_000) });
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`status ${res.status}`);
      return await readText(res);
    } catch (err) {
      if (err instanceof HttpError) throw err;
      console.error(`[projects] ${err.message}`);
      throw new HttpError(502, "GitHub isn't answering right now. Try again in a minute.");
    }
  };
  const pkgText = await file('package.json');
  if (pkgText === null) throw new HttpError(404, "Decoy found no package.json there. It can only read public repositories, at the top folder.");
  return { pkgText, lockText: await file('package-lock.json') };
}

const sampleFile = (path) => readFile(new URL(`./sample/${path}`, import.meta.url), 'utf8');

export function createProjects({ checks, runs, registry, fetch }) {
  const projects = new Map();

  const view = (p) => ({
    id: p.id, title: p.title, state: p.state, ...(p.error && { error: p.error }),
    packages: p.packages, done: p.items.filter((i) => i.state === 'done' || i.state === 'failed').length, total: p.items.length, skipped: p.skipped,
    items: p.items.map(({ scripts, dep, ...item }) => item),
    commands: p.commands,
  });

  async function work(project, files, allow) {
    try {
      const plan = await planProject(await files(), registry);
      project.title = project.title || plan.title;
      project.packages = plan.packages;
      project.skipped = plan.skipped;
      project.items = plan.items.map((item) => ({ ...item, checkId: null, state: 'waiting' }));
      project.state = 'running';
      await runItems(project.items, checks, { listed: false, allow }); // a list of someone's packages is not for the public page
      project.items.sort((a, b) => RANK[a.level ?? 'none'] - RANK[b.level ?? 'none']);
      project.commands = buildCommands(project.items);
      project.state = 'done';
    } catch (err) {
      if (!err.status) console.error(`[projects] ${err.stack ?? err}`);
      project.error = err.status ? err.message : 'Something went wrong reading that project.';
      project.state = 'failed';
    }
  }

  function create(input, { allow } = {}) {
    let title = '';
    let files;
    if (input.sample === true) {
      files = async () => parseFiles(await sampleFile('package.json'), await sampleFile('package-lock.json'));
    } else if (input.repo !== undefined) {
      const repo = typeof input.repo === 'string' ? input.repo.trim() : '';
      if (!REPO.test(repo)) throw new HttpError(400, 'Name the repository as owner/name.');
      title = repo;
      files = async () => {
        const { pkgText, lockText } = await readPublicRepo(repo, fetch);
        return parseFiles(pkgText, lockText);
      };
    } else if (input.package !== undefined) {
      const parsed = parseFiles(input.package, input.lock);
      files = async () => parsed;
    } else {
      throw new HttpError(400, 'Send a repository, a package.json, or ask for the sample.');
    }
    if (!runs.room(AT_ONCE * 2)) throw new HttpError(503, 'The line is full right now. Try again in a few minutes.');
    const project = { id: randomBytes(9).toString('base64url'), title, state: 'waiting', packages: 0, skipped: 0, items: [], commands: [] };
    if (projects.size >= MAX_PROJECTS) projects.delete(projects.keys().next().value);
    projects.set(project.id, project);
    work(project, files, allow);
    return project.id;
  }

  return { create, get: (id) => (projects.has(id) ? view(projects.get(id)) : undefined) };
}

