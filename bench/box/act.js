// Runs as root inside the sealed space and never loads package code itself. Each script goes through npm's own
// script runner, with a shell that puts the script (and only the script) under the tracer as an ordinary user.
import { createRequire } from 'node:module';
import children from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [act, root, shell, npmHome, target] = process.argv.slice(2);

// npm's runner keeps all output in memory, so a package that prints without end would fill the machine. This keeps the
// pipes a script normally gets, and only the last bit of what comes out of them.
const spawn = children.spawn;
let printed = '';
children.spawn = (...args) => {
  const child = spawn(...args);
  for (const pipe of [child.stdout, child.stderr]) pipe?.on('data', (data) => { printed = (printed + data.subarray(-6000).toString('utf8')).slice(-1500); });
  child.stdout = child.stderr = null;
  return child;
};
const load = createRequire(join(npmHome, 'package.json'))('@npmcli/run-script');
const runScript = load.default ?? load;
const say = (entry) => console.log(JSON.stringify(entry));

async function go(about, options) {
  say({ start: about, t: Date.now() });
  printed = '';
  const end = (how) => say({ end: about, t: Date.now(), ...how, out: printed });
  try {
    const { code } = await runScript({ scriptShell: shell, stdio: 'pipe', ...options });
    end({ code });
  } catch (err) { end({ code: err.code ?? 1, signal: err.signal ?? undefined }); }
}

if (act === 'install') {
  const { packages } = JSON.parse(readFileSync(join(root, 'node_modules/.package-lock.json'), 'utf8'));
  // Deepest first, the order npm uses: a package's own dependencies are ready before it runs.
  const paths = Object.keys(packages).sort((a, b) => b.split('node_modules/').length - a.split('node_modules/').length || a.localeCompare(b));
  // Everything is read before anything runs, and a package is called what npm calls it. Otherwise one script could
  // rename the next package, or take its scripts away.
  const plan = paths.flatMap((path) => {
    const dir = join(root, path);
    const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8').replace(/^\uFEFF/, ''));
    const scripts = Object.fromEntries(Object.entries(pkg.scripts ?? {}).filter(([, command]) => typeof command === 'string'));
    if (!scripts.install && !scripts.preinstall && pkg.gypfile !== false && existsSync(join(dir, 'binding.gyp'))) scripts.install = 'node-gyp rebuild';
    const about = { path, pkg: path.slice(path.lastIndexOf('node_modules/') + 13), version: String(packages[path].version ?? '').slice(0, 64) };
    return ['preinstall', 'install', 'postinstall'].filter((event) => scripts[event])
      .map((event) => [{ ...about, event, command: scripts[event] }, { event, path: dir, pkg: { ...pkg, scripts } }]);
  });
  for (const [about, options] of plan) await go(about, options);
} else {
  const command = act === 'load' ? 'node index.js' : `${target} --help`;
  await go({ event: act, command }, { event: act, path: root, pkg: { name: 'shop', version: '1.0.0', scripts: { [act]: command } } });
}
