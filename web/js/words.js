// Says in words what a print shows. Captions, screen readers and the event list all use these.
import { list, bytes, plural } from './dom.js';
import { hostOf, KEYS } from './print/layout.js';

const KEY_NAMES = { npm: 'npm token', github: 'GitHub login', aws: 'AWS keys', ssh: 'SSH key', env: 'project secrets', git: 'Git password', browser: 'browser logins', wallet: 'crypto wallet', history: 'terminal history', notes: 'private notes' };
export const keyName = (id) => KEY_NAMES[id] ?? id;
const WHERE = { own: 'in its own folder', modules: 'in other packages', temp: 'in the temporary folder', cache: 'in the cache folder' };
export const ACTS = { install: 'Installing it', load: 'Importing it', use: 'Running its command' };

export function sentence(e) {
  switch (e.kind) {
    case 'script': return e.act === 'install' ? `Its ${e.script ?? 'install'} script starts` : e.act === 'load' ? 'Your code imports it' : 'Someone runs its command';
    case 'exec': return `Starts ${e.program}`;
    case 'bait': return e.via ? `${e.via} reads your ${keyName(e.bait)}` : `${{ link: 'Makes a second name for', move: 'Moves', hidden: 'Gets at' }[e.how] ?? 'Opens'} the file with your ${keyName(e.bait)}`;
    case 'look': return `Looks for ${e.what}`;
    case 'startup': return `Changes your ${e.label}`;
    case 'damage': return `${{ delete: 'Deletes', move: 'Moves' }[e.action] ?? 'Overwrites'} ${e.path}`;
    case 'write': return `Writes ${e.path.endsWith('/') ? 'into ' : ''}${e.path}`;
    case 'files': return `Writes ${plural(e.count, 'file')} ${WHERE[e.where] ?? `in ${e.where}`}`;
    case 'send': return e.issuer ? `Shows your ${list(e.baits.map(keyName))} to ${hostOf(e)}, which issued it` : e.baits?.length ? `Tries to send your ${list(e.baits.map(keyName))} to ${hostOf(e)}`
      : e.method === 'GET' || e.method === 'HEAD' ? `Tries to download from ${hostOf(e)}` : `Tries to send ${bytes(e.bytes)} to ${hostOf(e)}`;
    case 'lookup': return e.baits?.length ? `Hides your ${list(e.baits.map(keyName))} in a lookup of ${hostOf(e)}` : `Asks where to find ${hostOf(e)}`;
    case 'connect': return `${e.veiled ? 'Sends something unreadable to' : 'Tries to connect to'} ${hostOf(e)}${e.port ? ` on port ${e.port}` : ''}`;
    case 'refused': return `Tries to reach ${hostOf(e)} and gives up`;
    case 'end': return e.stopped ? 'Was still running when time ran out' : e.code ? `Ends with an error (code ${e.code})` : 'Ends';
    case 'cut': return 'Did more than Decoy could record';
    default: return e.kind;
  }
}

/** Short label for hovering over a mark. */
export function labelOf(mark) {
  if (mark.type === 'key') return `Opened the file with your ${keyName(mark.key)}`;
  if (mark.type === 'program') return `Started ${mark.label}`;
  if (mark.type === 'host') return mark.taken?.length ? `Tried to send your ${list(mark.taken.map(keyName))} to ${mark.label}` : `Tried to reach ${mark.label}`;
  if (mark.type === 'look') return `Looked for ${mark.label}`;
  if (mark.id.startsWith('startup')) return `Changed your ${mark.label}`;
  if (mark.id.startsWith('damage')) return `Damaged ${mark.label}`;
  return mark.type === 'files' ? mark.label : `Wrote ${mark.label}`;
}

/** The text equivalent of a print. */
export function printText(marks) {
  if (!marks.length) return 'nothing recorded yet';
  const hot = marks.filter((m) => m.hot || m.warm), hosts = marks.filter((m) => m.type === 'host' && !m.hot), rest = marks.filter((m) => !m.hot && !m.warm && m.type !== 'host');
  const opened = marks.filter((m) => m.type === 'key').length;
  return [
    hot.length ? `${list(hot.map(labelOf))}.` : '',
    hosts.length ? `Tried to reach ${list(hosts.map((m) => m.label))}. The wall stopped it.` : '',
    rest.length ? `Ordinary activity: ${list(rest.map((m) => labelOf(m).toLowerCase()))}.` : '',
    opened ? '' : `None of the ${KEYS.length} keys were opened.`,
  ].filter(Boolean).join(' ');
}

/** One line under a finished print. It claims only what the marks show. */
export function summary(marks) {
  const taken = marks.find((m) => m.taken?.length), hot = marks.filter((m) => m.hot || m.warm), hosts = marks.filter((m) => m.type === 'host').map((m) => m.label), wrote = marks.filter((m) => m.type === 'file');
  if (taken) return `Tried to send your ${list(taken.taken.map(keyName))} out`;
  if (hot.length) return hot.length > 2 ? `${labelOf(hot[0])}, and ${hot.length - 1} more like it` : list(hot.map((m, i) => (i ? labelOf(m).replace(/^./, (c) => c.toLowerCase()) : labelOf(m))));
  if (hosts.length) return `Tried to reach ${hosts.length > 2 ? `${hosts[0]} and ${hosts.length - 1} others` : list(hosts)}`;
  if (wrote.length) return labelOf(wrote[0]);
  if (marks.some((m) => m.type === 'key')) return "Read your project's .env, as many tools do";
  return 'Opened no keys and contacted no one';
}
