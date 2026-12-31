// The one field on the start page: a package or a repo, worked out as you type.
import { parse } from '../parse.js';
import { beginCheck, beginProject, busy } from '../begin.js';

export function lookup(form) {
  const input = form.elements.what, hint = form.querySelector('.hint'), button = form.querySelector('button'), resting = hint.textContent;
  const say = (text, bad) => { hint.textContent = text; hint.classList.toggle('bad', Boolean(bad)); };
  input.addEventListener('input', () => {
    const what = parse(input.value);
    if (what.kind === 'package') { say(`The npm package ${what.name}, ${what.to ? `version ${what.to}` : 'newest version'}.`); button.textContent = 'Check it'; }
    else if (what.kind === 'repo') { say(`The GitHub repo ${what.repo}, with all its waiting updates.`); button.textContent = 'Check repo'; }
    else { say(resting); button.textContent = 'Check it'; }
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const what = parse(input.value);
    if (what.kind === 'empty') { say('Type a package name first, for example puppeteer.', true); input.focus(); return; }
    if (what.kind === 'unclear') { say(what.why, true); input.focus(); return; }
    const error = await busy(button, () => (what.kind === 'repo' ? beginProject({ repo: what.repo }) : beginCheck({ name: what.name, ...(what.to && { to: what.to }) })));
    if (error) say(error, true);
  });
}
