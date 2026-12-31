// What is known once the answer is out: other packages that did the same thing, and whether the report was filed.
import { el, put, ago } from '../dom.js';
import { others as read } from '../api.js';

/** Fills in by itself. It stays empty when there is nothing to say, and never holds the answer back. */
export function others(view) {
  const box = el('div', { class: 'others' });
  read(view.id).then(({ others: list, filed }) => {
    put(box, list ? [el('h3', {}, list.length ? 'Others that do something like it' : 'Does anything else do this?'),
      list.length ? [el('ul', {}, list.map((o) => el('li', {}, el('a', { href: `#/check/${encodeURIComponent(o.id)}` }, o.name), ` ${o.version}`, el('span', {}, o.text)))),
        el('p', { class: 'small' }, "Found among the packages Decoy has tried. Being common doesn't make it harmless.")]
        : el('p', {}, 'Among the packages Decoy has tried, it found none that does.')] : null,
    filed ? el('p', { class: 'small' }, `The full report was filed in Box ${ago(filed)}.`) : null);
    if (box.firstChild) box.classList.add('arrive');
  }).catch(() => {}); // an extra: without it the answer is still whole
  return box;
}
