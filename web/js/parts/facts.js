// A list of facts. Opening one shows its evidence and points it out on the print.
import { el } from '../dom.js';
import { evidence } from './evidence.js';

const WEIGHT = { stop: 'Serious', ask: 'Worth a look', info: 'Ordinary' };

export function factList(facts, { runFor, look, main = false }) {
  return el('div', { class: main ? 'facts main-facts' : 'facts' }, facts.map((f) => {
    const { run, pane } = runFor(f);
    const events = f.at.map((i) => run?.events[i]).filter(Boolean);
    const text = el('span', { class: 'txt' }, el('span', { class: 'hidden-text' }, `${WEIGHT[f.level] ?? ''}: `), f.text, f.pkg ? el('span', { class: 'small' }, ` (by ${f.pkg}, which comes with it)`) : null);
    const box = el('details', { class: `fact${f.sign === '-' ? ' gone' : ''}` }, el('summary', {}, el('i', { class: `dot ${f.level}`, 'aria-hidden': 'true' }), text, el('span', { class: 'see' }, 'See the evidence')));
    box.addEventListener('toggle', () => {
      if (box.open && !box.querySelector('.proof')) box.append(el('div', { class: 'proof' }, events.length ? events.map(evidence) : el('p', { class: 'small' }, 'The recording for this one is missing.')));
      box.querySelector('.see').textContent = box.open ? 'Hide' : 'See the evidence';
      look(pane, box.open ? f.at : null);
    });
    return box;
  }));
}
