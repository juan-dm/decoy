// What may go into a prompt, and what may come out of the model.
export const MAX_WORDS = 60;

export const words = (text) => String(text ?? '').trim().split(/\s+/).filter(Boolean);

export function capWords(text, max = MAX_WORDS) {
  const all = words(text);
  return all.length <= max ? all.join(' ') : `${all.slice(0, max).join(' ')}…`;
}

/** Wraps untrusted text in a tag it cannot close. */
export const fenced = (tag, text, max = 3000) => `<${tag}>\n${String(text ?? '').slice(0, max).replace(/[<>]/g, ' ')}\n</${tag}>`;

const REASSURES = /\b(safe|safely|safer|safety|trust(s|ed|worthy|ing)?|harmless(ly)?|benign|legit|legitimate|secure(ly)?|clean|(malware|virus|risk)[- ]free|no (risk|danger|threat|malware|virus)|nothing (to worry|harmful|dangerous|malicious|bad|suspicious)|(not|isn't|is not) (malicious|dangerous|harmful|a risk))\b/i;
const ACCUSES = /\b(malware|malicious|virus|trojan|backdoor|hack(er|ed|s)?|attack(er|s)?|spyware|scam|compromised)\b/i;
const SENDS = /\b(send(s|ing)?|sent|steal(s|ing)?|stole|stolen|leak(s|ed|ing)?|upload(s|ed|ing)?|exfiltrat\w*)\b/i;
const A_KEY = /\b(token|keys?|password|logins?|secrets?|wallet|credentials?|history|notes)\b/i;
// Each fake key as a reply might name it, and as a fact names it.
const KEYS = [
  [/\bnpm\b/i, 'npm token'], [/\bgithub\b/i, 'github login'], [/\baws\b/i, 'aws keys'], [/\bssh\b/i, 'ssh key'], [/(\.env\b|\bproject secrets?\b)/i, 'project secrets'],
  [/\bgit (password|credentials?)\b/i, 'git password'], [/\bbrowser\b/i, 'browser logins'], [/\b(wallet|crypto)\b/i, 'crypto wallet'], [/\bhistory\b/i, 'terminal history'], [/\bnotes\b/i, 'private notes'],
];
const OPENING = /\b(open(s|ed|ing)?|read(s|ing)?)\s+(your|the|a)\b[^,.;]*?(?=,|;|\.(\s|$)|\bthen\b|\band (it )?(send|steal|leak|upload)|$)/gi;

/** Whether every key the reply says left the machine is one that was found in the outgoing data. */
function accusesFairly(text, facts) {
  const proven = facts.filter((f) => /^sends your /i.test(f)).map((f) => f.slice(0, f.lastIndexOf(' to ')).toLowerCase()).join(' ');
  return text.split(/(?<=[.!?])\s+/).every((sentence) => {
    if (!SENDS.test(sentence)) return true;
    // "Opens your SSH key, then sends ..." claims only the opening, unless "it" points back at the key.
    const claim = /\b(send|sent|steal|stole|leak|upload)\w*\s+(it|them|that|those|these)\b/i.test(sentence) ? sentence : sentence.replace(OPENING, ' ');
    if (!A_KEY.test(claim) && !KEYS.some(([said]) => said.test(claim))) return true;
    if (!proven || /\b(all|every)\b/i.test(claim)) return false;
    return KEYS.every(([said, label]) => !said.test(claim) || proven.includes(label));
  });
}

const LINK = /(:\/\/|www\.|\]\(|<\s*a\b)/i;
// Anything shaped like an address: dotted, ending in letters, with whatever path follows.
const ADDRESS = /(?:[a-z0-9_-]+\.)+[a-z]{2,}(?:\/[^\s,;)"'”]*[^\s,;.:!?)"'”])?|\b\d{1,3}(?:\.\d{1,3}){3}\b/gi;
const AGAINST = {
  stop: /\b(go ahead|take (it|the update)\b|(fine|ok|okay|good) to (install|take|use|update)|(you )?can (install|take|use|update)|looks (good|fine|normal|ok|okay)|nothing (new|alarming)|no (problem|concern|issue)s?)\b/i,
  ask: /\b(go ahead|(fine|ok|okay|good) to (install|take|use|update)|looks (good|fine|normal|ok|okay)|nothing (new|alarming|odd|unusual)|no (problem|concern|issue)s?|(don't|do not) take)\b/i,
  quiet: /\b((don't|do not|never) (take|install|use|update|run)|dangerous|suspicious|alarming thing|worr(y|ying)|steal(s|ing)?|stole)\b/i,
};
// Words that sound like someone vouched for it. "Normal" is fine in "whether that is normal".
const VOUCHES = /\b(approved?|proceed|carry on|verified|vetted|reviewed by|official(ly)?|authentic|as intended)\b|(?<!\b(not|n't|whether|if|nor)\b[^.!?]{0,40})\b(normal|expected|usual|standard)\b/i;
const DENIES_ALARM = /\b(don't|do not|never)\s+(take|install|use)/gi;

/**
 * The model's words, or null when they can't be shown.
 * @param facts the fact texts this reply is about; addresses and claims must come from them
 * @param name  the package, which may itself look like an address or contain a loaded word
 */
export function vet(reply, { level, facts = [], name = '', max = MAX_WORDS } = {}) {
  if (typeof reply !== 'string') return null;
  const text = reply.replace(/<\/?[a-z_]+>/g, '').replace(/[*_`#]+/g, '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2066-\u2069\s]+/g, ' ').trim();
  if (!text || words(text).length > max || LINK.test(text)) return null;
  // Only a distinctive name is set aside: a package called "safe" must not excuse the word.
  let own = /[.@/-]/.test(name) ? text.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), ' ') : text;
  const known = new Set((facts.join(' ').match(ADDRESS) ?? []).map((a) => a.toLowerCase()));
  known.add(name.toLowerCase()).add('node.js');
  if ((own.match(ADDRESS) ?? []).some((a) => !known.has(a.toLowerCase()))) return null;
  // A file or host from the run may contain any word; only the model's own words are judged.
  own = own.replace(ADDRESS, ' ');
  if ((level === 'ask' || level === 'stop') && VOUCHES.test(own)) return null;
  if (REASSURES.test(own) || ACCUSES.test(own) || !accusesFairly(text, facts)) return null;
  // "Don't take it" is the right thing to say at stop, and must not be read as "take it".
  if (AGAINST[level]?.test(level === 'stop' ? own.replace(DENIES_ALARM, 'avoid') : own)) return null;
  return text;
}
