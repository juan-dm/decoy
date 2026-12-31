// The answer: headline, reasons, what is new and what is the same, and what to type.
import { el } from '../dom.js';
import { factList } from './facts.js';
import { command } from './command.js';
import { others } from './others.js';

export const headline = (v) => el('h2', { class: `headline ${v.level} arrive` }, v.headline);

export function verdict(view, look) {
  const v = view.verdict, compared = Boolean(view.from);
  // Facts that went away point into the old run, facts from the extra try point into that one.
  const runFor = (f) => (f.sign === '-' ? { run: view.runs.from, pane: 'from' } : f.run ? { run: view.runs.extra, pane: 'extra' } : { run: view.runs.to, pane: 'to' });
  const facts = (list, main) => factList(list, { runFor, look, main });
  const shown = new Set(v.reasons.map((r) => r.text));
  const added = v.changes.filter((f) => f.sign === '+' && !shown.has(f.text)), gone = v.changes.filter((f) => f.sign === '-');

  const reasons = v.reasons.length ? [el('h3', { class: 'hidden-text' }, 'Why'), facts(v.reasons, true)]
    : el('p', { class: 'said' }, compared ? `Everything ${view.to} did, ${view.from} did too.` : 'It opened none of the ten keys and contacted no one.');

  return el('div', { class: 'verdict-body arrive' },
    el('div', {}, reasons,
        compared && added.length ? [el('h3', {}, 'Also new'), facts(added)] : null,
        compared && gone.length ? [el('h3', {}, 'No longer does'), facts(gone)] : null,
        compared && v.same.length ? [el('h3', {}, 'The same as before'), facts(v.same)] : null,
        compared ? others(view) : null),
    el('div', { class: 'verdict-side' },
        v.said ? el('div', {}, el('p', { class: 'said' }, v.said), el('p', { class: 'small by' }, v.saidBy === 'model' ? 'Put into words by an AI model. The verdict comes from fixed rules.' : 'Written from the recorded facts.')) : null,
        el('div', {}, view.staged ? el('p', {}, `This is where the line to copy goes${compared && v.level === 'stop' ? `, to stay on ${view.from}` : ''}. There isn't one here, because the example was made for Decoy and isn't on npm.`) : v.commands.length ? v.commands.map(command) : noCommand(v)),
        el('p', { class: 'small' }, v.note)),
    // It arrives a moment later, so with one column it goes last, where it pushes nothing away.
    compared ? null : others(view));
}
const noCommand = (v) => (v.level === 'stop' ? el('p', {}, 'Leave it out. Look for another package that does the same job, or ask its maintainers about what you see here.') : null);
