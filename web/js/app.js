// Decides which screen the address asks for. #/check/ID and #/project/ID can be shared.
import { startScreen } from './screens/start.js';
import { checkScreen } from './screens/check.js';
import { projectScreen } from './screens/project.js';
import { beginProjectScreen } from './screens/begin-project.js';
import { message, goTo } from './parts/message.js';
import { put } from './dom.js';
import { isStill } from './print/view.js';

const start = document.querySelector('#start'), screen = document.querySelector('#screen');
const SECTIONS = ['how', 'recent', 'daily', 'limits'];
let leave = null, where = null;

// The hook and the morning issue link to /?check=ID.
const asked = new URLSearchParams(location.search).get('check');
if (asked && !location.hash) history.replaceState(null, '', `/#/check/${encodeURIComponent(asked)}`);

function route() {
  const [, page = '', id = ''] = location.hash.split('/');
  const onStart = page === '' || SECTIONS.includes(page);
  if (onStart && where === 'start') return toSection(page);
  leave?.(); leave = null;
  where = onStart ? 'start' : page;
  start.hidden = !onStart; screen.hidden = onStart;
  for (const a of document.querySelectorAll('.top nav a')) a.toggleAttribute('aria-current', a.getAttribute('href') === '#/project' && page === 'project');
  if (onStart) { screen.replaceChildren(); leave = startScreen(); toSection(page); return; }
  scrollTo(0, 0);
  let key = id; try { key = decodeURIComponent(id); } catch { /* shown as not found */ }
  if (page === 'check' && key) leave = checkScreen(screen, key);
  else if (page === 'project') leave = key ? projectScreen(screen, key) : beginProjectScreen(screen);
  else { screen.className = 'wrap'; put(screen, message('Nothing at this address', 'The link may be cut short.', goTo('#/', 'Go to the start page'))); }
}
function toSection(page) {
  const target = page ? document.getElementById(page) : null;
  if (target) target.scrollIntoView({ behavior: isStill() ? 'auto' : 'smooth' }); else scrollTo(0, 0);
}
document.querySelector('.skip').addEventListener('click', (e) => { e.preventDefault(); document.querySelector('#main').focus(); });
addEventListener('hashchange', route);
route();
