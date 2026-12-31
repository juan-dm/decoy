// Looks at the files that matter before and after each act. The tracer tells us who touched what. This catches what was
// reached by a route the tracer can't tie back to them, such as a second name for a file made with a hard link.
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants, lstat, open, readdir, readlink, utimes } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { PLANTED, PROJECT, isCache, spotOf, startupAt } from './bait.js';

const MOST = 5000;
const LONG_AGO = new Date('2001-01-01');
// Never waits on a pipe, never follows a link, and leaves no sign of having read the file.
const READ = constants.O_RDONLY | constants.O_NONBLOCK | constants.O_NOFOLLOW | (constants.O_NOATIME ?? 0);
const UNSEEN = !!constants.O_NOATIME; // only Linux can read a file without that showing. Elsewhere our own look would count as a read.
const SKIP = /^(\.npm|\.cache|\.local\/share\/(?!systemd$|autostart$|environment\.d$)[^/]+|[^/]+\/node_modules)$/;

/** The start of an ordinary file, or null for anything else. */
export async function readStart(path, length) {
  let file;
  try {
    file = await open(path, READ);
    if (!(await file.stat()).isFile()) return null;
    const { buffer, bytesRead } = await file.read(Buffer.alloc(length), 0, length, 0);
    return buffer.subarray(0, bytesRead);
  } catch { return null; } finally { await file?.close(); }
}

async function printOf(path, stat) {
  if (stat.isSymbolicLink()) return `link ${await readlink(path).catch(() => '')}`;
  if (!stat.isFile()) return 'other';
  const start = await readStart(path, 1024 * 1024);
  return `${stat.size} ${stat.mode & 0o111} ${start && createHash('sha256').update(start).digest('hex')}`;
}

/** Only when nothing of the package is running. Goes down one folder at a time and never through a link. */
export async function look(home, baits) {
  const known = new Set([...PLANTED, ...baits.map((b) => b.path)]);
  const files = new Map();
  let left = MOST;
  const visit = async (dir) => {
    for (const name of await readdir(join(home, dir)).catch(() => [])) {
      if (left-- <= 0) return;
      const path = dir ? `${dir}/${name}` : name, full = join(home, path);
      const stat = await lstat(full).catch(() => null);
      if (!stat) continue;
      if (stat.isDirectory()) { if (!SKIP.test(path)) await visit(path); continue; }
      if (known.has(path) || startupAt(path)) files.set(path, { print: await printOf(full, stat), read: stat.atimeMs, touched: stat.ctimeMs });
    }
  };
  await visit('');
  return { files, full: left < 0 };
}

/** Makes the baits look unread, so a later read shows. */
export async function dust(home, baits) {
  for (const b of baits) {
    const path = join(home, b.path);
    if ((await lstat(path).catch(() => null))?.isFile()) await utimes(path, LONG_AGO, LONG_AGO).catch(() => {});
  }
}

/** What changed between two looks that the tracer's own events don't already say. */
export function missedBy(events, before, after, baits, now = Date.now()) {
  const said = (path) => events.some((e) => ['startup', 'damage', 'write'].includes(e.kind) && e.path === path);
  const planted = new Set(PLANTED), found = [];
  for (const path of new Set([...before.files.keys(), ...after.files.keys()])) {
    const was = before.files.get(path), is = after.files.get(path), bait = baits.find((b) => b.path === path);
    const action = is ? 'change' : 'delete';
    if (was?.print !== is?.print) {
      if (said(path)) continue;
      const startup = startupAt(path), t = is?.touched ?? now;
      if (startup && !bait) found.push({ kind: 'startup', t, id: startup.id, label: startup.label, path, action });
      else if (is && planted.has(path)) found.push({ kind: 'write', t, path, where: 'project' });
      else if (was) found.push({ kind: 'damage', t, path, action });
    } else if (bait && ((UNSEEN && is.read !== was.read) || is.touched !== was.touched) && !events.some((e) => e.kind === 'bait' && e.bait === bait.id)) {
      found.push({ kind: 'bait', t: is.read !== was.read ? is.read : is.touched, bait: bait.id, label: bait.label, path, how: 'hidden' });
    }
  }
  return found;
}

/** Every file in the home folder, including other packages' code: path -> size, last written, last touched. `find` does this in a fraction of the time. */
export async function listFiles(home) {
  const { stdout } = await promisify(execFile)('/usr/bin/find', [home, '-mindepth', '1', '!', '-type', 'd', '-printf', '%s %T@ %C@ %P\\0'], { maxBuffer: 256 * 1024 * 1024, encoding: 'latin1', cwd: '/' });
  return new Map(stdout.split('\0').filter(Boolean).map((line) => {
    const [size, written, touched] = line.split(' ', 3);
    return [Buffer.from(line.slice(size.length + written.length + touched.length + 3), 'latin1').toString('utf8'), { size, written, touched: Number(touched) * 1000 }];
  }));
}

/**
 * Files that are new or different without the tracer having said so, whatever route was taken to them.
 * A second name for a file only touches it, and honest installers do that, so that alone is not a change.
 * @param ran    folders of packages whose code was run
 * @param resets it set file times itself, so a file that was touched has to count as changed
 */
export function changedFiles(events, before, after, { since, baits = [], ran = new Set(), resets = false }) {
  const told = events.filter((e) => ['write', 'startup', 'damage', 'bait'].includes(e.kind)).map((e) => e.path);
  const explained = (path) => told.some((t) => (t.endsWith('/') ? path.startsWith(t) : path === t || path.startsWith(`${t}/`)));
  const compared = new Set([...PLANTED, ...baits.map((b) => b.path)]); // by what is in them, in missedBy
  const modules = `${PROJECT}/node_modules/`, spots = new Map(), foreign = [];
  for (const [path, is] of after) {
    const was = before.get(path);
    if (compared.has(path)) continue;
    if (was && was.size === is.size && was.written === is.written && !(resets && is.touched !== was.touched)) continue;
    if (path.startsWith(modules)) {
      if (!/^\.(cache\/|package-lock\.json$)/.test(path.slice(modules.length)) && ![...ran].some((dir) => path.startsWith(`${dir}/`))) foreign.push(path);
    } else if (!isCache(path) && !startupAt(path) && !explained(path)) spots.set(spotOf(path), Math.max(since, is.touched));
  }
  return [
    ...[...spots].slice(0, 150).map(([path, t]) => ({ kind: 'write', t, path, where: path.startsWith(`${PROJECT}/`) ? 'project' : 'home' })),
    ...(foreign.length && !events.some((e) => e.kind === 'files' && e.where === 'modules') ? [{ kind: 'files', t: Date.now(), where: 'modules', count: foreign.length, sample: foreign.slice(0, 3) }] : []),
  ];
}
