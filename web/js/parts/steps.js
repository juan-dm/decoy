// How a run works. The print beside the text goes through the same steps as you read.
import { el, put } from '../dom.js';
import { PrintView } from '../print/view.js';

const PAIR = 4, WORK = 3;

export function steps(root, list, { have, update }) {
  const print = new PrintView({ name: `Recorded print of ${update.name} ${update.version}` });
  const pair = [['The version you have', have], ['The update', update]].map(([title, run]) => { const p = new PrintView({ name: `Print of ${run.version}` }); p.show(run.events); return [p, el('figure', {}, p.node, el('figcaption', {}, title))]; });
  const stage = el('div', { class: 'morph' }, print.node, el('div', { class: 'duo' }, pair.map(([, node]) => node)));
  put(root, stage, el('p', { class: 'small' }, `Recording of ${update.name}, a staged example.`));

  /** Where the big print has to go to land exactly on the update's small one. Both are always laid out, so this can be measured. */
  function aim() {
    const small = pair[1][0], middle = (n) => [n.offsetLeft + n.offsetWidth / 2, n.offsetTop + n.offsetHeight / 2];
    if (!print.R || !small.R) return;
    const [x, y] = middle(print.node), [tx, ty] = middle(small.node);
    print.node.style.setProperty('--dx', `${tx - x}px`); print.node.style.setProperty('--dy', `${ty - y}px`); print.node.style.setProperty('--s', small.R / print.R);
  }
  const sizer = new ResizeObserver(() => requestAnimationFrame(aim)); sizer.observe(stage);

  const items = [...list.children];
  let current = -1, later = 0;
  function go(n) {
    if (n === current) return;
    const from = current;
    current = n;
    clearTimeout(later);
    items.forEach((li, i) => li.classList.toggle('on', i === n));
    // Only a reader coming from step 4 sees the move. A jump from elsewhere has no print to shrink.
    const moves = (from === WORK && n === PAIR) || (from === PAIR && n === WORK);
    stage.classList.toggle('jump', !moves);
    if (n === PAIR) {
      if (from === WORK) print.finish(); else print.show(update.events);
      aim(); stage.classList.add('pair');
      return;
    }
    stage.classList.remove('pair');
    if (n === WORK) {
      if (from === PAIR) { later = setTimeout(() => print.replay(update.events), 950); return; }
      print.load(update.events); print.keys = print.wall = 1; print.replay(update.events);
      return;
    }
    print.load([]);
    print.settled = true;
    if (n === 0) { print.keys = print.wall = 0; print.fetching(3600); return; }
    if (n === 1) print.wall = 0; else print.keys = 1;
    print.aim(1, n === 1 ? 0 : 1);
  }
  const watch = new IntersectionObserver((seen) => { for (const e of seen) if (e.isIntersecting) go(items.indexOf(e.target)); }, { rootMargin: '-48% 0px -48% 0px' });
  items.forEach((li) => watch.observe(li));
  go(0);
  return () => { clearTimeout(later); watch.disconnect(); sizer.disconnect(); print.destroy(); pair.forEach(([p]) => p.destroy()); };
}
