// One version: its title, its print and a line saying what is happening right now.
import { el, put, plural } from '../dom.js';
import { PrintView, isStill } from '../print/view.js';
import { sentence, ACTS, summary } from '../words.js';
import { levelNow } from '../print/layout.js';

export function pane(title, version, { onSettled, onEvent } = {}) {
  const now = el('p', { class: 'now' });
  let run = null, view = null;
  const print = new PrintView({
    name: `Print of ${version}`,
    onEvent(e, i) { const level = levelNow(print.events, i); if (!isStill()) say(e, level); onEvent?.(e, i, level); },
    onSettled() { rest(); onSettled?.(); },
  });
  const again = el('button', { type: 'button', class: 'link again', hidden: true, onclick: () => { again.hidden = true; print.replay(run.events, { rebuild: true }); } }, 'Play it again');
  const node = el('section', { class: 'pane idle', 'aria-label': `${title}, ${version}` }, el('h2', { class: 'pane-title' }, el('strong', {}, title), ' ', el('span', {}, version)), print.node, now);

  function say(e, level) {
    if (e.kind === 'end' && !e.code && !e.stopped) return;
    now.className = `now ${level}`;
    put(now, el('b', {}, sentence(e)), el('time', {}, `${ACTS[e.act]}, ${Math.round(e.t)} ms in`));
  }
  function rest() {
    now.className = 'now'; again.hidden = isStill();
    if (run?.state === 'running') { put(now, el('b', {}, 'Watching for more')); again.hidden = true; return; }
    put(now, el('b', {}, summary(print.marks)), el('span', { class: 'aside' }, run?.cached || self.earlier ? 'Recorded in an earlier run' : run?.ms ? `The run took ${(run.ms / 1000).toFixed(1)} s` : '', ' ', again));
  }

  const self = {
    node, print, earlier: false,
    get settled() { return Boolean(run) && print.settled && print.events.length === run.events.length; },
    /** In line, with this many runs ahead. */
    wait(ahead) { node.classList.remove('idle'); print.waiting(ahead); this.note(ahead ? `${plural(ahead, 'run')} ahead of yours` : 'You are next', 'Decoy tries one package at a time'); },
    note(text, aside) { now.className = 'now'; put(now, el('b', {}, text), aside ? el('span', { class: 'aside' }, aside) : null); },
    /** Live: new events are queued behind the ones still playing. */
    update(next) {
      run = next; node.classList.remove('idle');
      if (next.state === 'fetching') { print.fetching(); this.note(`Unpacking ${next.version}`, next.packages > 1 ? `${next.packages} packages in all. None of their code has run.` : 'None of its code runs yet'); return; }
      if (!next.events.length) { if (next.baits?.length) { print.seal(); this.note('Planting ten fake keys and closing the wall'); } if (next.state === 'done') rest(); return; }
      if (next.events.length > print.events.length) print.feed(next.events); else if (print.settled && view !== next.state) rest();
      view = next.state;
    },
    /** Finished some time ago: no show, just the print. */
    show(next) { run = next; node.classList.remove('idle'); print.show(next.events); rest(); },
    destroy() { print.destroy(); },
  };
  return self;
}
