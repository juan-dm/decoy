// One check: prints while it runs, then the answer.
import { takenIn } from '../print/layout.js';
import { el, put, plural } from '../dom.js';
import { check, follow } from '../api.js';
import { announce } from '../announce.js';
import { beginCheck, fresh, busy } from '../begin.js';
import { pane } from '../parts/pane.js';
import { caught } from '../parts/caught.js';
import { verdict, headline } from '../parts/verdict.js';
import { eventList, eventRow } from '../parts/evidence.js';
import { question } from '../parts/question.js';
import { message, goTo } from '../parts/message.js';

const SHOW_ANYWAY = 14000; // the answer never waits longer than this for the drawing to catch up

export function checkScreen(root, id) {
  let panes = {}, parts = null, shown = false, view = null, timer = 0, sent = null, first = true;
  const live = () => fresh.has(id);
  const stop = follow((options) => check(id, options), onView, onError);

  function build(v) {
    const compared = Boolean(v.from);
    parts = { prints: el('div', { class: 'panes' }), head: el('div', { class: 'answer' }), caught: el('div', { class: 'stop-slot' }), result: el('div', { class: 'result' }), more: el('div') };
    root.className = `wrap check${compared ? '' : ' solo'}`;
    parts.about = el('p', { class: 'about' });
    put(root,
      el('div', { class: 'check-head' }, el('h1', { tabindex: '-1' }, v.name), el('span', { class: 'versions' }, compared ? `${v.from} to ${v.to}` : v.to), v.staged ? el('span', { class: 'staged' }, 'Staged example, not a real package') : null, parts.about),
      el('div', { class: 'stage' }, parts.prints, parts.head, parts.caught, parts.result),
      parts.more);
    document.title = `${v.name} ${v.to} on Decoy`;
    if (compared) addPane('from', 'The version you have', v.from);
    addPane('to', compared ? 'The update' : 'The version you would get', v.to);
    root.querySelector('h1').focus({ preventScroll: true });
  }
  function addPane(which, title, version) {
    panes[which] = pane(title, version, { onSettled() { reveal(); if (view) phase(view); }, onEvent(e, i, level) { if (which === 'to') tell(e, level); if (takenIn(e).length && which !== 'from') { clearTimeout(sent); sent = setTimeout(() => showCaught(e), matchMedia('(prefers-reduced-motion: reduce)').matches || shown ? 0 : 1100); } } });
    parts.prints.append(panes[which].node);
    parts.prints.classList.toggle('three', Object.keys(panes).length === 3);
  }
  /** With one print there is room beside it for a running account. */
  function tell(e, level) {
    if (shown || !root.classList.contains('solo') || e.kind === 'end') return;
    if (!parts.feed) { parts.feed = el('ul', { class: 'feed' }); put(parts.result, parts.feed); }
    parts.feed.append(eventRow(e, level));
  }
  const showCaught = (e) => { if (!parts.caught.firstChild) put(parts.caught, caught(e)); };

  function onView(v) {
    view = v;
    if (v.state === 'failed') return failed(v);
    if (!parts) build(v);
    const about = v.runs.to?.description ?? v.runs.from?.description;
    if (about && !parts.about.textContent) put(parts.about, about);
    if (v.runs.extra && !panes.extra) { addPane('extra', 'Posing as a build server', v.to); root.classList.remove('solo'); }
    if (panes.extra && !v.runs.extra) { panes.extra.destroy(); panes.extra.node.remove(); delete panes.extra; parts.prints.classList.remove('three'); root.classList.toggle('solo', !v.from); }
    const earlier = v.state === 'done' && first; // already known, so this is a recording even if it plays like new
    const settled = v.state === 'done' && first && !live();
    first = false;
    for (const [which, p] of Object.entries(panes)) {
      const run = v.runs[which];
      if (earlier) p.earlier = true;
      if (settled && run) p.show(run); else if (run) p.update(run);
      else if (v.state === 'waiting' && which === Object.keys(panes)[0]) p.wait(v.ahead);
      else p.note('Up next');
    }
    if (settled) { const theft = [v.runs.to, v.runs.extra].flatMap((r) => r?.events ?? []).find((e) => takenIn(e).length); if (theft) showCaught(theft); fill(); return; }
    phase(v);
    if (v.state === 'done') { reveal(); timer ||= setTimeout(fill, SHOW_ANYWAY); }
  }
  function phase(v) {
    if (shown) return;
    const running = ['extra', 'to', 'from'].map((k) => v.runs[k]).find((r) => r && r.state !== 'done');
    const text = v.state === 'waiting' ? 'Your check starts by itself when its turn comes. Leave this page open, or come back to this link later.'
      : v.runs.extra ? v.extraWhy : running ? `Trying ${v.name} ${running.version} on Decoy's computer.` : Object.values(panes).some((p) => !p.print.settled) ? 'Playing back what it did, slowed down so you can follow.' : 'Working out the answer.';
    if (parts.phase !== text) { parts.phase = text; put(parts.head, el('p', { class: 'soon' }, text)); announce(v.state === 'waiting' && v.ahead ? `Waiting, ${plural(v.ahead, 'run')} ahead of yours.` : text); }
  }
  /** The answer arrives once the prints have finished drawing. */
  function reveal() { if (view?.state === 'done' && Object.entries(panes).every(([which, p]) => !view.runs[which] || p.settled)) fill(); }

  function fill() {
    if (shown) return;
    shown = true; clearTimeout(timer);
    const theft = [view.runs.to, view.runs.extra].flatMap((r) => r?.events ?? []).find((e) => takenIn(e).length);
    if (theft) showCaught(theft);
    const look = (which, at) => { for (const [k, p] of Object.entries(panes)) p.print.look(k === which ? at : null); };
    put(parts.head, headline(view.verdict)); put(parts.result, verdict(view, look));
    announce(`${view.verdict.headline}. ${view.verdict.reasons.map((r) => r.text).join('. ')}`);
    const runs = [['from', 'The version you have'], ['to', view.from ? 'The update' : 'This version'], ['extra', 'Posing as a build server']].filter(([k]) => view.runs[k]);
    put(parts.more, el('div', { class: 'more' },
      el('details', { class: 'events' }, el('summary', {}, 'Everything Decoy recorded'),
        el('p', { class: 'small' }, 'Times are real. They count from the start of each step, in thousandths of a second. The prints play it slowly enough to follow.'),
        runs.map(([k, name]) => [runs.length > 1 ? el('h2', { class: 'run-name' }, `${name}, ${view.runs[k].version}`) : null, eventList(view.runs[k])])),
      el('div', { class: 'ask-side' }, !view.from && !view.staged && view.verdict.level !== 'stop' ? compareForm() : null, question(view))));
  }

  function compareForm() {
    const input = el('input', { id: 'mine', type: 'text', placeholder: 'For example 1.2.0', autocomplete: 'off', spellcheck: 'false' });
    const button = el('button', { class: 'button', type: 'submit' }, 'Compare'), hint = el('p', { class: 'small', role: 'status' }, 'Decoy tries that version too and shows only what changed.');
    return el('form', { class: 'compare', novalidate: true, onsubmit: async (e) => {
      e.preventDefault();
      const from = input.value.trim().replace(/^v/, '');
      if (!from) { hint.className = 'small bad'; hint.textContent = `Type the version of ${view.name} you use now.`; input.focus(); return; }
      const error = await busy(button, async () => { if (await beginCheck({ name: view.name, from, to: view.to }) === id) throw new Error(`That is the version checked here. Type an older one.`); });
      if (error) { hint.className = 'small bad'; hint.textContent = error; }
    } }, el('label', { for: 'mine' }, 'Already have an older version?'), el('div', { class: 'field' }, input, button), hint);
  }

  function failed(v) {
    const button = el('button', { class: 'button', type: 'button' }, 'Try it again'), note = el('p', { class: 'bad', role: 'status' });
    button.addEventListener('click', async () => { note.textContent = await busy(button, () => beginCheck({ name: v.name, ...(v.from && { from: v.from }), to: v.to })) ?? ''; });
    root.className = 'wrap check';
    clean(); put(root, message(`Decoy couldn't finish ${v.name} ${v.to ?? ''}`, v.error ?? 'The run stopped before it had an answer.', button, goTo('#/', 'Check something else', true)), note);
    announce('This check failed.');
  }
  function onError(error) {
    clean(); root.className = 'wrap check';
    put(root, error.status === 404
      ? message('No check at this address', 'The link may be cut short, or the check was cleared. Run it again from the start page.', goTo('#/', 'Check a package'))
      : message('The connection dropped', error.message, el('button', { class: 'button', type: 'button', onclick: () => dispatchEvent(new Event('hashchange')) }, 'Load this check again')));
  }
  function clean() { for (const p of Object.values(panes)) p.destroy(); panes = {}; clearTimeout(timer); clearTimeout(sent); }
  return () => { stop(); clean(); };
}
