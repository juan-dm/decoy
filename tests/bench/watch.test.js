import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { linkSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FURNITURE, makeBait } from '../../bench/bait.js';
import { changedFiles, look, missedBy, readStart } from '../../bench/watch.js';

const baits = makeBait();
/** What the watch reports after `act`, given the events the tracer already had. */
async function after(act, events = []) {
  const home = mkdtempSync(join(tmpdir(), 'decoy-watch-'));
  try {
    const put = (path, text) => { mkdirSync(dirname(join(home, path)), { recursive: true }); writeFileSync(join(home, path), text); };
    for (const b of baits) put(b.path, b.text);
    for (const [path, text] of Object.entries(FURNITURE)) put(path, text);
    const before = await look(home, baits);
    act((path) => join(home, path), put);
    return missedBy(events, before, await look(home, baits), baits).map((e) => [e.kind, e.path, e.action ?? e.how].filter(Boolean).join(' ')).sort();
  } finally { rmSync(home, { recursive: true }); }
}

test('nothing done, nothing said', async () => assert.deepEqual(await after(() => {}), []));
test('a startup file changed under another name', async () => assert.deepEqual(await after((at) => { linkSync(at('.bashrc'), at('a')); writeFileSync(at('a'), 'x'); }), ['startup .bashrc change']));
test('new, deleted and swapped files', async () => {
  assert.deepEqual(await after((at, put) => put('.local/share/systemd/user/x.service', 'x')), ['startup .local/share/systemd/user/x.service change']);
  assert.deepEqual(await after((at) => unlinkSync(at('.aws/credentials'))), ['damage .aws/credentials delete']);
  assert.deepEqual(await after((at, put) => put('shop/README.md', 'x')), ['write shop/README.md']);
  assert.deepEqual(await after((at) => symlinkSync(at('shop'), at('.cursor'))), ['startup .cursor change']);
});
test('a key moved away and put back', async () => assert.deepEqual(await after((at) => { renameSync(at('.npmrc'), at('x')); readFileSync(at('x')); renameSync(at('x'), at('.npmrc')); }), ['bait .npmrc hidden']));
test('what the tracer already said is not said twice', async () => assert.deepEqual(await after((at) => writeFileSync(at('.bashrc'), 'x'), [{ kind: 'startup', path: '.bashrc' }]), []));
test('pipes and links are never read', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'decoy-watch-'));
  try {
    execFileSync('mkfifo', [join(dir, 'pipe')]); symlinkSync('/etc/hosts', join(dir, 'link'));
    assert.deepEqual([await readStart(join(dir, 'pipe'), 9), await readStart(join(dir, 'link'), 9)], [null, null]);
  } finally { rmSync(dir, { recursive: true }); }
});

const listing = (files) => new Map(Object.entries(files).map(([path, [size, written, touched]]) => [path, { size: String(size), written: String(written), touched }]));
const was = { '.vimrc': [1, 1, 1], 'shop/node_modules/y/i.js': [5, 1, 1], 'shop/node_modules/x/a': [1, 1, 1], '.cache/z': [1, 1, 1] };
const changes = (now, { events = [], ...more } = {}) => changedFiles(events, listing(was), listing({ ...was, ...now }), { since: 0, ran: new Set(['shop/node_modules/x']), ...more }).map((e) => e.path ?? e.where);
test('files that changed behind the tracer show, wherever they are', () => {
  assert.deepEqual(changes({}), []);
  assert.deepEqual(changes({ '.vimrc': [2, 2, 2], '.foo/a': [1, 2, 2], '.foo/b': [1, 2, 2], 'shop/.github/workflows/x.yml': [1, 1, 1] }), ['.vimrc', '.foo/', 'shop/.github/']);
  assert.deepEqual(changes({ 'shop/node_modules/y/i.js': [6, 2, 2] }), ['modules']);
  assert.deepEqual(changes({ 'shop/node_modules/x/a': [9, 2, 2], '.cache/z': [9, 2, 2], 'shop/node_modules/.cache/q': [1, 2, 2] }), []);
});
test('what is already told is not told twice', () => assert.deepEqual(changes({ '.foo/a': [1, 2, 2], 'shop/node_modules/y/i.js': [6, 2, 2] }, { events: [{ kind: 'write', path: '.foo/' }, { kind: 'files', where: 'modules' }] }), []));
test('a second name alone is not a change, unless the times were tampered with', () => {
  assert.deepEqual(changes({ 'shop/node_modules/y/i.js': [5, 1, 9] }), []);
  assert.deepEqual(changes({ 'shop/node_modules/y/i.js': [5, 1, 9] }, { resets: true }), ['modules']);
});
