// Builds elements. Children are always text or nodes, so nothing a package says can become markup.
export function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else if (name === 'class') node.className = value;
    else node.setAttribute(name, value === true ? '' : value);
  }
  add(node, children);
  return node;
}
const add = (node, children) => { for (const c of children.flat(4)) if (c !== null && c !== undefined && c !== false) node.append(c instanceof Node ? c : plain(c)); };
/** Shows invisible direction and control characters instead of obeying them. */
export const plain = (value) => String(value).replace(/[\u202a-\u202e\u2066-\u2069\u200b-\u200f\u0000-\u0008\u000b-\u001f\u007f]/g, '\ufffd');
export const code = (text, props = {}) => el('code', { dir: 'ltr', ...props }, text);
export const put = (node, ...children) => { node.replaceChildren(); add(node, children); return node; };
export const list = (items) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`);
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const bytes = (n) => (n < 1024 ? plural(n, 'byte') : `${Math.round(n / 1024)} KB`);
export function ago(iso) {
  const m = Math.round((Date.now() - new Date(iso)) / 60000);
  if (!Number.isFinite(m)) return '';
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  if (m < 60 * 36) return plural(Math.round(m / 60), 'hour') + ' ago';
  return plural(Math.round(m / 1440), 'day') + ' ago';
}
