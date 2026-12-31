// The moment the wall stops a stolen key: what was being sent, decoded, with the key picked out.
import { el, code, list, bytes } from '../dom.js';
import { keyName } from '../words.js';
import { hostOf } from '../print/layout.js';
import { sentBox } from './secrets.js';

export function caught(e) {
  const { node, found } = sentBox(e);
  const wrapped = e.layers?.length ? ` It was wrapped in ${list(e.layers)} so it wouldn't be noticed.` : '';
  return el('section', { class: 'caught arrive', 'aria-label': 'Stopped at the wall' },
    el('div', {},
      el('h2', {}, 'Stopped at the wall'),
      el('p', {}, `It tried to send your ${list(e.baits.map(keyName))} to `, el('strong', {}, hostOf(e)), `.${wrapped}`),
      el('p', { class: 'small' }, e.method ? [code(`${e.method} ${e.path ?? ''}`), `, ${bytes(e.bytes)}. `] : '', found ? 'Decoded here. The marked parts are the fake keys Decoy planted for this run.' : 'Decoy found the planted keys in what was sent.')),
    e.preview ? node : null);
}
