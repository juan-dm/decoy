// One run: fetch with no scripts, plant the bait, then let the package do what it wants where nothing can leave.
import { execFile, spawn } from 'node:child_process';
import { chown, mkdir, mkdtemp, open, readFile, readdir, realpath, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { FURNITURE, PROJECT, makeBait } from './bait.js';
import { KEEP } from './box/keep.js';
import { socketFilter } from './filter.js';
import { findBait, newBudget, veiled } from './leak.js';
import { interpret, parseTrace } from './trace.js';
import { changedFiles, dust, listFiles, look, missedBy, readStart } from './watch.js';

const exec = promisify(execFile);
const HERE = dirname(fileURLToPath(import.meta.url));
const HOME = '/home/casey';
const SHOP = `${HOME}/${PROJECT}`;
const TRACE_LIMIT = 48 * 1024 * 1024;
const CALLS = ['execve,open,openat,openat2,creat,truncate,unlink,unlinkat,rmdir,rename,renameat,renameat2,symlink,symlinkat,link,linkat',
  'chdir,fchdir,clone,clone3,fork,vfork,unshare,utimensat,?utimes,?utime,?futimesat,connect,sendto,sendmsg,sendmmsg,io_uring_setup'].join();
const SYSTEM_PATH = '/usr/sbin:/usr/bin:/sbin:/bin:/usr/local/bin';

// npm once allowed a leading dash. We don't: on a command line that is an option, not a name.
export const NAME = /^(?:@[a-z0-9~][a-z0-9._~-]*\/)?[a-z0-9~][a-z0-9._~-]*$/;
export const VERSION = /^[0-9A-Za-z][0-9A-Za-z.+-]{0,63}$/;

/** Staged packages of our own, for showing what a bad update looks like. They exist nowhere else. */
export const STAGED = { 'tiny-invoice': ['1.4.2', '1.4.3'] };

const quote = (text) => `'${text.replaceAll("'", "'\\''")}'`;

async function put(root, path, text, owner) {
  const parts = path.split('/').slice(0, -1);
  for (let i = 1; i <= parts.length; i++) {
    const dir = join(root, ...parts.slice(0, i));
    if (!existsSync(dir)) { await mkdir(dir); await chown(dir, owner.uid, owner.gid); }
  }
  await writeFile(join(root, path), text);
  await chown(join(root, path), owner.uid, owner.gid);
}

/** Reads a file the package may have swapped for a link or a pipe. Only used once nothing of the package is running. */
async function readInside(root, path) {
  try {
    const real = await realpath(join(root, path));
    return real.startsWith(`${await realpath(root)}/`) ? (await readStart(real, 4096))?.toString('utf8') ?? null : null;
  } catch { return null; }
}

/**
 * @param job  {name, version, staged, ci}
 * @param emit called with {type:'fetched'|'event'|'done', ...} as things are learned
 */
export async function runPackage(job, emit, { npmHome, base = '/var/decoy', fixtures = join(HERE, 'fixtures'), seconds = { fetch: 120, install: 25, load: 10, use: 10 }, signal } = {}) {
  const id = (flag) => exec('id', [flag, 'casey']).then((r) => Number(r.stdout));
  const owner = { uid: await id('-u'), gid: await id('-g') };
  await mkdir(base, { recursive: true, mode: 0o711 });
  const dir = await mkdtemp(join(base, 'run-'));
  const home = join(dir, 'home');
  await exec('chmod', ['711', dir]);
  await mkdir(home); await chown(home, owner.uid, owner.gid);
  await put(home, `${PROJECT}/package.json`, `${JSON.stringify({ name: PROJECT, version: '1.0.0', private: true }, null, 2)}\n`, owner);

  // 1. Fetch. npm only unpacks files here: no package code runs while the registry can be reached.
  const began = Date.now();
  const spec = job.staged ? join(fixtures, `${job.name}-${job.version}.tgz`) : `${job.name}@${job.version || 'latest'}`;
  try {
    // npm shrugs off a polite signal while it downloads, so `timeout` follows up with one it can't ignore.
    await exec('timeout', ['-k', '2', String(seconds.fetch ?? 120), 'setpriv', '--reuid', 'casey', '--regid', 'casey', '--init-groups', '--no-new-privs', 'env', '-i', `HOME=${home}`,
      `PATH=${dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`, ...(process.env.NODE_EXTRA_CA_CERTS ? [`NODE_EXTRA_CA_CERTS=${process.env.NODE_EXTRA_CA_CERTS}`] : []),
      process.execPath, join(npmHome, 'bin/npm-cli.js'), 'install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-update-notifier', '--loglevel=error', '--', spec],
    { cwd: join(home, PROJECT), maxBuffer: 1024 * 1024, signal });
  } catch (err) {
    const why = /E404|ETARGET|ENOVERSIONS/.exec(err.stderr ?? '')?.[0];
    const slow = (err.code === 124 || err.code === 137) && !signal?.aborted;
    // `missing` also stops a second try, and one that ran out of time would only do it again.
    throw Object.assign(new Error(why ? `npm has no ${job.name}${job.version ? `@${job.version}` : ''}.` : slow ? 'That package is too big for Decoy: it was still downloading when time ran out.' : "npm couldn't fetch that package."), { missing: !!why || slow, detail: String(err.stderr ?? err.message).slice(0, 600) });
  }
  const lock = JSON.parse(await readFile(join(home, PROJECT, 'node_modules/.package-lock.json'), 'utf8'));
  const main = JSON.parse(await readFile(join(home, PROJECT, 'node_modules', job.name, 'package.json'), 'utf8').then((text) => text.replace(/^\uFEFF/, '')));
  emit({ type: 'fetched', name: job.name, version: main.version, description: String(main.description ?? '').slice(0, 300), packages: Object.keys(lock.packages).length, ms: Date.now() - began });

  // 2. Now that npm is done with the network, make the machine worth robbing.
  const baits = makeBait();
  for (const b of baits) await put(home, b.path, b.text, owner);
  for (const [path, text] of Object.entries(FURNITURE)) await put(home, path, text, owner);
  await put(home, `${PROJECT}/index.js`, `import(${JSON.stringify(job.name)}).then(() => setTimeout(() => process.exit(), 1000), (err) => { console.error(err.message); process.exit(1); });\n`, owner);
  emit({ type: 'planted', baits: baits.map(({ id, label, path }) => ({ id, label, path })) });

  const env = Object.assign({
    PATH: `${dirname(process.execPath)}:/usr/local/bin:/usr/bin:/bin`, HOME, USER: 'casey', LOGNAME: 'casey', SHELL: '/bin/bash', LANG: 'C.UTF-8', TERM: 'xterm-256color',
    npm_config_user_agent: `npm/12.2.3 node/${process.version} linux ${process.arch} workspaces/false`, npm_config_registry: 'https://registry.npmjs.org/', INIT_CWD: SHOP,
  }, ...baits.map((b) => b.env ?? {}), job.ci ? { CI: 'true', GITHUB_ACTIONS: 'true', GITHUB_TOKEN: baits.find((b) => b.id === 'github').text.match(/gho_\w+/)[0] } : {});

  const bins = typeof main.bin === 'string' ? [job.name.split('/').at(-1)] : Object.keys(main.bin ?? {});
  const bin = bins.find((b) => /^[\w.-]+$/.test(b));
  const acts = ['install', 'load', ...(bin ? ['use'] : [])];
  const totals = { scripts: 0 };
  const budget = newBudget();
  const ran = new Set([`${PROJECT}/node_modules/${job.name}`]); // folders of packages whose code was run: those are theirs to change
  let listed = await listFiles(home);

  const filter = join(dir, 'filter.bpf');
  await writeFile(filter, socketFilter());

  // 3. Three acts: its install scripts, then someone importing it, then someone running its command.
  for (const act of acts) {
    const box = join(dir, act), traces = join(dir, `${act}-trace`);
    await mkdir(box, { mode: 0o711 }); await mkdir(traces, { mode: 0o700 });
    const shell = join(dir, `${act}.sh`);
    // npm puts the package's own commands first on the PATH, and this part still runs as root: nothing here may be looked up there.
    await writeFile(shell, `#!/bin/bash -p
THEIRS="$PATH"; PATH=${SYSTEM_PATH}
exec setpriv --no-new-privs --seccomp-filter ${quote(filter)} prlimit --nproc=400 --fsize=100000000 --cpu=40 timeout -k 1 ${seconds[act]} \\
  strace --seccomp-bpf -f -ttt -y -s 400 -e trace=${CALLS} -e abbrev='!execve' -e inject=io_uring_setup:error=ENOSYS -E PATH="$THEIRS" -u casey -o ${quote(traces)}/$(date +%s%N) /bin/sh "$@"
`, { mode: 0o755 });
    await dust(home, baits);
    const before = await look(home, baits);
    const actBegan = Date.now();
    const full = { ...env, NODE_EXTRA_CA_CERTS: join(box, 'ca.pem'), SSL_CERT_FILE: join(box, 'bundle.pem'), CURL_CA_BUNDLE: join(box, 'bundle.pem') };
    const out = await new Promise((done) => {
      const child = spawn('timeout', ['-k', '2', '60', 'bash', join(HERE, 'box/sealed.sh'), box, process.execPath,
        'env', '-i', ...Object.entries(full).map(([k, v]) => `${k}=${v}`), process.execPath, join(HERE, 'box/act.js'), act, SHOP, shell, npmHome, bin ?? ''],
      { stdio: ['ignore', 'pipe', 'pipe'], cwd: '/', signal });
      let text = '', errors = '';
      child.stdout.on('data', (d) => { if (text.length < 1e6) text += d; });
      child.stderr.on('data', (d) => { if (errors.length < 4000) errors += d; });
      child.on('error', (err) => done({ code: -1, text, errors: err.message }));
      child.on('close', (code) => done({ code, text, errors }));
    });
    const notes = out.text.split('\n').flatMap((line) => { try { return [JSON.parse(line)]; } catch { return []; } });
    const starts = notes.filter((n) => n.start), ends = notes.filter((n) => n.end);
    // If the sealed space itself broke, say so. "Nothing happened" would be a lie.
    if (out.code === 90 || (out.code !== 0 && !starts.length)) throw Object.assign(new Error("The sealed run couldn't start."), { detail: out.errors.slice(-600) });

    const caught = (await readFile(join(box, 'trap.jsonl'), 'utf8').catch(() => '')).split('\n').filter(Boolean).map((line) => JSON.parse(line)).filter((c) => c.kind !== 'dns' || (c.name && c.name !== 'casey-laptop'));
    const names = new Map(caught.filter((c) => c.kind === 'dns').map((c) => [c.ip, c.name]));
    const nameOf = (ip) => names.get(ip) ?? ip;
    const events = [];
    const files = (await readdir(traces)).sort();
    let cut = out.code !== 0 || starts.length !== ends.length || caught.some((c) => c.kind === 'full' || c.kind === 'trap-error');
    for (const [i, s] of starts.entries()) {
      const about = act === 'install' ? { pkg: s.start.pkg, version: s.start.version, script: s.start.event } : {};
      const end = ends[i];
      if (act === 'install') { totals.scripts++; ran.add(`${PROJECT}/${s.start.path}`); }
      events.push({ kind: 'script', t: s.t, ...about, command: s.start.command });
      if (files[i]) {
        const file = await open(join(traces, files[i]));
        const { size } = await file.stat();
        cut ||= size > TRACE_LIMIT;
        const { buffer, bytesRead } = await file.read(Buffer.alloc(Math.min(size, TRACE_LIMIT) || 1), 0, Math.min(size, TRACE_LIMIT), 0);
        await file.close();
        const own = join(SHOP, act === 'install' ? s.start.path : join('node_modules', job.name));
        events.push(...interpret(parseTrace(buffer.toString('latin1', 0, bytesRead)), { home: HOME, project: SHOP, own, cwd: act === 'install' ? own : SHOP, baits, nameOf, budget, tools: { node: process.execPath, npm: npmHome } }).map((e) => ({ ...e, ...about })));
      } else cut = true; // it ran and left no trace, so we can't vouch for it
      if (end) events.push({ kind: 'end', t: end.t, ...about, code: end.code, ...((end.code === 124 || end.code === 137) && { stopped: true }), out: end.out });
    }
    const search = (data) => findBait(data, baits, budget);
    const inName = (host) => search(Buffer.from(String(host ?? '').replaceAll('.', ''))).baits;
    const told = new Map(); // connection -> keys already found in its finished requests
    const sent = (c, found, more) => events.push({ kind: 'send', t: c.t, host: nameOf(c.ip), port: c.port, secure: !!c.tls, bytes: c.bytes ?? 0, ...more,
      layers: found.layers, legible: found.legible, preview: c.bytes || found.baits.length ? found.text : '', ...((found.part || c.bytes > KEEP) && { part: true }) });
    for (const c of caught) {
      if (c.kind === 'http') {
        const body = Buffer.from(c.body, 'base64');
        const about = `${c.path}\n${JSON.stringify(c.headers)}`;
        const inBody = search(body), anywhere = search(Buffer.concat([Buffer.from(`${about}\n`), body]));
        const best = anywhere.baits.length > inBody.baits.length ? anywhere : inBody;
        const taken = [...new Set([...inBody.baits, ...anywhere.baits])];
        told.set(c.line, [...told.get(c.line) ?? [], ...taken]);
        // A key shown only to the site that issued it, to fetch something. Publishing with it is another matter. Which site it is
        // comes from the address that was looked up: the name inside the request is the package's own word.
        const issued = c.tls && ['GET', 'HEAD'].includes(c.method) && taken.length && taken.every((id) => baits.find((b) => b.id === id).issuer?.test(nameOf(c.ip)));
        sent(c, { ...best, legible: inBody.legible }, { method: c.method, path: c.path.slice(0, 300), baits: taken, ...(issued && { issuer: true }), ...([c.path, ...Object.entries(c.headers).filter(([k]) => !(issued && k === 'authorization')).flatMap(([, v]) => v)].some(veiled) && { veiled: true }) });
      } else if (c.kind === 'stream') {
        const found = search(Buffer.from(c.body, 'base64')), known = told.get(c.line);
        const taken = [...new Set([...found.baits, ...inName(c.host)])].filter((id) => !known?.includes(id));
        if (taken.length || (c.bytes && !known)) sent(c, found, { method: 'data', baits: taken });
      } else if (c.kind === 'dns' || c.kind === 'tls-refused') {
        const taken = inName(c.host ?? c.name);
        events.push({ kind: c.kind === 'dns' || taken.length ? 'lookup' : 'refused', t: c.t, host: c.host ?? c.name ?? nameOf(c.ip), ...(taken.length && { baits: taken }) });
      }
    }
    // A packet the tracer saw may be one the trap already told us about.
    const twice = (e) => e.packet && events.some((o) => o.kind === 'send' && !o.packet && o.host === e.host && e.baits.every((id) => o.baits.includes(id)));
    cut ||= budget.over;
    const talked = new Set(events.filter((e) => e.kind === 'send' || e.kind === 'refused').map((e) => e.host?.split(':')[0]));
    cut ||= events.some((e) => e.kind === 'cut');
    const kept = events.filter((e) => e.kind !== 'cut' && e.kind !== 'resets' && !twice(e) && !((e.kind === 'connect' && [80, 443].includes(e.port) && talked.has(e.host)) || (e.kind === 'lookup' && !e.baits && talked.has(e.host))));
    const after = await look(home, baits);
    kept.push(...missedBy(kept, before, after, baits));
    const now = await listFiles(home);
    kept.push(...changedFiles(kept, listed, now, { since: actBegan, baits, ran, resets: events.some((e) => e.kind === 'resets') }));
    listed = now;
    cut ||= after.full;
    for (const e of kept.filter((k) => k.kind === 'startup')) e.now = (await readInside(home, e.path))?.slice(0, 1200) ?? null;
    if (cut) kept.push({ kind: 'cut', t: Date.now() });
    // Order by time, but a script's start always comes first.
    kept.sort((a, b) => a.t - b.t || (b.kind === 'script') - (a.kind === 'script'));
    for (const e of kept) emit({ type: 'event', act, ...e, t: Math.max(0, Math.round(e.t - actBegan)) });
  }
  emit({ type: 'done', ms: Date.now() - began, acts, scripts: totals.scripts });
}
