// The written report of a check or a morning, for the owner's Box. Package text goes in code spans, so none of it is formatting.
import { createHash } from 'node:crypto';
import { code } from './code.js';

const ANSWER = { stop: "Don't take it", ask: 'Look first', quiet: 'Nothing new' };
const bullets = (facts) => facts.map((f) => `- ${code(f.text)}`);
const part = (title, facts) => (facts.length ? ['', `## ${title}`, ...bullets(facts)] : []);

/** A name Box accepts. The same check always gets the same one, so a later report becomes a new version of the file. */
export const fileName = (text) => text.replace(/^@/, '').replace(/[^\w.~-]+/g, '_').slice(0, 180);
/** Unique for each check. Names that lose something in the cleaning get a few letters that tell them apart. */
export function checkName(view) {
  const whole = `${view.name} ${view.from ? `${view.from} to ` : ''}${view.to}`;
  const plain = /^[a-z0-9.~-]+$/.test(view.name) && whole.length <= 180;
  return fileName(whole) + (plain ? '' : `-${createHash('sha256').update(whole).digest('hex').slice(0, 10)}`);
}

export function checkReport(view, publicUrl, at = new Date()) {
  const v = view.verdict, shown = new Set(v.reasons.map((r) => r.text));
  return [
    `# ${code(view.name)} ${view.from ? `${code(view.from)} to ` : ''}${code(view.to)}`,
    '', `**${ANSWER[v.level]}.** ${v.headline}.`,
    '', `Checked ${at.toISOString().slice(0, 16).replace('T', ' ')} UTC on Decoy's own computer, with fake keys.${view.staged ? ' This package is a staged example.' : ''}`,
    ...part('Why', v.reasons),
    ...part('Also new', v.changes.filter((f) => f.sign === '+' && !shown.has(f.text))),
    ...part('No longer does', v.changes.filter((f) => f.sign === '-')),
    ...part('The same as before', v.same),
    ...(v.commands.length ? ['', '## What to type', ...v.commands.map((c) => `- ${c.label}: ${code(c.line, 5000)}`)] : []),
    ...(publicUrl ? ['', `The recording: ${publicUrl}/?check=${encodeURIComponent(view.id)}`] : []),
    '', v.note, '',
  ].join('\n');
}

export function morningReport(morning, publicUrl) {
  return [
    `# Morning check, ${morning.at.slice(0, 10)}`,
    '', `Decoy tried ${morning.tried} ${morning.tried === 1 ? 'package' : 'packages'} waiting in ${code(morning.project)}.`,
    ...(morning.changed.length ? [] : ['', 'None of them did anything new that needs a look.']),
    ...morning.changed.flatMap((c) => ['', `## ${code(c.name)} ${c.from ? `${code(c.from)} to ` : ''}${code(c.to)}`, `**${ANSWER[c.level]}.** ${c.headline}.`,
      ...(publicUrl ? ['', `The recording: ${publicUrl}/?check=${encodeURIComponent(c.checkId)}`] : [])]),
    '', 'This is what happened in these runs. A package can still behave differently another day.', '',
  ].join('\n');
}
