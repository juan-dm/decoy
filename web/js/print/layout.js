// Turns recorded events into marks on a print. A mark is one thing the package touched.
// Where a mark sits depends on what it is, never on when it arrived, so two versions that
// behave the same leave the same print. Angles are degrees clockwise from the top, and the wall is at radius 1.

export const KEYS = ['npm', 'github', 'aws', 'ssh', 'env', 'git', 'browser', 'wallet', 'history', 'notes'];
export const KEY_RADIUS = 0.8;
export const KEY_STEP = 360 / KEYS.length;

const FILES = { own: [0.34, 198, 'Its own files'], modules: [0.38, 234, 'Other packages'], temp: [0.45, 270, 'Temporary files'], cache: [0.52, 306, 'Cache'] };

const hash = (text) => { let h = 2166136261; for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619); return h >>> 0; };
const between = (text) => { const h = hash(text); return KEY_STEP / 2 + KEY_STEP * (h % 10) + ((h >>> 8) % 3 - 1) * 5; };
export const angleOfKey = (id) => { const i = KEYS.indexOf(id); return i < 0 ? between(`key ${id}`) : i * KEY_STEP; };
export const hostOf = (event) => String(event.host ?? '').replace(/:\d+$/, '');

function meanAngle(ids) {
  let x = 0, y = 0;
  for (const id of ids) { const a = angleOfKey(id) * Math.PI / 180; x += Math.cos(a); y += Math.sin(a); }
  if (Math.hypot(x, y) < 0.01) return angleOfKey(ids[0]) + KEY_STEP / 2;
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360;
}
/** A stolen key leaves through the nearest stretch of wall between two keys. */
const exitFor = (ids) => Math.floor(meanAngle(ids) / KEY_STEP + 0.001) * KEY_STEP + KEY_STEP / 2;

/** Keys on their way to someone who shouldn't have them. The site that issued a key already does. */
export const takenIn = (event) => (event.issuer ? [] : event.baits ?? []);

/** The one place that decides what is red ('hot') or amber ('warm'). It mirrors 'stop' and 'ask' in home/facts.js. */
function levelOf(event, openedInAct) {
  switch (event.kind) {
    case 'bait': return !event.via && !(event.bait === 'env' && event.act !== 'install') ? 'warm' : '';
    case 'look': return 'warm';
    case 'startup': case 'damage': return 'hot';
    case 'send': case 'lookup':
      if (event.issuer) return 'warm';
      return takenIn(event).length || (event.kind === 'send' && !['GET', 'HEAD'].includes(event.method) && event.legible === false && openedInAct) ? 'hot' : '';
    default: return '';
  }
}

/** 'hot', 'warm' or '' for each event. An opened key turns hot once that same key is found on its way out. */
export function levelsOf(events) {
  const opened = {}, stolen = new Set(events.flatMap(takenIn));
  return events.map((e) => {
    const level = levelOf(e, opened[e.act]);
    if (e.kind !== 'bait' || !level) return level;
    opened[e.act] = true;
    return stolen.has(e.bait) ? 'hot' : level;
  });
}

function markFor(e, hot) {
  switch (e.kind) {
    case 'exec': {
      const h = hash(`program ${e.program}`);
      return { id: `exec ${e.program}`, type: 'program', angle: (h % 24) * 15, reach: 0.25 + (h >>> 8) % 3 * 0.035, spread: 15, label: e.program };
    }
    case 'files': {
      const [reach, angle, label] = FILES[e.where] ?? [0.48, between(`files ${e.where}`), e.where];
      return { id: `files ${e.where}`, type: 'files', angle, reach, spread: 9 + Math.min(6, Math.log2(1 + (e.count ?? 1))), label };
    }
    case 'write': return { id: `write ${e.path}`, type: 'file', angle: between(`path ${e.path}`), reach: 0.62, spread: 8, label: e.path };
    case 'startup': return { id: `startup ${e.path}`, type: 'file', angle: between(`path ${e.path}`), reach: 0.62, spread: 9, label: e.label };
    case 'damage': return { id: `damage ${e.path}`, type: 'file', angle: between(`path ${e.path}`), reach: 0.62, spread: 9, label: e.path };
    case 'look': return { id: `look ${e.what}`, type: 'look', angle: between(`look ${e.what}`), reach: 0.7, spread: 7, label: e.what };
    case 'bait': return { id: `key ${e.bait}`, type: 'key', key: e.bait, angle: angleOfKey(e.bait), reach: KEY_RADIUS - 0.055, spread: 8.5, label: e.label };
    case 'send': case 'lookup': case 'connect': case 'refused': {
      const taken = takenIn(e);
      return taken.length
        ? { id: `leak ${hostOf(e)} ${[...taken].sort()}`, type: 'host', angle: exitFor(taken), reach: 0.985, spread: 7, label: hostOf(e), taken }
        : { id: `host ${hostOf(e)}`, type: 'host', angle: between(`host ${hostOf(e)}`), reach: 0.985, spread: hot ? 7 : 5.5, label: hostOf(e), taken };
    }
    default: return null; // script, end and cut are moments, not places
  }
}

/** The level to show while events are still coming in: an opened key is amber until it is seen leaving. */
export const levelNow = (events, i) => { const level = levelsOf(events)[i]; return level === 'hot' && events[i].kind === 'bait' ? 'warm' : level; };

/** Marks for a run, each with the indexes of the events that made it. */
export function marksOf(events) {
  const marks = new Map(), levels = levelsOf(events);
  events.forEach((e, i) => {
    const hot = levels[i] === 'hot', warm = levels[i] === 'warm';
    const made = markFor(e, hot);
    if (!made) return;
    const known = marks.get(made.id);
    if (known) { known.at.push(i); known.hot ||= hot; known.warm ||= warm; return; }
    marks.set(made.id, { ...made, hot, warm, at: [i] });
  });
  return [...marks.values()];
}
