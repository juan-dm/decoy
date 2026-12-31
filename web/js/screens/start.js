// The start page. Its words live in index.html; this adds the prints and the live parts.
import { el, put, ago } from '../dom.js';
import { status, mornings } from '../api.js';
import { beginCheck, busy } from '../begin.js';
import { reel } from '../parts/reel.js';
import { steps } from '../parts/steps.js';
import { legend, gallery } from '../parts/gallery.js';
import { lookup } from '../parts/lookup.js';
import { command } from '../parts/command.js';

const $ = (id) => document.getElementById(id);
const TITLE = document.title;
let wired = false, sample = { name: 'tiny-invoice', from: '1.4.2', to: '1.4.3' };
const tell = (text) => { $('notice').hidden = !text; $('notice').textContent = text ?? ''; };

function wire() {
  wired = true;
  lookup($('lookup'));
  $('watch').addEventListener('click', async () => tell(await busy($('watch'), () => beginCheck(sample))));
  put($('hook-line'), command({ line: `curl -fsSO ${location.origin}/decoy.mjs` }), command({ line: `node decoy.mjs setup --url ${location.origin}` }));
}

async function showMornings() {
  const { mornings: past, next } = await mornings();
  const last = past[0], rows = [];
  if (last) {
    rows.push(el('p', {}, el('strong', {}, last.project || 'The last project'), ` was checked ${ago(last.at)}. ${last.tried} tried, ${last.changed.length ? `${last.changed.length} behaving differently.` : 'nothing new.'}`));
    for (const c of last.changed.slice(0, 4)) rows.push(el('p', {}, el('a', { href: `#/check/${encodeURIComponent(c.checkId)}` }, `${c.name} ${c.to}`), `: ${c.headline}`));
  } else rows.push(el('p', { class: 'small' }, 'No morning run yet. The first result will show up here.'));
  if (next) rows.push(el('p', { class: 'small' }, `The next one is at ${new Date(next).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} your time.`));
  put($('mornings'), el('div', { class: 'morning' }, rows));
}

/** Says which outside services get what, and names only the ones that are connected. */
function where(uses = []) {
  const said = [
    uses.includes('box') && 'The report of each check listed here is filed in Box.',
    uses.includes('pinecone') && 'What each package did is kept in Pinecone as numbers, to find others that do the same.',
    uses.includes('model') && 'An AI model on Cloudflare puts warnings into words and reads the questions you type.',
  ].filter(Boolean);
  $('where').hidden = !said.length; $('where').textContent = said.join(' ');
}

export function startScreen() {
  document.title = TITLE;
  if (!wired) wire();
  tell('');
  let left = false; const cleanups = [];
  const keep = (stop) => (left ? stop() : cleanups.push(stop));
  fetch('/data/recordings.json').then((r) => r.json()).then((runs) => {
    if (left) return;
    keep(reel($('hero'), runs)); keep(steps($('how-print'), $('steps'), runs)); keep(legend($('legend'), runs));
  }).catch(() => put($('hero'), el('p', { class: 'notice' }, "The recording didn't load. Reload the page to see it.")));
  status().then((s) => { if (s.sample) sample = s.sample; where(s.uses); if (!left && s.bench === 'down') tell("Decoy's test computer isn't answering, so new checks may not start. Earlier results still open."); }).catch((error) => { if (!left) tell(error.message); });
  gallery($('recent-list')).then(keep);
  showMornings().catch(() => {});
  return () => { left = true; cleanups.forEach((stop) => stop()); };
}
