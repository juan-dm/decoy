// The way into a project: a public repo, two dropped files, or the sample.
import { el, put } from '../dom.js';
import { beginProject, busy } from '../begin.js';
import { parse } from '../parse.js';
import { announce } from '../announce.js';

const MAX = 3 * 1024 * 1024;

export function beginProjectScreen(root) {
  document.title = 'Check a project on Decoy';
  root.className = 'wrap project';
  const problem = el('p', { class: 'bad', role: 'status' });
  const say = (text) => { problem.textContent = text ?? ''; if (text) announce(text); };

  const input = el('input', { id: 'repo', type: 'text', placeholder: 'owner/repo', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
  const go = el('button', { class: 'button', type: 'submit' }, 'Check this repo');
  const form = el('form', { novalidate: true, onsubmit: async (e) => {
    e.preventDefault();
    const what = parse(input.value);
    if (what.kind !== 'repo') { say('Type a GitHub repo as owner/repo, or paste its link.'); input.focus(); return; }
    say(await busy(go, () => beginProject({ repo: what.repo })));
  } }, el('div', { class: 'field' }, input, go));

  const files = {}, got = el('p', { class: 'got', role: 'status' });
  const picker = el('input', { type: 'file', multiple: true, accept: '.json,application/json', hidden: true, onchange: () => take(picker.files) });
  const run = el('button', { class: 'button', type: 'button', hidden: true, onclick: async () => say(await busy(run, () => beginProject({ package: files['package.json'], ...(files['package-lock.json'] && { lock: files['package-lock.json'] }) }))) }, 'Check these files');
  const drop = el('div', { class: 'drop' },
    el('p', {}, 'Drop your package.json here. Add package-lock.json too if you have it, because it says which versions you really use.'),
    el('button', { class: 'button plain', type: 'button', onclick: () => picker.click() }, 'Choose files'), ' ', run, picker, got);
  async function take(list) {
    for (const file of list) {
      if (!['package.json', 'package-lock.json'].includes(file.name)) { say(`${file.name} isn't one of the two files Decoy reads. Drop package.json or package-lock.json.`); continue; }
      if (file.size > MAX) { say(`${file.name} is over 3 MB, which is more than Decoy takes.`); continue; }
      files[file.name] = await file.text(); say('');
    }
    const names = Object.keys(files);
    if (names.length) got.textContent = files['package.json'] ? `Ready: ${names.join(' and ')}.` : 'Now add package.json as well.';
    run.hidden = !files['package.json'];
  }
  const over = (e) => { e.preventDefault(); drop.classList.add('over'); }, out = (e) => { if (!e.relatedTarget) drop.classList.remove('over'); };
  const dropped = (e) => { e.preventDefault(); drop.classList.remove('over'); take(e.dataTransfer.files); };
  addEventListener('dragover', over); addEventListener('dragleave', out); addEventListener('drop', dropped);

  const sample = el('button', { class: 'button plain', type: 'button', onclick: async () => say(await busy(sample, () => beginProject({ sample: true }))) }, 'Try the sample project');
  put(root,
    el('div', {}, el('h1', { tabindex: '-1' }, 'Check a whole project'), el('p', { class: 'lead command' }, 'Decoy tries every waiting update and every install script you have not approved yet, then gives you the lines to paste.')),
    el('div', { class: 'begin' },
      el('section', {}, el('h2', {}, el('label', { for: 'repo' }, 'From a public GitHub repo')), form, el('p', { class: 'small command' }, 'Decoy reads package.json and package-lock.json without logging in, so private repos stay out of reach.')),
      el('section', {}, el('h2', {}, 'From your computer'), drop)),
    problem,
    el('div', { class: 'sample' }, sample, el('p', { class: 'small' }, 'No project at hand? The sample has a bit of everything.')));
  root.querySelector('h1').focus({ preventScroll: true });
  return () => { removeEventListener('dragover', over); removeEventListener('dragleave', out); removeEventListener('drop', dropped); };
}
