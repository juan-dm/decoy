import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildCommands, planProject, parseFiles } from '../../home/projects.js';
import { createRegistry } from '../../home/registry.js';
import { createMorning, isNews, TITLE } from '../../home/morning.js';
import { code } from '../../home/code.js';
import { judge } from '../../home/rules.js';
import { fakeInternet, startApp } from './fake.js';

const registry = () => createRegistry({ fetch: fakeInternet().fetch });
const read = (file) => readFileSync(new URL(`../../home/sample/${file}`, import.meta.url), 'utf8');
const files = (pkg, lock) => parseFiles(JSON.stringify(pkg), lock && JSON.stringify(lock));

test('the sample project: scripts first, then updates', async () => {
  const plan = await planProject(parseFiles(read('package.json'), read('package-lock.json')), registry());
  assert.equal(plan.title, 'paper-crane-shop');
  assert.deepEqual(plan.items.filter((i) => i.why === 'script').map((i) => `${i.name}@${i.to}`), ['core-js@3.38.0', 'esbuild@0.27.2', 'puppeteer@26.2.0', 'sharp@0.34.2']);
  assert.ok(plan.items.some((i) => i.name === 'tiny-invoice' && i.from === '1.4.2' && i.to === '1.4.3'));
  assert.ok(plan.items.some((i) => i.name === 'esbuild' && i.to === '0.27.7'), 'a ^0.x range stays in its minor');
  assert.equal(plan.items.length, 11);
});

test('approved scripts, aliases, git dependencies and other systems are handled', async () => {
  const plan = await planProject(files(
    { allowScripts: { esbuild: true, 'sharp@0.34.2': false }, dependencies: { esbuild: '^0.27.0', sharp: '0.34.2', colours: 'npm:chalk@^5.0.0', mine: 'github:a/b', gone: '^1.0.0' } },
    { lockfileVersion: 3, packages: {
      '': {}, 'node_modules/esbuild': { version: '0.27.7', hasInstallScript: true }, 'node_modules/sharp': { version: '0.34.2', hasInstallScript: true },
      'node_modules/colours': { name: 'chalk', version: '5.3.0' }, 'node_modules/fsevents': { version: '2.3.3', hasInstallScript: true, os: ['darwin'] },
      'node_modules/local': { resolved: 'packages/local', link: true }, 'node_modules/gone': { version: '1.0.0' },
      'node_modules/a/node_modules/core-js': { version: '3.38.0', hasInstallScript: true },
    } },
  ), registry());
  assert.deepEqual(plan.items, [
    { name: 'core-js', from: null, to: '3.38.0', why: 'script' },
    { name: 'chalk', from: '5.3.0', to: '5.6.2', why: 'update', dep: 'colours' },
  ]);
});

test('no more than twelve, and the rest are counted', async () => {
  const packages = Object.fromEntries(Array.from({ length: 15 }, (_, i) => [`node_modules/p${i}`, { version: '1.0.0', hasInstallScript: true }]));
  const plan = await planProject(files({}, { packages }), registry());
  assert.deepEqual([plan.items.length, plan.skipped, plan.packages], [12, 3, 15]);
});

test('only what stayed quiet is in the lines to paste', () => {
  const item = (name, why, level, extra = {}) => ({ name, why, level, to: '2.0.0', from: why === 'update' ? '1.0.0' : null, ...extra });
  const lines = buildCommands([
    item('a', 'update', 'quiet', { scripts: ['a'] }), item('b', 'update', 'stop'), item('c', 'script', 'quiet'), item('d', 'script', 'ask'),
    item('e', 'update', 'quiet', { dep: 'f', scripts: [] }), item('g', 'update', undefined), item('h', 'update', 'quiet', { scripts: ['d', 'x y; rm'] }),
  ]).map((c) => c.line);
  assert.deepEqual(lines, ['npm install a@2.0.0 h@2.0.0 f@npm:e@2.0.0', 'npm approve-scripts a c']);
  // A quiet update doesn't approve a package whose script asked for a second look.
  assert.deepEqual(buildCommands([item('p', 'script', 'ask'), item('p', 'update', 'quiet', { scripts: ['p'] })]).map((c) => c.line), ['npm install p@2.0.0']);
});

test('the sample project runs through, worst first', async (t) => {
  const home = await startApp();
  t.after(home.close);
  const { data } = await home.call('POST', '/api/projects', { sample: true });
  const project = await home.wait(`/api/projects/${data.id}`);
  assert.equal(project.state, 'done');
  assert.deepEqual([project.total, project.done, project.skipped], [11, 11, 0]);
  assert.equal(project.items[0].name, 'tiny-invoice');
  assert.equal(project.items[0].level, 'stop');
  assert.ok(project.items.every((i) => i.checkId && i.headline));
  assert.ok(project.commands.every((c) => !c.line.includes('tiny-invoice')));
  assert.equal((await home.call('GET', `/api/checks/${project.items[0].checkId}`)).data.verdict.level, 'stop');
});

test('files sent by a visitor are read, and bad ones refused', async (t) => {
  const home = await startApp();
  t.after(home.close);
  assert.equal((await home.call('POST', '/api/projects', { package: 'nonsense' })).status, 400);
  assert.equal((await home.call('POST', '/api/projects', {})).status, 400);
  const { data } = await home.call('POST', '/api/projects', { package: JSON.stringify({ name: 'mine', dependencies: { lodash: '^4.0.0' } }) });
  const project = await home.wait(`/api/projects/${data.id}`);
  assert.deepEqual(project.items.map((i) => [i.name, i.from, i.to]), [['lodash', null, '4.17.21']]);
});

test("a visitor's request can never reach the GitHub connector", async (t) => {
  const internet = fakeInternet({ github: () => assert.fail('the connector was called') });
  const env = { OWNER_PROJECTS: 'owner/private', GITHUB_BASE_URL: 'http://github.test', MORNING_KEY: 'k' };
  const home = await startApp({ internet, env, config: { projectsPerHour: 20 } });
  t.after(home.close);
  // The owner's own repository, asked for by a stranger: read without a login, so it is not there.
  const { data } = await home.call('POST', '/api/projects', { repo: 'owner/private' });
  const project = await home.wait(`/api/projects/${data.id}`);
  assert.equal(project.state, 'failed');
  assert.match(project.error, /public/);
  for (const repo of ['owner/..', 'owner/private/../x', 'owner/a?b', 'http://github.test/owner', '../owner/private', 'owner']) {
    assert.equal((await home.call('POST', '/api/projects', { repo })).status, 400, repo);
  }
  assert.equal((await home.call('POST', '/api/mornings', {})).status, 403);
  assert.equal((await home.call('POST', '/api/mornings', {}, { 'x-morning-key': 'wrong' })).status, 403);
  assert.ok(internet.calls.length > 0);
  for (const call of internet.calls) {
    assert.ok(call.url.startsWith('https://raw.githubusercontent.com/'), call.url);
    assert.equal(call.headers.authorization, undefined);
  }
});

/** A GitHub with two files and a list of issues. */
function fakeGithub(pkg, lock, secret = false) {
  const issues = [];
  const writes = [];
  const handler = (path, options) => {
    const method = options.method ?? 'GET';
    if (/^\/repos\/[^/]+\/[^/]+$/.test(path)) return Response.json({ private: secret });
    if (path.includes('/contents/package.json')) return new Response(JSON.stringify(pkg));
    if (path.includes('/contents/package-lock.json')) return new Response(JSON.stringify(lock));
    const body = options.body && JSON.parse(options.body);
    if (method === 'POST') { const issue = { number: issues.length + 1, state: 'open', author_association: 'OWNER', ...body }; issues.push(issue); writes.push('open'); return Response.json(issue); }
    const number = Number(/issues\/(\d+)/.exec(path)?.[1]);
    if (method === 'PATCH') { Object.assign(issues[number - 1], body); writes.push('update'); return Response.json(issues[number - 1]); }
    return Response.json(number ? issues[number - 1] : issues.filter((i) => i.state === 'open'));
  };
  return { handler, issues, writes };
}

async function morningFor(t, pkg, lock, secret, env = {}) {
  const github = fakeGithub(pkg, lock, secret);
  const home = await startApp({ internet: fakeInternet({ github: github.handler }), env: { OWNER_PROJECTS: 'me/shop', GITHUB_BASE_URL: 'http://github.test', MORNING_KEY: 'k', ...env } });
  t.after(home.close);
  return { home, github, run: () => home.app.morning.run() };
}

test('the morning opens one issue, keeps it, and respects a closed one', async (t) => {
  const { home, github, run } = await morningFor(t,
    { dependencies: { 'tiny-invoice': '^1.4.0' } }, { packages: { 'node_modules/tiny-invoice': { version: '1.4.2' } } });
  const started = await home.call('POST', '/api/mornings', {}, { 'x-morning-key': 'k' });
  assert.equal(started.status, 200);
  await run();
  assert.equal(github.issues.length, 1);
  assert.equal(github.issues[0].title, TITLE);
  assert.match(github.issues[0].body, /`tiny-invoice` `1\.4\.2` → `1\.4\.3`/);
  github.issues[0].state = 'closed';
  await run();
  assert.equal(github.issues.length, 1, 'nothing new since it was closed');
  const { data } = await home.call('GET', '/api/mornings');
  assert.equal(data.mornings[0].project, '', 'the page does not name the repository');
  assert.equal(data.mornings[0].changed[0].level, 'stop');
  assert.ok(data.mornings[0].changed[0].checkId);
  assert.deepEqual((await home.call('GET', '/api/recent')).data.checks, [], "the owner's checks are not listed");
});

test('the owner can choose to name the repository on the page', async (t) => {
  const { home, run } = await morningFor(t, { dependencies: { 'tiny-invoice': '^1.4.0' } },
    { packages: { 'node_modules/tiny-invoice': { version: '1.4.2' } } }, false, { SHOW_PROJECTS: '1' });
  await run();
  assert.equal((await home.call('GET', '/api/mornings')).data.mornings[0].project, 'me/shop');
});

test("a private project's morning reaches its owner's issue and not the public page", async (t) => {
  const { home, github, run } = await morningFor(t,
    { dependencies: { 'tiny-invoice': '^1.4.0' } }, { packages: { 'node_modules/tiny-invoice': { version: '1.4.2' } } }, true);
  await run();
  assert.equal(github.issues.length, 1);
  assert.deepEqual((await home.call('GET', '/api/mornings')).data.mornings, []);
});

test('a morning with nothing new opens nothing', async (t) => {
  const { github, run } = await morningFor(t,
    { dependencies: { lodash: '^4.17.0' } }, { packages: { 'node_modules/lodash': { version: '4.17.20' } } });
  await run();
  assert.deepEqual(github.writes, []);
});

test('package text cannot mention people or make links', () => {
  assert.equal(code('x` @everyone [a](http://e.example) #1\n`'), '`x  @everyone [a](http://e.example) #1`');
  const check = { verdict: { changes: [] } };
  assert.equal(isNews({ level: 'ask', why: 'update', from: '1' }, check), false, 'an old habit');
  assert.equal(isNews({ level: 'ask', why: 'script', from: null }, check), false);
  assert.equal(isNews({ level: 'stop', why: 'script', from: null }, check), true);
});

test('a morning that could not look says so', async () => {
  const morning = createMorning({ config: { githubBaseUrl: '', ownerProjects: ['a/b'] }, fetch: () => assert.fail('called') });
  const result = await morning.run();
  assert.equal(result.ok, false);
  assert.match(result.error, /nothing was read/);
  const broken = createMorning({ config: { githubBaseUrl: 'http://github.test', ownerProjects: ['a/b'] }, fetch: async () => new Response('', { status: 500 }) });
  assert.deepEqual((await broken.run()).projects, [{ project: 'a/b', changed: 0, error: 'GitHub returned 500' }]);
  assert.equal((await createMorning({ config: { githubBaseUrl: '', ownerProjects: [] } }).run()).ok, true);
});

test('a try that could not be made is not news for the morning issue', () => {
  const run = (version) => ({ name: 'x', version, baits: [], events: [{ kind: 'script', act: 'install', pkg: 'x', script: 'postinstall', command: 'node a.js' }] });
  const verdict = judge({ to: run('2.0.0'), from: run('1.0.0'), missed: true });
  assert.equal(verdict.level, 'ask');
  assert.equal(isNews({ level: 'ask', why: 'update', from: '1.0.0' }, { verdict }), false);
});
