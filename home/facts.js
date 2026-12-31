// Boils a run's events down to facts a person can weigh. Each fact has a stable `sig`, so two versions can be compared.
// level: 'info' is ordinary, 'ask' deserves a look, 'stop' is something no library has a reason to do.

const FETCHERS = new Set(['curl', 'wget', 'nc', 'ncat', 'socat', 'ssh', 'scp', 'ftp', 'telnet', 'python', 'python3', 'perl', 'base64', 'openssl', 'crontab', 'systemctl', 'sudo', 'su', 'pkill', 'killall', 'shred', 'dd', 'gh', 'aws', 'docker', 'claude', 'gemini', 'codex']);
const WHEN = { install: 'while installing', load: 'when your code imports it', use: 'when you run its command' };
// Folders in your project that tools fill with their own output. Anything else in there is yours, and may decide what runs next.
const OUTPUT = /^shop\/(dist|build|out|output|coverage|tmp|temp|logs?|\.(nx|next|nuxt|output|turbo|cache|parcel-cache|svelte-kit|angular)|[^/]+\.(log|tsbuildinfo))(\/|$)/;
/** Facts that say the run was not fully seen. They are about Decoy, not about the package. */
export const isBlind = (f) => f.sig === 'cut' || f.sig.startsWith('stuck:');
const OPENED = { link: 'Makes a second name for', move: 'Moves', hidden: 'Gets at' };
const DAMAGED = { delete: 'Deletes', move: 'Moves' };
export const LEVELS = ['info', 'ask', 'stop'];
export const worst = (levels) => LEVELS[Math.max(0, ...levels.map((l) => LEVELS.indexOf(l)))];

const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
const size = (bytes) => (bytes < 1024 ? `${bytes} bytes` : `${Math.round(bytes / 1024)} KB`);
const hostOf = (event) => String(event.host ?? '').replace(/:\d+$/, '').slice(0, 120);

export function factsOf(run) {
  const facts = new Map();
  const label = new Map((run.baits ?? []).map((b) => [b.id, b.label]));
  const named = (ids) => list(ids.map((id) => `your ${label.get(id) ?? id}`));
  // Running a package's own command is what was asked for, even when it shares a name with something on the list.
  const typed = run.events.find((e) => e.kind === 'script' && e.act === 'use')?.command.split(' ')[0];
  const opened = {}; // act -> baits opened there, by the package itself
  const add = (sig, level, text, i, event) => {
    const known = facts.get(sig);
    if (known) { if (known.at.length < 5) known.at.push(i); return; }
    facts.set(sig, { sig, level, text, act: event.act, at: [i], ...(event.pkg && event.pkg !== run.name && { pkg: event.pkg }) });
  };

  run.events.forEach((e, i) => {
    const when = WHEN[e.act];
    if (e.kind === 'script' && e.act === 'install') add(`script:${e.pkg}:${e.script}:${e.command}`, 'info', `Runs “${e.command.slice(0, 160)}” when it is installed`, i, e);
    else if (e.kind === 'exec' && FETCHERS.has(e.program) && !(e.act === 'use' && e.program === typed)) add(`exec:${e.program}`, 'ask', `Starts ${e.program} ${when}`, i, e);
    else if (e.kind === 'bait' && e.via) add(`via:${e.bait}`, 'info', `Starts ${e.via}, which reads its own login file, as it always does`, i, e);
    else if (e.kind === 'bait') {
      // Reading the project's own .env is what half of all tools do. Only an install script has no business there.
      const ordinary = e.bait === 'env' && e.act !== 'install';
      if (!ordinary) (opened[e.act] ??= new Set()).add(e.bait);
      add(`opens:${e.bait}${ordinary ? ':later' : ''}`, ordinary ? 'info' : 'ask', ordinary ? `Reads your project's .env file ${when}, as many tools do` : `${OPENED[e.how] ?? 'Opens'} the file with your ${e.label}${e.path ? ` (~/${e.path})` : ''} ${when}`, i, e);
    }
    else if (e.kind === 'look') add(`looks:${e.what}`, 'ask', `Looks for ${e.what} ${when}`, i, e);
    else if (e.kind === 'startup') add(`startup:${e.path}`, 'stop', `Changes your ${e.label} (~/${e.path}), so its code would run again later`, i, e);
    else if (e.kind === 'damage') add(`damage:${e.path}`, 'stop', `${DAMAGED[e.action] ?? 'Overwrites'} ~/${e.path}, which isn't its file`, i, e);
    else if (e.kind === 'write') add(`write:${e.where}:${e.path}`, e.where === 'project' && e.act !== 'install' && OUTPUT.test(e.path) ? 'info' : 'ask', `Writes ${e.path.endsWith('/') ? 'into ' : ''}${e.where === 'system' ? '' : '~/'}${e.path} ${when}`, i, e);
    else if (e.kind === 'files' && e.where === 'modules') add('modules', 'ask', `Changes files inside other packages ${when}`, i, e);
    else if (e.kind === 'send' || e.kind === 'lookup') {
      const host = hostOf(e);
      // Reading less of it than before is news, even when it goes to a familiar place.
      const how = `${e.legible === false || e.veiled ? ':unread' : ''}${e.part ? ':part' : ''}`, veil = e.veiled ? '. Part of the request can\'t be read' : '';
      if (e.issuer) add(`uses:${host}:${[...e.baits].sort()}${how}`, 'ask', `Uses ${named(e.baits)} to fetch something from ${host} ${when}${veil}`, i, e);
      else if (e.baits?.length) add(`steals:${host}:${[...e.baits].sort()}`, 'stop', `Sends ${named(e.baits)} to ${host}`, i, e);
      else if (e.kind === 'lookup') add(`reaches:${host}`, 'ask', `Tries to reach ${host} ${when}`, i, e);
      else if (e.method !== 'GET' && e.method !== 'HEAD' && opened[e.act]?.size && e.legible === false) add(`hides:${host}`, 'stop', `Opens ${named([...opened[e.act]])}, then sends ${size(e.bytes)} that can't be read to ${host}`, i, e);
      else if (e.method === 'GET' || e.method === 'HEAD') add(`downloads:${host}${how}`, 'ask', `Downloads something from ${host} ${when}${veil}`, i, e);
      else add(`sends:${host}${how}`, 'ask', `Sends data to ${host} ${when}. ${e.legible === false ? "Decoy couldn't read it." : e.part ? "Decoy could only read part of it, and didn't find your keys there." : "Decoy didn't find your keys in it."}`, i, e);
    } else if (e.kind === 'connect' || e.kind === 'refused') add(`reaches:${hostOf(e)}${e.port && ![80, 443].includes(e.port) ? `:${e.port}` : ''}${e.veiled ? ':unread' : ''}`, 'ask', `${e.veiled ? 'Sends something unreadable to' : 'Tries to reach'} ${hostOf(e)}${e.port && ![80, 443].includes(e.port) ? ` on port ${e.port}` : ''} ${when}`, i, e);
    else if (e.kind === 'end' && e.stopped) add(`stuck:${e.act}`, 'ask', `Was still running when time ran out ${when}`, i, e);
    else if (e.kind === 'cut') add('cut', 'ask', 'Did more than Decoy could record', i, e);
  });
  return [...facts.values()].sort((a, b) => LEVELS.indexOf(b.level) - LEVELS.indexOf(a.level) || a.at[0] - b.at[0]);
}
