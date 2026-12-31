// A project: packages fill in one by one, worst first at the end, then the lines to paste.
import { el, put, plural } from '../dom.js';
import { project, follow, checkSoon } from '../api.js';
import { announce } from '../announce.js';
import { mini } from '../print/mini.js';
import { isStill } from '../print/view.js';
import { command } from '../parts/command.js';
import { message, goTo } from '../parts/message.js';

export function projectScreen(root, id) {
  const rows = new Map();
  let parts = null, order = '', gone = false;
  root.className = 'wrap project';
  put(root, el('p', { class: 'lead' }, 'Opening the project'));
  const stop = follow((options) => project(id, options), onView, onError);

  function build(v) {
    parts = { count: el('p', { role: 'status' }), bar: el('i'), paste: el('div'), items: el('div', { class: 'items' }) };
    put(root, el('div', { class: 'project-top' }, el('div', {}, el('h1', { tabindex: '-1' }, v.title), parts.count), el('div', { class: 'bar', 'aria-hidden': 'true' }, parts.bar)), parts.paste, parts.items);
    document.title = `${v.title} on Decoy`;
    root.querySelector('h1').focus({ preventScroll: true });
  }

  function onView(v) {
    if (v.state === 'failed') { put(root, message("Decoy couldn't read this project", v.error, goTo('#/project', 'Try another project'))); return; }
    if (!parts) build(v);
    const done = v.state === 'done', bad = v.items.filter((i) => ['stop', 'ask'].includes(i.level)).length, failed = v.items.filter((i) => i.state === 'failed').length;
    parts.bar.style.transform = `scaleX(${v.total ? v.done / v.total : done ? 1 : 0})`;
    const text = !v.total && !done ? 'Reading its packages.'
      : done ? (v.total ? `${plural(v.total - failed, 'package')} tried. ${bad ? `${bad === 1 ? 'One needs' : `${bad} need`} a look before you take ${bad === 1 ? 'it' : 'them'}.` : failed < v.total ? 'None of them did anything that needs a look.' : ''}${failed ? ` ${failed} couldn't be tried.` : ''}${v.skipped ? ` ${v.skipped} more ${v.skipped === 1 ? 'was' : 'were'} left out, Decoy tries 12 at a time.` : ''}` : '')
        : `${v.done} of ${v.total} tried. Decoy takes the updates waiting in this project, and the install scripts nobody has approved.`;
    if (parts.count.textContent !== text) parts.count.textContent = text;
    for (const item of v.items) row(item);
    sort(v.items);
    if (!done) return;
    announce(parts.count.textContent);
    parts.bar.parentNode.hidden = true;
    if (!v.total) put(parts.paste, message('Nothing to try', 'Every package is at its newest allowed version, and no install script is waiting for approval.', goTo('#/project', 'Check another project')));
    else put(parts.paste, el('section', { class: 'paste arrive' }, el('h2', {}, v.commands.length ? 'Paste this in your project' : 'Nothing to paste yet'), v.commands.length ? v.commands.map(command) : el('p', {}, failed ? 'Nothing here was both tried and quiet. Open a package to see what it did.' : 'Every package here did something worth a look first. Open one to see what.'), v.commands.length && bad + failed ? el('p', { class: 'small command' }, `Left out: ${[bad ? `${bad} that ${bad === 1 ? 'needs' : 'need'} a look` : '', failed ? `${failed} that couldn't be tried` : ''].filter(Boolean).join(', ')}.`) : null));
  }

  const keyOf = (i) => `${i.name} ${i.why} ${i.to}`;
  function row(item) {
    const known = rows.get(keyOf(item));
    if (known?.state === item.state) return;
    const openable = item.checkId && item.state !== 'waiting';
    const slot = el('span', { class: 'slot' }, el('span', { class: 'blank' }));
    const state = { waiting: 'In line', running: 'Trying it now', failed: "Couldn't be tried" }[item.state];
    const name = el('span', {}, el('span', { class: 'name' }, item.name), el('span', { class: 'ver' }, item.from ? `${item.from} to ${item.to}` : `${item.to}, install script`));
    const staged = el('span', { class: 'staged', hidden: true }, 'Staged example');
    name.append(staged);
    const did = el('span', { class: `did ${item.level ?? ''}` }, el('strong', {}, item.headline ?? state), item.reason ? el('span', {}, item.reason) : null);
    const node = el(openable ? 'a' : 'div', { class: `item ${item.state}`, href: openable ? `#/check/${encodeURIComponent(item.checkId)}` : null }, slot, name, did, openable ? el('span', { class: 'see' }, 'Open') : el('span'));
    if (known) known.node.replaceWith(node); else parts.items.append(node);
    rows.set(keyOf(item), { node, state: item.state });
    if (item.state === 'done' && item.checkId) checkSoon(item.checkId).then((c) => { if (gone) return; put(slot, mini(c.runs.to?.events ?? [], 76)); staged.hidden = !c.staged; }).catch(() => {});
  }
  /** Rows glide to their new place when the order changes. */
  function sort(items) {
    const next = items.map(keyOf).join('|');
    if (next === order) return;
    order = next;
    const nodes = items.map((i) => rows.get(keyOf(i)).node), before = nodes.map((n) => n.getBoundingClientRect().top);
    parts.items.append(...nodes);
    if (!isStill()) nodes.forEach((n, i) => { const dy = before[i] - n.getBoundingClientRect().top; if (dy) n.animate([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.2,.8,.2,1)' }); });
  }
  function onError(error) {
    put(root, error.status === 404 ? message('No project at this address', 'Project results are kept for a short while. Start it again to get a new one.', goTo('#/project', 'Check a project')) : message('The connection dropped', error.message, el('button', { class: 'button', type: 'button', onclick: () => dispatchEvent(new Event('hashchange')) }, 'Load this project again')));
  }
  return () => { gone = true; stop(); };
}
