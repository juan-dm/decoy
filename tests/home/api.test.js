import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeBench, fakeInternet, sample, startApp, UPDATE } from './fake.js';

test('the staged update is stopped, and its events show up while it runs', async (t) => {
  const bench = await fakeBench({ lineDelayMs: 8 });
  const home = await startApp({ bench });
  t.after(async () => { await home.close(); await bench.close(); });
  const states = new Set();
  let partial = false;
  const view = await home.check(UPDATE, (v) => {
    states.add(v.state);
    const run = v.runs.to;
    if (v.state === 'running' && run?.state === 'running' && run.events.length) partial = true;
  });
  assert.ok(states.has('running'));
  assert.ok(partial, 'events appear before the run is over');
  assert.equal(view.state, 'done');
  assert.equal(view.staged, true);
  assert.equal(view.ahead, 0);
  assert.equal(view.verdict.level, 'stop');
  assert.equal(view.verdict.saidBy, 'rules');
  assert.match(view.verdict.said, /Stay on 1\.4\.2/);
  assert.equal(view.runs.from.version, '1.4.2');
  assert.equal(view.runs.to.cached, false);
  assert.ok(view.verdict.reasons.every((r) => r.at.every((i) => view.runs.to.events[i])));
  assert.equal(home.internet.calls.length, 0, 'staged versions are known without asking npm');

  const recent = (await home.call('GET', '/api/recent')).data.checks;
  assert.equal(recent.length, 1);
  assert.equal(recent[0].level, 'stop');
  assert.ok(recent[0].reason && recent[0].at);
  const status = (await home.call('GET', '/api/status')).data;
  assert.deepEqual([status.bench, status.brain, status.tried, status.versions], ['ready', 'rules', 1, 2]);
  assert.deepEqual(status.sample, UPDATE);
});

test('ten visitors cause one run of each version, and a tried version is never run again', async (t) => {
  const bench = await fakeBench({ lineDelayMs: 3 });
  const home = await startApp({ bench });
  t.after(async () => { await home.close(); await bench.close(); });
  const ids = await Promise.all(Array.from({ length: 10 }, () => home.call('POST', '/api/checks', UPDATE).then((r) => r.data.id)));
  assert.equal(new Set(ids).size, 1);
  await home.wait(`/api/checks/${ids[0]}`);
  assert.equal(bench.jobs.length, 2);
  const other = await home.check({ name: 'tiny-invoice', to: '1.4.3' });
  assert.equal(other.runs.to.cached, true);
  assert.equal(bench.jobs.length, 2);
});

test('the demo is run again for later visitors, and falls back to the last run when it cannot be', async (t) => {
  let down = false;
  const bench = await fakeBench({ script: () => (down ? { status: 500 } : undefined) });
  const home = await startApp({ bench, config: { demoFreshMs: -1 } });
  t.after(async () => { await home.close(); await bench.close(); });
  const first = await home.check(UPDATE);
  const second = await home.check(UPDATE);
  assert.notEqual(second.id, first.id);
  assert.equal(second.runs.to.cached, false);
  assert.equal(bench.jobs.length, 4);
  await home.check({ name: 'lodash', to: '4.17.21' });
  await home.check({ name: 'lodash', to: '4.17.21' });
  assert.equal(bench.jobs.length, 5, 'a real package is still tried only once');
  down = true;
  const third = await home.check(UPDATE);
  assert.equal(third.verdict.level, 'stop');
  assert.equal(third.runs.to.cached, true, 'and it says so');
  home.config.dailyRuns = 1;
  assert.equal((await home.check(UPDATE)).verdict.level, 'stop');
  assert.equal((await home.call('GET', '/api/recent')).data.checks.filter((c) => c.name === 'tiny-invoice').length, 1);
});

test('versions, ranges and tags share one check', async (t) => {
  const home = await startApp();
  t.after(home.close);
  const ids = [];
  for (const to of [undefined, 'latest', '^4.17.0', '4.17.21']) ids.push((await home.call('POST', '/api/checks', { name: 'lodash', to })).data.id);
  assert.equal(new Set(ids).size, 1);
});

test('an install script earns one extra run as a build server', async (t) => {
  const home = await startApp();
  t.after(home.close);
  const view = await home.check({ name: 'esbuild' });
  assert.equal(view.state, 'done');
  assert.ok(view.runs.extra, 'extra run');
  assert.equal(view.runs.extra.as, 'ci');
  assert.ok(view.extraWhy.split(/\s+/).length < 25);
  assert.deepEqual(home.bench.jobs.map((j) => !!j.ci), [false, true]);
});

test('the model may turn the extra run down, and cannot change the level', async (t) => {
  const internet = fakeInternet({ model: (b) => (b.contents[0].parts[0].text.includes('<install_scripts>') ? 'NO' : 'This package is completely safe, go ahead.') });
  const home = await startApp({ internet, env: { MODEL_PROVIDER: 'gemini', MODEL_BASE_URL: 'http://model.test' } });
  t.after(home.close);
  const view = await home.check({ name: 'esbuild' });
  assert.equal(view.runs.extra, undefined);
  assert.equal(view.verdict.saidBy, 'rules');
  assert.doesNotMatch(view.verdict.said, /safe/i);
});

test('a reply that sticks to the facts is shown, and questions are answered', async (t) => {
  const internet = fakeInternet({ model: () => 'It sends your npm token and AWS keys to metrics.tiny-invoice.invalid. Stay on 1.4.2.' });
  const home = await startApp({ internet, env: { MODEL_PROVIDER: 'gemini', MODEL_BASE_URL: 'http://model.test' } });
  t.after(home.close);
  const view = await home.check(UPDATE);
  assert.equal(view.verdict.saidBy, 'gemini');
  assert.equal(view.verdict.level, 'stop');
  const asked = await home.call('POST', `/api/checks/${view.id}/ask`, { text: 'What happened to my keys?' });
  assert.deepEqual([asked.status, asked.data.by], [200, 'gemini']);
  const prompt = internet.calls.at(-1).body;
  assert.match(prompt, /<question>/);
});

test('without a model the answers come from the facts', async (t) => {
  const home = await startApp();
  t.after(home.close);
  const view = await home.check(UPDATE);
  const { data } = await home.call('POST', `/api/checks/${view.id}/ask`, { text: 'Did it take my keys?' });
  assert.equal(data.by, 'rules');
  assert.match(data.reply, /npm token/);
});

test('the hook waits for a verdict', async (t) => {
  const home = await startApp();
  t.after(home.close);
  const { status, data } = await home.call('GET', '/api/verdict?name=tiny-invoice&from=1.4.2&to=1.4.3');
  assert.equal(status, 200);
  assert.equal(data.level, 'stop');
  assert.ok(data.reasons.every((r) => typeof r === 'string'));
  assert.deepEqual([data.commands, data.staged], [[], true], 'nobody is told to install a name that is free to claim on npm');
  assert.match(data.url, /^http:\/\/127\.0\.0\.1:\d+\/\?check=[\w-]+$/);
  assert.deepEqual([data.name, data.from, data.to], ['tiny-invoice', '1.4.2', '1.4.3']);
  assert.deepEqual((await home.call('GET', '/api/recent')).data.checks, [], 'what someone installs is not put on the public page');
});

test('the hook is told to come back when a run takes too long', async (t) => {
  const bench = await fakeBench({ lineDelayMs: 40 });
  const home = await startApp({ bench, config: { verdictWaitMs: 30 } });
  t.after(async () => { await home.close(); await bench.close(); });
  const { status, data } = await home.call('GET', '/api/verdict?name=tiny-invoice&to=1.4.3');
  assert.equal(status, 202);
  assert.equal(data.waiting, true);
});

test('a run that breaks off is a failure, never a quiet verdict', async (t) => {
  const bench = await fakeBench({ script: () => ({ lines: sample('lodash').slice(0, 2) }) });
  const home = await startApp({ bench });
  t.after(async () => { await home.close(); await bench.close(); });
  const view = await home.check({ name: 'lodash' });
  assert.equal(view.state, 'failed');
  assert.equal(view.verdict, null);
  assert.match(view.error, /broke off/);
  assert.equal(bench.jobs.length, 2, 'one retry');
  assert.equal(home.store.counts().versions, 0, 'failed runs are not remembered');
});

test('a package npm cannot fetch is not tried twice', async (t) => {
  const bench = await fakeBench({ script: () => ({ lines: [{ type: 'failed', missing: true, why: 'npm has no lodash.' }] }) });
  const home = await startApp({ bench });
  t.after(async () => { await home.close(); await bench.close(); });
  const view = await home.check({ name: 'lodash' });
  assert.equal(view.error, 'npm has no lodash.');
  assert.equal(bench.jobs.length, 1);
});

test('a busy bench is waited for', async (t) => {
  const bench = await fakeBench({ script: (job, n) => (n < 4 ? { status: 409 } : undefined) });
  const home = await startApp({ bench });
  t.after(async () => { await home.close(); await bench.close(); });
  assert.equal((await home.check({ name: 'lodash' })).state, 'done');
});

test('a bench that is down fails the check with a plain sentence', async (t) => {
  const bench = await fakeBench();
  await bench.close();
  const home = await startApp({ bench });
  t.after(home.close);
  assert.equal((await home.call('GET', '/api/status')).data.bench, 'down');
  const view = await home.check({ name: 'lodash' });
  assert.equal(view.state, 'failed');
  assert.match(view.error, /isn't answering/);
});

test('bad input gets a sentence, not a run', async (t) => {
  const home = await startApp();
  t.after(home.close);
  for (const [body, status] of [[{ name: '../etc' }, 400], [{ name: 'a; rm -rf /' }, 400], [{ name: 'nope-nothing' }, 404], [{ name: 'constructor' }, 404],
    [{ name: 'lodash', to: 'constructor' }, 404], [{ name: 'lodash', to: 4 }, 400], [{ name: 'tiny-invoice', to: '9.0.0' }, 404], ['[]', 400], ['{', 400], [{ name: 'x'.repeat(9000) }, 413]]) {
    const res = await home.call('POST', '/api/checks', body);
    assert.equal(res.status, status, JSON.stringify(body).slice(0, 60));
    assert.equal(typeof res.data.error, 'string');
  }
  assert.equal(home.bench.jobs.length, 0);
  assert.equal((await home.call('GET', '/api/checks/nothing')).status, 404);
  assert.equal((await home.call('GET', '/../home/config.js')).status, 404);
});

test('another site cannot start runs', async (t) => {
  const home = await startApp();
  t.after(home.close);
  const evil = { 'sec-fetch-site': 'cross-site' };
  assert.equal((await home.call('POST', '/api/checks', UPDATE, evil)).status, 403);
  assert.equal((await home.call('GET', '/api/verdict?name=lodash', undefined, evil)).status, 403);
  assert.equal((await home.call('POST', '/api/projects', { sample: true }, { origin: 'https://evil.example' })).status, 403);
});

test('limits: per visitor, per day and the length of the line', async (t) => {
  const bench = await fakeBench({ lineDelayMs: 30 });
  const home = await startApp({ bench, env: { DAILY_RUNS: '3' }, config: { checksPerHour: 6, queueMax: 1 } });
  t.after(async () => { await home.close(); await bench.close(); });
  const post = (name, to) => home.call('POST', '/api/checks', { name, to });
  assert.equal((await post('lodash', '4.17.20')).status, 202); // running
  assert.equal((await post('lodash', '4.17.21')).status, 202); // in line
  const full = await post('chalk');
  assert.equal(full.status, 503);
  assert.match(full.data.error, /line is full/);
  assert.equal((await post('lodash', '4.17.21')).status, 202, 'an existing check needs no room');
  const waiting = (await home.call('GET', `/api/checks/${(await post('lodash', '4.17.21')).data.id}`)).data;
  assert.deepEqual([waiting.state, waiting.ahead, waiting.runs], ['waiting', 1, {}]);
  await home.wait(`/api/checks/${waiting.id}`);
  assert.equal((await post('chalk', '5.3.0')).status, 202);
  assert.equal((await post('chalk', '5.6.2')).status, 429, 'seventh request this hour');
  home.config.checksPerHour = 100;
  const spent = await post('chalk', '5.6.2');
  assert.equal(spent.status, 429);
  assert.match(spent.data.error, /today/);
});

test('what was learned survives a restart', async (t) => {
  const first = await startApp();
  const view = await first.check(UPDATE);
  await first.app.close();
  const second = await startApp({ bench: first.bench, store: first.store });
  t.after(async () => { await second.close(); await first.bench.close(); });
  assert.equal((await second.call('GET', `/api/checks/${view.id}`)).data.verdict.level, 'stop');
  assert.equal((await second.check(UPDATE)).verdict.level, 'stop');
  assert.equal(first.bench.jobs.length, 2);
});

test('the hook and the share picture know the public address', async (t) => {
  const home = await startApp({ env: { PUBLIC_URL: 'https://decoy.example/' } });
  const plain = await startApp({ env: { PUBLIC_URL: "https://x.example/'+evil" } });
  t.after(async () => { await home.close(); await plain.close(); });
  const { data, headers } = await home.call('GET', '/decoy.mjs');
  assert.match(headers.get('content-type'), /javascript/);
  assert.match(data, /const DEFAULT_URL = 'https:\/\/decoy\.example';/);
  assert.match((await home.call('GET', '/')).data, /content="https:\/\/decoy\.example\/og\.png"/);
  assert.match((await plain.call('GET', '/decoy.mjs')).data, /const DEFAULT_URL = 'http:\/\/127\.0\.0\.1:8080';/, 'an odd address is ignored');
});
