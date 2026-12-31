// Ask something about one check.
import { el, put } from '../dom.js';
import { ask } from '../api.js';

export function question(view) {
  const log = el('div', { class: 'chat', 'aria-live': 'polite' });
  const input = el('input', { type: 'text', id: 'question', maxlength: '500', autocomplete: 'off', placeholder: 'What did it do with my keys?' });
  const button = el('button', { class: 'button', type: 'submit' }, 'Ask');
  const form = el('form', { novalidate: true }, el('div', { class: 'field' }, input, button));
  const starters = view.verdict.level === 'quiet' ? ['What did it run?', 'What could this check have missed?'] : ['Could this be normal for this package?', 'What exactly did it touch?'];
  const examples = el('div', { class: 'try-these' }, starters.map((text) => el('button', { type: 'button', class: 'link', onclick: () => send(text) }, text)));

  async function send(text) {
    if (!text.trim() || button.disabled) return;
    const answer = el('p', { class: 'a small' }, 'Reading the recording');
    log.append(el('div', {}, el('p', { class: 'q' }, text), answer));
    button.disabled = true; input.value = ''; examples.hidden = true;
    try {
      const { reply, by } = await ask(view.id, text);
      answer.className = 'a'; put(answer, reply);
      answer.after(el('p', { class: 'small by' }, by === 'model' ? 'Answered by an AI model from the recording.' : 'Answered from the recorded facts.'));
    } catch (error) { answer.className = 'a bad'; put(answer, error.message); input.value = text; }
    button.disabled = false;
  }
  form.addEventListener('submit', (e) => { e.preventDefault(); send(input.value); });
  return el('section', {}, el('h2', {}, el('label', { for: 'question' }, 'Ask about this check')), log, el('div', { class: 'chat' }, form, examples));
}
