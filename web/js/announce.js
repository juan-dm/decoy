const node = document.querySelector('#live');
let last = '';
/** Tells screen readers about a change of phase. Not every event, that would be noise. */
export function announce(text) { if (text === last) return; last = text; node.textContent = text; }
