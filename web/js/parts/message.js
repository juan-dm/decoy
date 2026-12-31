import { el } from '../dom.js';
/** A whole screen that says what went wrong and what to do next. */
export const message = (title, text, ...actions) => el('div', { class: 'message' }, el('h1', { tabindex: '-1' }, title), text ? el('p', {}, text) : null, el('div', { class: 'row' }, actions));
export const goTo = (href, text, plainLook) => el('a', { class: plainLook ? 'button plain' : 'button', href }, text);
