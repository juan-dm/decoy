import { el, code } from '../dom.js';

export function command({ label, line }) {
  const button = el('button', { type: 'button', 'aria-label': `Copy: ${line}` }, 'Copy');
  button.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(line); button.textContent = 'Copied'; }
    catch { getSelection().selectAllChildren(text); button.textContent = 'Selected'; }
    setTimeout(() => { button.textContent = 'Copy'; }, 1800);
  });
  const text = code(line);
  return el('div', { class: 'command' }, label ? el('p', { class: 'command-label' }, label) : null, el('div', { class: 'command-line' }, text, button));
}
