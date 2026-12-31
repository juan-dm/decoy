// The print at the top of the start page: a real run, played back once.
import { el, put, code } from '../dom.js';
import { PrintView, isStill } from '../print/view.js';
import { mini } from '../print/mini.js';
import { levelNow } from '../print/layout.js';
import { sentence, ACTS } from '../words.js';

export function reel(root, { have, update }) {
  const now = el('p', { class: 'reel-now' });
  const rest = { have: 'Nothing but a program starting. This is what quiet looks like.', update: 'Two keys opened and stopped at the wall, and its own command left in your AI agent settings.' };
  let current = null, next = 0;
  const print = new PrintView({
    name: 'Recorded print',
    onEvent(e, i) { if (isStill() || e.kind === 'end') return; now.className = `reel-now ${levelNow(print.events, i)}`; put(now, sentence(e), el('time', {}, `${ACTS[e.act]}, ${Math.round(e.t)} ms in`)); },
    onSettled() { now.className = 'reel-now'; now.textContent = rest[current]; if (current === 'have' && opening) { opening = false; next = setTimeout(() => play('update'), 1500); } },
  });
  let opening = !isStill();
  const button = (which, run, label) => el('button', { type: 'button', 'aria-pressed': 'false', onclick: () => { opening = false; play(which); } }, mini(run.events, 44), el('span', {}, el('strong', {}, run.version), label));
  const buttons = { have: button('have', have, 'the version you have'), update: button('update', update, 'the update') };
  function play(which) {
    clearTimeout(next);
    const swap = current && current !== which;
    current = which;
    for (const [k, b] of Object.entries(buttons)) b.setAttribute('aria-pressed', String(k === which));
    print.name = `Recorded print of ${update.name} ${(which === 'have' ? have : update).version}`;
    print.replay((which === 'have' ? have : update).events, { rebuild: !swap });
  }
  put(root, print.node, el('div', { class: 'reel' }, el('div', { class: 'reel-pick', role: 'group', 'aria-label': 'Which version to play' }, buttons.have, buttons.update), now,
    el('p', { class: 'small reel-note' }, `${update.name} is a staged example. This recording is slowed down.`)));
  play(isStill() ? 'update' : 'have');
  return () => { clearTimeout(next); print.destroy(); };
}
