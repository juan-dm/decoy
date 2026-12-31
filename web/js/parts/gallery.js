// Recent checks as a wall of prints. Each one plays its own run once when it comes into view, and again when pointed at.
import { el, put, ago } from '../dom.js';
import { recent, checkSoon } from '../api.js';
import { mini } from '../print/mini.js';

const SHOWN = 12, NEXT = 110, NEXT_KIND = 700;

/** Calls `play(node)` once for each node as it is seen, a little apart so the eye can follow. */
function inTurn(nodes, play, apart) {
  const timers = new Set();
  let free = 0;
  const watch = new IntersectionObserver((seen) => {
    for (const e of seen) {
      if (!e.isIntersecting) continue;
      watch.unobserve(e.target);
      const now = performance.now(), at = Math.max(now, free);
      free = at + apart;
      const timer = setTimeout(() => { timers.delete(timer); play(e.target); }, at - now);
      timers.add(timer);
    }
  }, { threshold: 0.35, rootMargin: '0px 0px -16% 0px' });
  nodes.forEach((node) => watch.observe(node));
  return () => { watch.disconnect(); timers.forEach(clearTimeout); };
}

export function legend(root, { esbuild, puppeteer, update }) {
  const item = (run, title, text) => {
    const print = mini(run.events, 96, { rim: true, wait: true });
    const node = el('figure', {}, print, el('figcaption', {}, el('strong', {}, title), text));
    node.play = print.play;
    node.addEventListener('pointerenter', print.play);
    return node;
  };
  const items = [
    item(esbuild, 'Round', `It kept to itself. This is ${esbuild.name}.`),
    item(puppeteer, 'Blue, up to the wall', `It tried to download or send something ordinary. This is ${puppeteer.name}, fetching a browser.`),
    item(update, 'Red', 'It tried to send a key out, or changed a file it has no business with. This is the staged example. Amber means a key was opened and not sent.'),
  ];
  put(root, items);
  return inTurn(items, (node) => node.play(), NEXT_KIND);
}

export async function gallery(root) {
  put(root, Array.from({ length: 6 }, () => el('div', { 'aria-hidden': 'true' }, el('div', { class: 'slot' }, el('div', { class: 'blank' })))));
  let checks;
  try { ({ checks } = await recent()); } catch (error) { put(root, el('p', {}, `The recent checks didn't load. ${error.message}`)); return () => {}; }
  if (!checks.length) { put(root, el('p', {}, 'No one has checked a package yet. Type a name at the top of the page and yours will be the first print here.')); return () => {}; }
  const load = new IntersectionObserver((seen) => { for (const e of seen) if (e.isIntersecting) { load.unobserve(e.target); e.target.load(); } }, { rootMargin: '300px' });
  const nodes = checks.slice(0, SHOWN).map((c) => {
    const slot = el('span', { class: 'slot' }, el('span', { class: 'blank' })), staged = el('span', { class: 'staged', hidden: true }, 'Staged example');
    slot.style.display = 'block'; slot.firstChild.style.display = 'block';
    const node = el('a', { href: `#/check/${encodeURIComponent(c.id)}`, title: c.reason || null }, slot, el('span', { class: 'name' }, `${c.name} ${c.to}`), el('span', { class: `did ${c.level}` }, c.level === 'ask' && c.reason ? c.reason : c.headline), staged, el('span', { class: 'hidden-text' }, `, ${ago(c.at)}`));
    let print = null, seen = false;
    node.load = () => checkSoon(c.id).then((v) => { print = mini(v.runs.to?.events ?? [], 122, { rim: true, wait: true }); put(slot, print); staged.hidden = !v.staged; if (seen) print.play(); }).catch(() => {});
    node.play = () => { seen = true; print?.play(); };
    node.addEventListener('pointerenter', () => { if (seen) print?.play(); });
    node.addEventListener('focus', () => { if (seen && node.matches(':focus-visible')) print?.play(); });
    load.observe(node);
    return node;
  });
  put(root, nodes);
  const stop = inTurn(nodes, (node) => node.play(), NEXT);
  return () => { load.disconnect(); stop(); };
}
