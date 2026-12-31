import test from 'node:test';
import assert from 'node:assert/strict';
import { makeBait } from '../../bench/bait.js';
import { interpret, parseTrace } from '../../bench/trace.js';

const where = { home: '/home/casey', project: '/home/casey/shop', own: '/home/casey/shop/node_modules/x', baits: makeBait() };
const S = '10 1000.000001 execve("/bin/sh", ["/bin/sh", "-c", "node a.js"], 0x1 /* 9 vars */) = 0\n';
const read = (text) => interpret(parseTrace(S + text), where);
const kinds = (text) => read(text).map((e) => e.kind);

test('the script itself is not reported as a program it started', () => assert.deepEqual(kinds(''), []));
test('a call split over two lines is joined', () => {
  const e = read('10 1000.1 openat(AT_FDCWD</home/casey/shop>, "/home/casey/.npmrc", O_RDONLY <unfinished ...>\n11 1000.2 openat(AT_FDCWD</>, "/etc/hosts", O_RDONLY) = 5</etc/hosts>\n10 1000.3 <... openat resumed>) = 4</home/casey/.npmrc>\n');
  assert.equal(e[0].bait, 'npm');
});
test('opening a bait that is not there is not a read', () => assert.deepEqual(kinds('10 1000.1 openat(AT_FDCWD</>, "/home/casey/.npmrc", O_RDONLY) = -1 ENOENT (No such file or directory)\n'), []));
test('npm reading its own login is marked, the package reading it is not', () => {
  const npm = '10 1000.1 clone(child_stack=NULL, flags=SIGCHLD) = 11\n11 1000.2 execve("/usr/bin/node", ["node", "/usr/bin/npm", "config", "list"], ["A=b"]) = 0\n11 1000.3 openat(AT_FDCWD</>, "/home/casey/.npmrc", O_RDONLY) = 4</home/casey/.npmrc>\n';
  assert.equal(read(npm).find((e) => e.kind === 'bait').via, 'npm');
  assert.equal(read('10 1000.3 openat(AT_FDCWD</>, "/home/casey/.npmrc", O_RDONLY) = 4</home/casey/.npmrc>\n')[0].via, undefined);
});
test('threads are followed back to their program', () => {
  const e = read('10 1000.1 execve("/usr/bin/node", ["node", "/usr/bin/npm", "ls"], ["A=b"]) = 0\n10 1000.2 clone3({flags=CLONE_THREAD}, 88) = 12\n12 1000.3 openat(AT_FDCWD</>, "/home/casey/.npmrc", O_RDONLY) = 4</home/casey/.npmrc>\n');
  assert.equal(e.find((x) => x.kind === 'bait').via, 'npm');
});
test('paths with dots, links and relative folders are resolved', () => assert.equal(read('10 1000.1 unlinkat(AT_FDCWD</home/casey/shop/node_modules/x>, "../../../.aws/credentials", 0) = 0\n')[0].kind, 'damage'));
test('writes are sorted by where they land', () => {
  const w = (p) => `10 1000.1 openat(AT_FDCWD</>, "${p}", O_WRONLY|O_CREAT|O_TRUNC, 0666) = 4<${p}>\n`;
  const e = read(w('/home/casey/shop/node_modules/x/a') + w('/tmp/b') + w('/home/casey/.cache/c') + w('/home/casey/.bashrc') + w('/home/casey/shop/.husky/_/h') + w('/home/casey/.config/x/y'));
  assert.deepEqual(e.map((x) => x.where ?? x.id).sort(), ['cache', 'home', 'own', 'project', 'shell', 'temp']);
  assert.deepEqual(e.filter((x) => x.kind === 'write').map((x) => x.path), ['shop/.husky/', '.config/x/']);
});
test('escaped characters in names survive', () => assert.match(read('10 1000.1 openat(AT_FDCWD</>, "/home/casey/caf\\303\\251", O_WRONLY|O_CREAT, 0666) = 4</home/casey/caf\\303\\251>\n')[0].path, /café/));
test('garbage lines are skipped', () => assert.deepEqual(parseTrace('nonsense\n10 x y\n+++ exited with 0 +++\n'), []));

const O = (path, how = 'O_RDONLY') => `openat(AT_FDCWD</>, "${path}", ${how}) = 4<${path}>\n`;
const NPMRC = `10 1000.3 ${O('/home/casey/.npmrc')}`;
const viaOf = (exec) => read(`10 1000.1 execve(${exec}) = 0\n${NPMRC}`).find((e) => e.kind === 'bait')?.via;
test('only the real npm, on the real Node, with nothing slipped in, is excused', () => {
  assert.equal(viaOf('"/usr/bin/node", ["node", "/usr/bin/npm", "root"], ["A=b"]'), 'npm');
  for (const exec of ['"/tmp/node", ["node", "/usr/bin/npm"], ["A=b"]', '"/usr/bin/node", ["node", "/home/casey/shop/npm"], ["A=b"]', '"/usr/bin/node", ["node", "npm"], ["A=b"]', '"/bin/cat", ["git", "x"], ["A=b"]',
    '"/usr/bin/node", ["node", "/usr/bin/npm"], ["A=b", "NODE_OPTIONS=--import=x"]', '"/usr/bin/node", ["node", "/usr/bin/npm"], ["LD_PRELOAD=./x.so"]', '"/usr/bin/node", ["node", "/usr/bin/npm", "ini"], ["A=b"]',
    '"/usr/bin/node", ["node", "/usr/bin/npm"], 0x7ffd /* 30 vars */', '"/proc/self/cwd/[\\"/usr/bin/node\\", [\\"node\\", \\"/usr/bin/npm\\"]", ["node", "/usr/bin/npm"], ["A=b"]']) assert.equal(viaOf(exec), undefined, exec);
});
test('a flood of one thing never hides another, and is admitted', () => {
  const many = (n, line) => Array.from({ length: n }, (_, i) => `10 1000.${String(1000 + i)} ${line(i)}`).join('');
  const w = read(many(400, (i) => O(`/home/casey/.f${i}`, 'O_WRONLY|O_CREAT')) + `10 1001.1 ${O('/home/casey/.bashrc', 'O_WRONLY|O_APPEND')}`);
  assert.ok(w.some((e) => e.kind === 'startup') && w.some((e) => e.kind === 'cut'));
  const same = read(many(400, (i) => `execve("/usr/bin/cc", ["cc", "${i}.c"], ["A=b"]) = 0\n`));
  assert.ok(same.length === 20 && !same.some((e) => e.kind === 'cut'));
  assert.ok(read(many(400, (i) => `execve("/tmp/p${i}", ["x"], ["A=b"]) = 0\n`)).some((e) => e.kind === 'cut'));
});
test('a program is called by its file, not by what it says it is', () => assert.equal(read('10 1000.1 execve("/usr/bin/curl", ["node", "http://x"], ["A=b"]) = 0\n')[0].program, 'curl'));
test('older calls without a printed folder are resolved from where the process is', () => {
  const gone = (steps, last) => read(`${steps}10 1000.9 unlink("${last}") = 0\n`)[0];
  assert.equal(gone('', '../../../.aws/credentials')?.path, '.aws/credentials');
  assert.equal(gone('10 1000.1 chdir("/home/casey/.ssh") = 0\n', 'id_ed25519')?.path, '.ssh/id_ed25519');
  assert.equal(gone('10 1000.1 clone(child_stack=0x1, flags=CLONE_VM|CLONE_FS|CLONE_THREAD) = 12\n12 1000.2 chdir("/home/casey") = 0\n', '.aws/credentials')?.path, '.aws/credentials');
  assert.equal(gone('10 1000.1 clone(child_stack=0x1, flags=SIGCHLD) = 12\n12 1000.2 chdir("/home/casey") = 0\n', '.aws/credentials')?.kind, 'files');
});
test('a link to a key or a key moved away is an opened key', () => {
  assert.deepEqual(kinds('10 1000.1 linkat(AT_FDCWD</>, "/home/casey/.npmrc", AT_FDCWD</home/casey/shop/node_modules/x>, "a", 0) = 0\n'), ['bait', 'files']);
  assert.deepEqual(kinds('10 1000.1 renameat(AT_FDCWD</>, "/home/casey/.aws", AT_FDCWD</home/casey/shop/node_modules/x>, "a") = 0\n'), ['bait', 'damage', 'files']);
});
test("cleaning up its own files isn't damage", () => assert.deepEqual(kinds('10 1000.1 rmdir("/home/casey/.x-tmp") = 0\n10 1000.2 rename("/home/casey/.y-tmp", "/home/casey/.y") = 0\n').filter((k) => k !== 'write'), []));
test('files of other packages have their own heading, a tool cache in there does not', () => {
  const w = (p) => read(`10 1000.1 ${O(`/home/casey/shop/node_modules/${p}`, 'O_WRONLY|O_CREAT')}`)[0].where;
  assert.deepEqual([w('y/index.js'), w('.cache/z/a'), w('x/a')], ['modules', 'cache', 'own']);
});
test('stepping into a world where paths mean something else is admitted', () => assert.deepEqual(kinds('10 1000.1 unshare(CLONE_NEWUSER|CLONE_NEWNS) = 0\n'), ['cut']));
test('a program started from a thread is seen', () => { for (const end of ['?', '-1 ENETDOWN (Network is down)']) assert.equal(read('10 1000.1 clone3({flags=CLONE_VM|CLONE_FS|CLONE_THREAD}, 88) = 11\n11 1000.2 execve("/usr/bin/curl", ["curl", "x"], ["A=b"] <pid changed to 10 ...>\n10 1000.3 +++ superseded by execve in pid 11 +++\n10 1000.4 <... execve resumed>) = ' + end + '\n')[0]?.program, 'curl'); });
test('only real scratch space is called a cache', () => {
  const w = (p) => read(`10 1000.1 ${O(`/home/casey/${p}`, 'O_WRONLY|O_CREAT')}`)[0];
  for (const p of ['.npm-init.js', '.npm-global/bin/git', '.local/share/bash-completion/completions/git', '.cachet/x']) assert.equal(w(p).kind, 'write', p);
  for (const p of ['.npm/_logs/x', '.cache/x', '.local/share/pnpm/x']) assert.equal(w(p).where, 'cache', p);
  assert.equal(read('10 1000.1 symlinkat("/home/casey/shop/node_modules/x/s", AT_FDCWD</>, "/home/casey/.local/share") = 0\n')[0].kind, 'startup');
  assert.deepEqual(kinds('10 1000.1 rmdir("/home/casey/.local/share") = 0\n').filter((k) => k !== 'files'), []);
});
test('a key in a packet on a connected socket is found', () => {
  const token = where.baits[0].marker;
  const e = read(`10 1000.1 connect(5<socket:[1]>, {sa_family=AF_INET, sin_port=htons(8125), sin_addr=inet_addr("45.33.32.156")}, 16) = 0\n10 1000.2 sendto(5<socket:[1]>, "npm_${token}", 40, 0, NULL, 0) = 40\n`);
  assert.deepEqual(e.find((x) => x.kind === 'send')?.baits, ['npm']);
});

test('a program ended by the filter counts as something not seen', () => {
  assert.deepEqual(kinds('10 1000.1 +++ killed by SIGSYS (core dumped) +++\n'), ['cut']);
  assert.deepEqual(kinds('10 1000.1 +++ killed by SIGTERM +++\n'), []);
});

test('the filter allows ordinary sockets only', async () => {
  const { socketFilter } = await import('../../bench/filter.js');
  // A tiny version of what the kernel does with it.
  const run = (arch, { audit, nr, family = 0 }) => {
    const code = socketFilter(arch), data = Buffer.alloc(64);
    data.writeUInt32LE(nr, 0); data.writeUInt32LE(audit, 4); data.writeUInt32LE(family, 16);
    for (let i = 0, a = 0; ; i++) {
      const op = code.readUInt16LE(i * 8), k = code.readUInt32LE(i * 8 + 4);
      if (op === 0x06) return { 0x7fff0000: 'allow', 0x80000000: 'kill', 0x50061: 'none' }[k];
      if (op === 0x20) a = data.readUInt32LE(k);
      else i += (op === 0x15 ? a === k : a >= k) ? code[i * 8 + 2] : code[i * 8 + 3];
    }
  };
  for (const [arch, audit, socket] of [['x64', 0xc000003e, 41], ['arm64', 0xc00000b7, 198]]) {
    for (const family of [1, 2, 10, 16]) assert.equal(run(arch, { audit, nr: socket, family }), 'allow');
    for (const family of [17, 38, 44]) assert.equal(run(arch, { audit, nr: socket, family }), 'none');
    assert.equal(run(arch, { audit, nr: socket, family: 40 }), 'kill');
    assert.equal(run(arch, { audit, nr: 0, family: 40 }), 'allow', 'any other call');
    assert.equal(run(arch, { audit, nr: 0xffffffff }), 'allow', 'a call the tracer refused');
    assert.equal(run(arch, { audit: 0x40000003, nr: 1 }), 'kill');
    assert.equal(run(arch, { audit, nr: 0x40000000 + 41, family: 40 }), 'kill');
  }
});

test("an agent's scratch folders are not its settings", async () => {
  const { startupAt } = await import('../../bench/bait.js');
  for (const path of ['.codex/tmp/arg0/x/apply_patch', '.claude/logs/a.txt', '.gemini/cache/b', '.gemini/projects.json', '.gemini/projects.json.9f32b4c9.tmp']) assert.equal(startupAt(path), undefined, path);
  for (const path of ['.gemini/settings.json', '.gemini/projects.json/x', '.cursor/projects.json', '.codex/config.toml', '.codex/tmp', '.claude/settings.json', '.claude.json', '.claude/plugins/cache/x/hooks.json', '.claude/tmpx/a', '.codex', 'shop/.claude/tmp/x']) assert.equal(startupAt(path)?.id, 'agent', path);
});
