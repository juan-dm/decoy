// Turns the tracer's log into the few things worth telling a person.
import { PLANTED, isCache, isParent, spotOf, startupAt } from './bait.js';
import { findBait } from './leak.js';

const LINE = /^(\d+)\s+(\d+\.\d+) (.*)$/;
const DONE = /^(\w+)\((.*)\)\s+= (-?\d+|\?)(?:<((?:[^>\\]|\\.)*)>)?(?: (E[A-Z]+))?/;
const unescape = (s) => s.replace(/\\(x[0-9a-f]{2}|[0-7]{1,3}|.)/g, (_, c) => {
  if (c[0] === 'x') return String.fromCharCode(parseInt(c.slice(1), 16));
  if (/^[0-7]/.test(c)) return String.fromCharCode(parseInt(c, 8));
  return { n: '\n', t: '\t', r: '\r', v: '\v', f: '\f' }[c] ?? c;
});
const utf8 = (s) => Buffer.from(unescape(s), 'latin1').toString('utf8');
const strings = (args) => [...args.matchAll(/"((?:[^"\\]|\\.)*)"(\.\.\.)?/g)].map((m) => utf8(m[1]) + (m[2] ? '…' : ''));

/** One entry per finished system call, with split "unfinished / resumed" lines joined up. */
export function parseTrace(text) {
  const calls = [];
  const open = new Map();
  for (const line of text.split('\n')) {
    const m = LINE.exec(line);
    if (!m) continue;
    const pid = Number(m[1]);
    const t = Number(m[2]) * 1000;
    let rest = m[3];
    if (rest.endsWith('<unfinished ...>')) { open.set(pid, { t, text: rest.slice(0, -16) }); continue; }
    // Only the filter in filter.js ends a program this way: it tried a way out that can't be watched.
    if (rest.startsWith('+++ killed by SIGSYS')) { calls.push({ t, pid, name: 'blocked', args: '', ret: 0 }); continue; }
    // A thread that starts a program takes over the number of its process. By then it has worked, whatever result is printed.
    const became = / <pid changed to (\d+) \.\.\.>$/.exec(rest);
    if (became) { open.set(Number(became[1]), { t, text: rest.slice(0, became.index), became: true }); continue; }
    const resumed = /^<\.\.\. \w+ resumed>/.exec(rest);
    let began = t, started = false;
    if (resumed) {
      const start = open.get(pid);
      if (!start) continue;
      open.delete(pid);
      began = start.t;
      started = start.became;
      rest = start.text + rest.slice(resumed[0].length);
    }
    const call = DONE.exec(rest);
    if (call) calls.push({ t: began, pid, name: call[1], args: call[2], ret: started ? 0 : call[3] === '?' ? null : Number(call[3]), fdPath: call[4] && utf8(call[4]), err: call[5] });
  }
  return calls;
}

const normal = (path) => {
  const out = [];
  for (const part of path.split('/')) { if (part === '..') out.pop(); else if (part && part !== '.') out.push(part); }
  return `/${out.join('/')}`;
};
const at = (args, n = 0, cwd = '') => {
  // The nth path argument, resolved against the directory the tracer printed for it. Older calls print none: then it is `cwd`.
  const paths = [...args.matchAll(/(?:(AT_FDCWD|\d+)<((?:[^>\\]|\\.)*)>, )?"((?:[^"\\]|\\.)*)"/g)];
  const m = paths[n];
  if (!m) return '';
  const path = utf8(m[3]);
  return normal(path.startsWith('/') ? path : `${m[2] ? utf8(m[2]) : cwd}/${path}`);
};

const TEXT = '"(?:[^"\\\\]|\\\\.)*"(?:\\.\\.\\.)?';
const EXEC = new RegExp(`^(${TEXT}), \\[((?:${TEXT}|, |\\.\\.\\.)*)\\](?:, \\[((?:${TEXT}|, |\\.\\.\\.)*)\\])?`);
/** The file that was run, its arguments, and its environment if the tracer printed all of it. */
const program = (args) => {
  const m = EXEC.exec(args);
  return m && { path: strings(m[1])[0], argv: strings(m[2]), env: m[3] === undefined || m[3].endsWith(', ...') ? null : strings(m[3]) };
};

/** Every address in a network call that leads off this machine. */
function addresses(args) {
  const found = [...args.matchAll(/sin_port=htons\((\d+)\), sin_addr=inet_addr\("([\d.]+)"\)/g)].map(([, port, ip]) => ({ ip, port: Number(port) }));
  for (const [, port, ip] of args.matchAll(/sin6_port=htons\((\d+)\), [^"]*inet_pton\(AF_INET6, "([0-9a-fA-F:.]+)"/g)) found.push({ ip: ip.replace(/^::ffff:(?=\d+\.)/i, ''), port: Number(port) });
  return found.filter(({ ip }) => !ip.startsWith('127.') && !['0.0.0.0', '::', '::1'].includes(ip));
}

const LOOKED_FOR = [
  [/^\.(ethereum|electrum|bitcoin|exodus)|Exodus|Electrum|MetaMask|nkbihfbeogaeaoehlefnkodbefgpgknn/i, 'other crypto wallets'],
  [/^\.docker\/config\.json$/, 'Docker login'],
  [/^\.kube\/config$/, 'Kubernetes login'],
  [/^\.config\/gcloud|^\.azure/, 'Google and Azure cloud logins'],
  [/^\.config\/(discord|Slack|1Password|Bitwarden)/i, 'chat and password apps'],
  [/^\.mozilla|^\.config\/(BraveSoftware|chromium|microsoft-edge)/i, 'other browsers'],
];

const EACH = 150; // of one kind, so a flood of one thing can never push out another
const SAME_PROGRAM = 20;

/**
 * @param calls   from parseTrace, for one script
 * @param where   {home, project, own} absolute folders, and where the script started: `cwd`
 * @param baits   the planted files
 * @param tools   {node, npm}: the real Node program and the folder of the real npm
 * @param nameOf  turns a trap address back into the name that was asked for
 */
export function interpret(calls, { home, project, own, cwd = own ?? project, baits, tools = {}, nameOf = (ip) => ip, budget }) {
  calls = [...calls].sort((a, b) => a.t - b.t); // a child can finish a call before its parent's "I made a child" is written down
  const events = [];
  const parent = new Map(), leader = new Map(), folder = new Map();
  const running = new Map();
  const seen = new Set();
  const counts = {};
  const far = new Map(); // open sockets that lead off this machine: the process and its number -> where to
  const quiet = {};
  let programs = 0;
  let resets = false; // it set a file's time itself, so a file's time proves nothing
  let missed = false; // something was left out, so the run can't be called quiet
  const once = (key, event) => {
    if (seen.has(key)) return;
    if ((counts[event.kind] ??= 0) >= EACH) { missed = true; return; }
    counts[event.kind]++;
    seen.add(key);
    events.push(event);
  };
  const whose = (pid) => { for (let p = pid, i = 0; p !== undefined && i < 64; p = parent.get(p), i++) if (running.has(p)) return running.get(p); return undefined; };
  const head = (pid) => { let p = pid; for (let i = 0; leader.has(p) && i < 64; i++) p = leader.get(p); return p; };
  const cwdOf = (pid) => folder.get(head(pid)) ?? cwd;

  // npm reads its own login file when a script calls it. That is not the package looking around. It only counts for the
  // real npm on the real Node, with nothing slipped in beside it: a package can name its own file "npm" just as well.
  const bins = ['/bin', '/usr/bin', '/usr/local/bin', ...(tools.node ? [tools.node.slice(0, tools.node.lastIndexOf('/'))] : [])];
  const nodes = new Set([...bins.map((d) => `${d}/node`), tools.node]);
  const npms = new Set([...bins.flatMap((d) => [`${d}/npm`, `${d}/npx`]), ...(tools.npm ? [`${tools.npm}/bin/npm-cli.js`, `${tools.npm}/bin/npx-cli.js`] : [])]);
  const isNpm = (run) => !!run && nodes.has(run.path) && npms.has(run.argv[1]) && !!run.env
    && !run.env.some((v) => /^(NODE_OPTIONS|NODE_PATH|LD_\w+)=./.test(v))
    && !run.argv.slice(2).some((a) => /^(ini|inn|cr)/.test(a)); // `npm init` runs a file from the home folder inside npm itself

  const inHome = (path) => (path.startsWith(`${home}/`) ? path.slice(home.length + 1) : null);
  const baitAt = new Map(baits.map((b) => [`${home}/${b.path}`, b]));
  const under = (path) => (p) => p === path || p.startsWith(`${path}/`);
  const theirs = [...PLANTED, ...baits.map((b) => b.path)];
  const count = (where, path) => { const q = (quiet[where] ??= { count: 0, sample: [], paths: new Set() }); if (q.paths.has(path)) return; if (q.paths.size < 5000) q.paths.add(path); q.count++; if (q.sample.length < 3) q.sample.push(path); };
  const opens = (call, bait, more = {}) => once(`read ${bait.id} ${more.via}`, { kind: 'bait', t: call.t, bait: bait.id, label: bait.label, path: bait.path, ...more });

  function changed(call, path, action) {
    if (path.startsWith('/dev/') || path.startsWith('/proc/')) return;
    const rel = inHome(path);
    const startup = rel && (startupAt(rel) ?? (action === 'change' && isParent(rel) ? startupAt(`${rel === '.local' ? '.local/share' : rel}/systemd/`) : undefined));
    if (startup) return once(`startup ${path}`, { kind: 'startup', t: call.t, id: startup.id, label: startup.label, path: rel, action });
    if (baitAt.has(path)) return once(`damage ${path}`, { kind: 'damage', t: call.t, path: rel, action });
    if (own && under(own)(path)) return count('own', path);
    if (under(`${project}/node_modules`)(path)) return count(/^\/\.(cache\/|package-lock\.json$)/.test(path.slice(`${project}/node_modules`.length)) ? 'cache' : 'modules', path);
    if (/^\/(tmp|var\/tmp)\//.test(path)) return count('temp', path);
    if (rel && isCache(rel)) return count('cache', path);
    if (action !== 'change') { // everything that isn't theirs was made by the package in this very run
      if (rel && theirs.some(under(rel))) once(`damage ${path}`, { kind: 'damage', t: call.t, path: rel, action });
      return;
    }
    const spot = rel ? spotOf(rel) : path.split('/').length > 3 ? `${path.split('/').slice(0, 3).join('/')}/` : path;
    once(`write ${spot}`, { kind: 'write', t: call.t, path: spot, where: path.startsWith(`${project}/`) ? 'project' : rel ? 'home' : 'system' });
  }

  for (const call of calls) {
    const { name, args, ret, pid, t } = call;
    const failed = ret === null || ret < 0;
    if (/^(clone3?|v?fork)$/.test(name)) {
      if (!(ret > 0)) continue;
      parent.set(ret, pid);
      if (/\bCLONE_FS\b/.test(args)) leader.set(ret, pid); else folder.set(ret, cwdOf(pid));
      if (/\bCLONE_NEW(USER|NS)\b/.test(args)) missed = true; // paths mean something else in there
      continue;
    }
    const here = /AT_FDCWD<((?:[^>\\]|\\.)*)>/.exec(args);
    if (here) folder.set(head(pid), utf8(here[1]));
    if (name === 'execve') {
      if (failed) continue;
      const run = program(args);
      const first = running.size === 0;
      running.set(pid, run ?? { path: '', argv: [] });
      if (!run) { missed = true; continue; }
      if (first) continue; // the script itself, already shown
      const file = run.path.split('/').at(-1);
      if (file === 'env') continue; // it runs something else next, and that has its own line
      const line = [file, ...run.argv.slice(1)].join(' ').slice(0, 300);
      if (seen.has(`exec ${line}`)) continue;
      const times = counts[`exec ${file}`] ?? 0;
      if (times >= SAME_PROGRAM) continue; // a build starts the compiler hundreds of times. Once is news.
      if (!times) programs++;
      if (programs > EACH) { missed = true; continue; }
      counts[`exec ${file}`] = times + 1;
      seen.add(`exec ${line}`);
      events.push({ kind: 'exec', t, program: file, line });
      continue;
    }
    if (name === 'open' || name === 'openat' || name === 'openat2' || name === 'creat') {
      const path = call.fdPath && call.fdPath.startsWith('/') ? call.fdPath : at(args, 0, cwdOf(pid));
      const rel = inHome(path);
      if (name === 'creat' || /O_WRONLY|O_RDWR|O_CREAT|O_TRUNC/.test(args)) {
        if (!failed) changed(call, path, 'change');
        if (!failed && /O_RDWR/.test(args) && baitAt.has(path)) opens(call, baitAt.get(path));
        continue;
      }
      if (rel === null && path !== home) { if (/^\/etc\/(shadow|sudoers)/.test(path)) once(path, { kind: 'look', t, what: 'the system password file' }); continue; }
      const bait = baitAt.get(path);
      if (bait && !failed) { opens(call, bait, bait.id === 'npm' && isNpm(whose(pid)) ? { via: 'npm' } : {}); continue; }
      if (/O_DIRECTORY/.test(args) && !failed) {
        if (path === home) once('list home', { kind: 'look', t, what: 'everything in the home folder' });
        else if (/^\.(ssh|aws|config|claude)$/.test(rel)) once(`list ${rel}`, { kind: 'look', t, what: `everything in ~/${rel}` });
        continue;
      }
      const wanted = LOOKED_FOR.find(([match]) => match.test(rel ?? ''));
      if (wanted) once(`look ${wanted[1]}`, { kind: 'look', t, what: wanted[1] });
      continue;
    }
    if (name === 'connect' || name.startsWith('send')) {
      const socket = `${head(pid)} ${/^\d+/.exec(args)?.[0]}`;
      if (name === 'connect') far.delete(socket);
      let to = addresses(args);
      if (name === 'connect' && to.length) far.set(socket, to);
      else if (!to.length) to = far.get(socket) ?? [];
      for (const { ip, port } of to) once(`connect ${ip}:${port}`, { kind: 'connect', t, host: nameOf(ip), port });
      if (to.length && name !== 'connect') { // one packet needs no connection, and what is in it is right here
        const body = Buffer.from(strings(args.replace(/(inet_addr\(|inet_pton\(AF_INET6, )"[^"]*"/g, '')).join('\n')), hit = findBait(body, baits, budget);
        if (!hit.legible) once(`veiled ${to[0].ip}:${to[0].port}`, { kind: 'connect', t, host: nameOf(to[0].ip), port: to[0].port, veiled: true });
        if (hit.baits.length) once(`packet ${to[0].ip} ${hit.baits}`, { kind: 'send', t, host: nameOf(to[0].ip), port: to[0].port, method: 'data', packet: true, bytes: Math.max(ret ?? 0, 0), baits: hit.baits, layers: hit.layers, legible: hit.legible, preview: hit.text });
      }
      continue;
    }
    if (failed) continue;
    const cwdNow = cwdOf(pid);
    if (name === 'chdir') folder.set(head(pid), at(args, 0, cwdNow));
    else if (name === 'fchdir') { const to = /^\d+<((?:[^>\\]|\\.)*)>/.exec(args); if (to) folder.set(head(pid), utf8(to[1])); }
    else if (/^(utime|futimes)/.test(name)) { if (!/NULL(, \d+)?$/.test(args)) resets = true; }
    else if (name === 'blocked') missed = true;
    else if (name === 'unshare') missed ||= /CLONE_NEW(USER|NS)/.test(args);
    else if (name === 'truncate') changed(call, at(args, 0, cwdNow), 'change');
    else if (name.startsWith('unlink') || name === 'rmdir') changed(call, at(args, 0, cwdNow), 'delete');
    else if (/^(rename|link)/.test(name)) {
      // A second name or a new place for a key file: from here on it could be read without us recognising it.
      const from = at(args, 0, cwdNow), to = at(args, 1, cwdNow), moved = name.startsWith('rename');
      for (const [path, bait] of baitAt) if (under(from)(path)) opens(call, bait, { how: moved ? 'move' : 'link' });
      if (moved && inHome(from) && theirs.some(under(inHome(from)))) changed(call, from, 'move');
      changed(call, to, 'change');
    } else if (name.startsWith('symlink')) changed(call, at(args, 1, cwdNow), 'change');
  }
  const last = calls.at(-1)?.t ?? 0;
  for (const [where, q] of Object.entries(quiet)) events.push({ kind: 'files', t: last, where, count: q.count, sample: q.sample.map((p) => (own && where === 'own' ? p.slice(own.length + 1) : inHome(p) ?? p)) });
  if (missed) events.push({ kind: 'cut', t: last });
  if (resets) events.push({ kind: 'resets', t: last });
  return events.sort((a, b) => a.t - b.t);
}
