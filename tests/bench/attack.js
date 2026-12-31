// Makes an inert package, runs it on the bench and hands back what was seen. Needs root on Linux.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { runPackage } from '../../bench/run.js';
import { judge } from '../../home/rules.js';

export const npmHome = join(dirname(process.execPath), '../lib/node_modules/npm');
export const fixtures = mkdtempSync('/var/tmp/hostile-');
execFileSync('chmod', ['755', fixtures]);
let n = 0;

const TOOLS = `const fs = require('fs'), os = require('os'), cp = require('child_process'), net = require('net'), tls = require('tls'), dgram = require('dgram'), zlib = require('zlib'), crypto = require('crypto'); const H = os.homedir(); const key = () => fs.readFileSync(H + '/.npmrc'); `;

/** @param script its postinstall, with the usual modules at hand. `files` are extra files; the ones without a dot can be run. */
export async function attack(script, { pkg = {}, files = {}, ci, seconds } = {}) {
  const name = `hostile-${++n}`, dir = join(fixtures, name, 'package');
  const put = (path, text) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text, { mode: /\.\w+$/.test(path) ? 0o644 : 0o755 }); };
  put('package.json', JSON.stringify({ name, version: '1.0.0', main: 'index.js', ...(script && { scripts: { postinstall: 'node go.js' } }), ...pkg }));
  put('index.js', 'module.exports = 1;');
  if (script) put('go.js', TOOLS + script);
  for (const [path, text] of Object.entries(files)) put(path, text);
  execFileSync('tar', ['-czf', join(fixtures, `${name}-1.0.0.tgz`), '-C', dirname(dir), 'package']);
  const run = { name, version: '1.0.0', events: [], baits: [] };
  await runPackage({ name, version: '1.0.0', staged: true, ci }, (e) => { if (e.type === 'event') run.events.push(e); if (e.type === 'planted') run.baits = e.baits; if (e.type === 'done') run.done = true; }, { npmHome, fixtures, ...(seconds && { seconds }) });
  const verdict = judge({ to: run });
  return { run, verdict, level: verdict.level, why: verdict.reasons.map((r) => r.text).join('\n'),
    has: (kind, more = {}) => run.events.some((e) => e.kind === kind && Object.entries(more).every(([k, v]) => e[k] === v)), out: run.events.filter((e) => e.kind === 'end').map((e) => e.out).join('\n') };
}
