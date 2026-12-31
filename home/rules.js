// The verdict. Plain rules over recorded facts, so the same evidence always gives the same answer.
// The model never sees a blank to fill in here: it can explain a verdict, not change it.
import { factsOf, isBlind, worst } from './facts.js';

export const NOTE = 'This is what happened in these runs. A package can still behave differently another day.';
// Names come out of packages and these lines get pasted into a terminal.
const NAME = /^(@[a-z0-9][\w.~-]*\/)?[a-z0-9][\w.~-]*$/i;
const LEVEL = { stop: 'stop', ask: 'ask', info: 'quiet' };

/**
 * @param to    the run of the version on offer
 * @param from  the run of the version already in use, if there is one
 * @param extra runs of `to` under other conditions, e.g. pretending to be a build server
 * @param missed true when such a run was called for and couldn't be made, so nobody knows what it would have shown
 */
export function judge({ to, from, extra = [], missed = false }) {
  const facts = factsOf(to);
  for (const run of extra) {
    for (const f of factsOf(run)) if (!facts.some((known) => known.sig === f.sig)) facts.push({ ...f, run: run.as, text: `${f.text}, but only when it thinks it is on ${run.as === 'ci' ? 'a build server' : 'a later date'}` });
  }
  if (missed) facts.push({ sig: 'missed:ci', level: 'ask', text: "Decoy also wanted to try it as a build server, where some install scripts act differently, but couldn't this time", act: 'install', at: [] });
  const before = from ? factsOf(from) : [];
  const had = new Set(before.map((f) => f.sig)), has = new Set(facts.map((f) => f.sig));
  // Gaining an install script is news in itself, even a quiet one: the old version never got to run code at that moment.
  const scripted = new Set(before.filter((f) => f.sig.startsWith('script:')).map((f) => f.pkg ?? to.name));
  if (from) for (const f of facts) if (f.sig.startsWith('script:') && !scripted.has(f.pkg ?? to.name)) { f.level = 'ask'; f.text = `Now ${f.text[0].toLowerCase()}${f.text.slice(1)}. ${from.version} had no install script${f.pkg ? ` from ${f.pkg}` : ''}`; }
  // A try Decoy couldn't make is about Decoy. It weighs on the answer, but it isn't something the package did.
  const added = facts.filter((f) => !had.has(f.sig) && !f.sig.startsWith('missed:')), gone = before.filter((f) => !has.has(f.sig) && !isBlind(f));
  // An old habit is not news, unless it is one nobody should have. Not having seen everything is never a habit.
  const matters = from ? facts.filter((f) => f.level === 'stop' || isBlind(f) || !had.has(f.sig)) : facts;
  const bothBad = before.some((f) => f.level === 'stop');
  const stay = !!from && !bothBad && !before.some(isBlind); // only point at a version that was seen in full
  const level = LEVEL[worst(matters.map((f) => f.level))];
  const reasons = matters.filter((f) => f.level === (level === 'quiet' ? 'info' : level === 'ask' ? 'ask' : 'stop'));
  const scripts = [...new Set(to.events.filter((e) => e.kind === 'script' && e.act === 'install').map((e) => e.pkg))];

  return {
    level,
    headline: headline({ level, from, to, added, gone, scripts, bothBad, blind: reasons.every(isBlind) }),
    reasons: reasons.map(pick),
    changes: from ? [...added.map((f) => ({ sign: '+', ...pick(f) })), ...gone.map((f) => ({ sign: '-', ...pick(f) }))] : [],
    same: from ? facts.filter((f) => had.has(f.sig) && !isBlind(f)).map(pick) : [],
    commands: commands({ level, from, to, scripts, stay }),
    stay,
    note: NOTE,
  };
}

const pick = ({ text, level, act, at, run, pkg }) => ({ text, level, act, at, ...(run && { run }), ...(pkg && { pkg }) });

function headline({ level, from, to, added, gone, scripts, bothBad, blind }) {
  if (level === 'stop') return !from ? `Don't install this` : bothBad ? `Don't take this update, and move off ${from.version} too` : `Don't take this update`;
  if (level === 'ask' && blind) return `Decoy couldn't see everything ${from ? to.version : 'it'} does`;
  if (level === 'ask') return from ? `${to.version} does something ${from.version} didn't` : 'Worth a look before you say yes';
  if (from && gone.some((f) => f.level !== 'info')) return `${to.version} does less than ${from.version}, and nothing worrying is new`;
  if (from) return added.length ? `Nothing alarming is new in ${to.version}` : `${to.version} behaves just like ${from.version}`;
  return scripts.length ? 'Its install script kept to itself' : 'No install script, and nothing odd when it loads';
}

function commands({ level, from, to, scripts, stay }) {
  const spec = `${to.name}@${to.version}`;
  if (level === 'stop') return stay ? [{ label: 'Stay on the version you have', line: `npm install ${to.name}@${from.version} --save-exact` }] : [];
  const lines = [{ label: from ? 'Take the update' : 'Install it', line: `npm install ${spec}` }];
  if (scripts.length && scripts.every((s) => NAME.test(s))) lines.push({ label: level === 'ask' ? "If that's what you expect, let its script run" : 'Let its install script run', line: `npm approve-scripts ${scripts.join(' ')}` });
  return lines;
}
