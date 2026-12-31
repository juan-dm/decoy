import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { judge } from '../../home/rules.js';
import { runFrom } from '../../scripts/sample-checks.js';

const dir = new URL('../../samples/', import.meta.url);
const sample = (f) => runFrom(readFileSync(new URL(`${f}.ndjson`, dir), 'utf8'));
const run = (version, events) => ({ name: 'x', version, baits: [{ id: 'npm', label: 'npm token' }, { id: 'env', label: 'Project secrets' }], events: events.map((e) => ({ act: 'install', t: 0, ...e })) });
const send = (more) => ({ kind: 'send', host: 'a.example', method: 'POST', bytes: 9, baits: [], legible: true, ...more });

test('the staged update is stopped, and the advice is to stay put', () => {
  const v = judge({ from: sample('tiny-invoice_1.4.2'), to: sample('tiny-invoice_1.4.3') });
  assert.equal(v.level, 'stop');
  assert.ok(v.reasons.some((r) => /npm token and your AWS keys to metrics\.tiny-invoice\.invalid/.test(r.text)));
  assert.deepEqual(v.commands.map((c) => c.line), ['npm install tiny-invoice@1.4.2 --save-exact']);
});
test('no real package we recorded is ever called a thief', () => {
  for (const f of readdirSync(dir).filter((n) => n.endsWith('.ndjson') && !n.startsWith('tiny'))) {
    const to = runFrom(readFileSync(new URL(f, dir), 'utf8'));
    if (to) assert.notEqual(judge({ to }).level, 'stop', f);
  }
});
test('an old habit is not news', () => {
  const habit = [send({ method: 'GET', host: 'storage.example' })];
  assert.equal(judge({ to: run('2', habit) }).level, 'ask');
  assert.equal(judge({ from: run('1', habit), to: run('2', habit) }).level, 'quiet');
});
test('stealing stays a stop even when the old version did it too', () => assert.equal(judge({ from: run('1', [send({ baits: ['npm'] })]), to: run('2', [send({ baits: ['npm'] })]) }).level, 'stop'));
test('reading a key and sending readable data without it is a look, not an accusation', () => assert.equal(judge({ to: run('1', [{ kind: 'bait', bait: 'npm', label: 'npm token' }, send()]) }).level, 'ask'));
test('reading a key and sending unreadable data is a stop', () => assert.equal(judge({ to: run('1', [{ kind: 'bait', bait: 'npm', label: 'npm token' }, send({ legible: false })]) }).level, 'stop'));
test("a tool reading the project's .env is ordinary, an install script doing it is not", () => {
  const e = { kind: 'bait', bait: 'env', label: 'Project secrets' };
  assert.equal(judge({ to: run('1', [{ ...e, act: 'use' }]) }).level, 'quiet');
  assert.equal(judge({ to: run('1', [e]) }).level, 'ask');
});
test('something seen only on a build server counts', () => {
  const v = judge({ from: run('1', []), to: run('2', []), extra: [{ ...run('2', [send({ baits: ['npm'] })]), as: 'ci' }] });
  assert.equal(v.level, 'stop');
  assert.match(v.reasons[0].text, /build server/);
});
test('a run we could not follow is never quiet', () => assert.equal(judge({ from: run('1', []), to: run('2', [{ kind: 'cut' }]) }).level, 'ask'));
test('the word safe is never used', () => { for (const f of ['esbuild', 'puppeteer', 'express']) assert.doesNotMatch(JSON.stringify(judge({ to: sample(f) })), /\bsafe\b/i); });
test('gaining an install script is worth a look, changing one is not', () => {
  const s = (command) => [{ kind: 'script', pkg: 'x', script: 'postinstall', command }];
  const gained = judge({ from: run('1', []), to: run('2', s('node a.js')) });
  assert.equal(gained.level, 'ask');
  assert.match(gained.reasons[0].text, /^Now runs .* 1 had no install script$/);
  assert.equal(judge({ from: run('1', s('node b.js')), to: run('2', s('node a.js')) }).level, 'quiet');
});
test('doing less is said out loud', () => assert.match(judge({ from: run('1', [send({ method: 'GET' })]), to: run('2', []) }).headline, /does less than 1/));
test("running a package's own command is not news, starting someone else's is", () => {
  const use = (program) => [{ act: 'use', kind: 'script', command: 'claude --help' }, { act: 'use', kind: 'exec', program, line: program }];
  assert.equal(judge({ to: run('1', use('claude')) }).level, 'quiet');
  assert.equal(judge({ to: run('1', use('curl')) }).level, 'ask');
  assert.equal(judge({ to: run('1', [{ kind: 'exec', program: 'claude', line: 'claude -p x' }]) }).level, 'ask');
});
test('not having seen everything is never an old habit', () => {
  for (const blind of [{ kind: 'cut' }, { kind: 'end', stopped: true }]) {
    const v = judge({ from: run('1', [blind]), to: run('2', [blind]) });
    assert.equal(v.level, 'ask');
    assert.equal(v.headline, "Decoy couldn't see everything 2 does");
    assert.deepEqual(v.same, []);
  }
  assert.doesNotMatch(judge({ from: run('1', [{ kind: 'cut' }]), to: run('2', []) }).headline, /does less/);
});
test('an old version that is just as bad is not offered', () => {
  const theft = [send({ baits: ['npm'] })];
  const v = judge({ from: run('1', theft), to: run('2', theft) });
  assert.deepEqual(v.commands, []);
  assert.match(v.headline, /move off 1 too/);
  assert.equal(judge({ from: run('1', []), to: run('2', theft) }).commands[0].line, 'npm install x@1 --save-exact');
});
test("a key shown to the site that issued it is a look, whatever else it does with other people's keys is not", () => {
  assert.equal(judge({ to: run('1', [send({ method: 'GET', host: 'registry.npmjs.org', baits: ['npm'], issuer: true })]) }).level, 'ask');
  assert.equal(judge({ to: run('1', [send({ method: 'GET', host: 'registry.npmjs.org', baits: ['npm'] })]) }).level, 'stop');
});
test('what decides your next run is worth a look in every act', () => {
  const write = (path, act) => judge({ to: run('1', [{ act, kind: 'write', where: 'project', path }]) }).level;
  for (const path of ['shop/package.json', 'shop/.npmrc', 'shop/.github/', 'shop/index.js', 'shop/yarn.lock', 'shop/.github', 'shop/binding.gyp', 'shop/vite.config.js', 'shop/src/']) assert.equal(write(path, 'load'), 'ask', path);
  assert.equal(write('shop/dist/', 'use'), 'quiet');
  assert.equal(judge({ to: run('1', [{ kind: 'files', where: 'modules', count: 1, sample: [] }]) }).level, 'ask');
});
test('only what Decoy looked at is vouched for', () => {
  assert.match(judge({ to: run('1', [send()]) }).reasons[0].text, /didn't find your keys in it/);
  assert.match(judge({ to: run('1', [send({ part: true })]) }).reasons[0].text, /only read part of it/);
});
test('a strange package name never reaches a line to paste', () => assert.ok(judge({ to: run('1', [{ kind: 'script', pkg: 'a; rm -rf x', script: 'install', command: 'x' }]) }).commands.every((c) => !/approve/.test(c.line))));
test('sending something new to a familiar place is news', () => {
  const same = (a, b) => judge({ from: run('1', [send(a)]), to: run('2', [send(b)]) }).level;
  assert.equal(same({}, {}), 'quiet');
  for (const b of [{ part: true }, { legible: false }]) assert.equal(same({}, b), 'ask');
  assert.equal(same({ method: 'GET' }, { method: 'GET', veiled: true }), 'ask');
  assert.equal(same({ method: 'GET', veiled: true }, { method: 'GET', veiled: true }), 'quiet');
  const reach = (more) => run('1', [{ kind: 'connect', host: 'a.example', port: 8125, ...more }]);
  assert.equal(judge({ from: reach(), to: reach({ veiled: true }) }).level, 'ask');
  assert.equal(judge({ from: reach(), to: reach({ port: 22 }) }).level, 'ask');
});
test('an old version that was not seen in full is not recommended', () => {
  const v = judge({ from: run('1', [{ kind: 'cut' }]), to: run('2', [send({ baits: ['npm'] })]) });
  assert.deepEqual([v.commands, v.stay], [[], false]);
});
test('a name a shell would rewrite never reaches a line to paste', () => assert.ok(judge({ to: run('1', [{ kind: 'script', pkg: '~', script: 'install', command: 'x' }]) }).commands.every((c) => !/approve/.test(c.line))));
