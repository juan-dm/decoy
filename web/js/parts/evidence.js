// The recorded event behind a claim, in full.
import { el, code, bytes, list } from '../dom.js';
import { sentence, ACTS } from '../words.js';
import { levelsOf } from '../print/layout.js';
import { sentBox } from './secrets.js';

const row = (name, value) => (value ? [el('dt', {}, name), el('dd', {}, value)] : []);

export function evidence(e) {
  const rows = [
    ...row('When', `${ACTS[e.act] ?? e.act}, ${Math.round(e.t)} ms in`),
    ...row('Package', e.pkg ? `${e.pkg} ${e.version ?? ''}` : ''),
    ...row('Command', e.command || e.line ? code(e.command ?? e.line) : ''),
    ...row(e.kind === 'send' ? 'Address' : 'File', e.kind === 'send' ? code(`${e.method} ${e.secure ? 'https' : 'http'}://${e.host}${e.path ?? ''}`) : e.path ? code(e.path.startsWith('/') ? e.path : `~/${e.path}`) : ''),
    ...row('Files', e.sample?.length ? code(e.sample.join('\n') + (e.count > e.sample.length ? `\nand ${e.count - e.sample.length} more` : '')) : ''),
    ...row('Server', e.kind !== 'send' && e.host ? code(e.host) : ''),
    ...row('Size', e.kind === 'send' && e.bytes ? bytes(e.bytes) : ''),
    ...row('Wrapped in', e.layers?.length ? list(e.layers) : ''),
  ];
  return el('div', {},
    el('dl', {}, rows),
    e.now ? [el('p', { class: 'small' }, 'What the file says now'), el('pre', { dir: 'ltr', tabindex: '0', 'aria-label': 'New file contents' }, e.now)] : null,
    e.kind === 'send' && e.legible === false ? el('p', { class: 'small' }, "Decoy couldn't read what was in it.") : null,
    e.preview ? sentBox(e).node : e.kind === 'send' && !e.bytes ? el('p', { class: 'small' }, 'It asked for a download and sent nothing along. The download was blocked.') : null);
}

/** Every event of a run, grouped by what was being done at the time. */
export function eventList(run) {
  const acts = [...new Set(run.events.map((e) => e.act))], levels = levelsOf(run.events);
  return acts.map((act) => [
    el('h3', {}, ACTS[act] ?? act),
    el('ul', {}, run.events.map((e, i) => (e.act === act ? eventRow(e, levels[i]) : null))),
  ]);
}
export const eventRow = (e, level) => el('li', { class: level }, el('time', {}, `${Math.round(e.t)} ms`), el('div', {}, el('span', {}, sentence(e)), detail(e)));
function detail(e) {
  const text = e.command ?? e.line ?? (e.kind === 'send' ? `${e.method} ${e.path ?? ''}` : e.kind === 'bait' || e.kind === 'startup' ? `~/${e.path}` : e.sample?.join('\n') ?? (e.kind === 'end' && e.out ? e.out.trim().split('\n').slice(-3).join('\n') : ''));
  return text ? code(text.slice(0, 400)) : null;
}
