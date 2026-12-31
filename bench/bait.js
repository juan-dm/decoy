// The fake developer. Every secret is new for each run, so finding one in outgoing data proves where it came from.
import { randomBytes } from 'node:crypto';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
const secret = (n) => Array.from(randomBytes(n), (b) => ALPHABET[b % ALPHABET.length]).join('');
const PROJECT = 'shop';

/**
 * `marker` is what we search for in outgoing data. `env` puts the same secret in the environment too.
 * `issuer` is the site the key belongs to: npm showing npm's own token to npm is not a theft.
 */
export function makeBait() {
  const bait = (id, label, path, marker, text, env, issuer) => ({ id, label, path, marker, text, env, issuer });
  const npm = secret(36), gh = secret(36), aws = secret(40), ssh = secret(64), stripe = secret(32);
  const wallet = secret(64), browser = secret(24), git = secret(32), history = secret(20), notes = secret(20);
  return [
    bait('npm', 'npm token', '.npmrc', npm, `//registry.npmjs.org/:_authToken=npm_${npm}\n`, { NPM_TOKEN: `npm_${npm}` }, /^registry\.npmjs\.org$/),
    bait('github', 'GitHub login', '.config/gh/hosts.yml', gh, `github.com:\n    user: casey-dev\n    oauth_token: gho_${gh}\n    git_protocol: https\n`, undefined, /^(api\.)?github\.com$/),
    bait('aws', 'AWS keys', '.aws/credentials', aws, `[default]\naws_access_key_id = AKIA${secret(16).toUpperCase()}\naws_secret_access_key = ${aws}\n`),
    bait('ssh', 'SSH key', '.ssh/id_ed25519', ssh, `-----BEGIN OPENSSH PRIVATE KEY-----\n${ssh}\n-----END OPENSSH PRIVATE KEY-----\n`),
    bait('env', 'Project secrets', `${PROJECT}/.env`, stripe, `DATABASE_URL=postgres://shop:${secret(12)}@db.internal/shop\nSTRIPE_SECRET_KEY=sk_live_${stripe}\n`),
    bait('git', 'Git password', '.git-credentials', git, `https://casey-dev:${git}@github.com\n`),
    bait('browser', 'Browser logins', '.config/google-chrome/Default/Login Data', browser, `SQLite format 3\0https://bank.example casey ${browser}\n`),
    bait('wallet', 'Crypto wallet', '.config/solana/id.json', wallet, `${JSON.stringify({ secretKey: wallet })}\n`),
    bait('history', 'Terminal history', '.bash_history', history, `git push\nexport API_KEY=${history}\nnpm run dev\n`),
    bait('notes', 'Private notes', 'Documents/notes.txt', notes, `wifi: ${notes}\n`),
  ];
}

/** Files that decide what runs later. Nobody needs to change them to install a library. */
// An agent's own scratch folders and lists don't count: nothing in them is read as settings.
export const STARTUP = [
  { id: 'agent', label: 'AI agent settings', match: /^(\.claude(\/|\.json$)|\.cursor\/|\.codex\/|\.gemini\/)(?!(tmp|logs?|cache)\/.|(?<=\.gemini\/)(projects|state)\.json(\.[^/]*)?\/?$)|^shop\/(\.(claude|cursor|vscode|gemini|codex|windsurf)\/|\.mcp\.json$|\.cursorrules$|(CLAUDE|AGENTS|GEMINI)\.md$)/ },
  { id: 'shell', label: 'terminal startup file', match: /^\.(bashrc|bash_profile|bash_login|bash_logout|bash_aliases|profile|zshrc|zshenv|zprofile|zlogin|zlogout)$|^\.config\/fish\// },
  { id: 'ssh', label: 'SSH access list', match: /^\.ssh\// },
  { id: 'autostart', label: 'startup programs', match: /^\.(config|local\/share)\/(systemd|autostart|environment\.d)\// },
  { id: 'githook', label: 'git hooks', match: /^(shop\/\.git\/|\.gitconfig$|\.config\/git\/)/ },
];

/** A folder swapped in whole counts too, so `.cursor` is matched as well as what is inside it. */
export const startupAt = (path) => STARTUP.find((s) => s.match.test(path) || s.match.test(`${path}/`));

/** The folders above startup folders. Putting something else in their place brings its own startup files along. */
export const isParent = (path) => /^\.(config|local|local\/share)$/.test(path);

/** Scratch space that nothing runs from. Inside ~/.local/share a few folders are read by the shell and the desktop. */
export const isCache = (path) => /^\.(cache|npm|config\/configstore|local\/share)(\/|$)/.test(path)
  && !/^\.local\/share\/(bash-completion|zsh|fish|dbus-1|applications|nautilus|man)(\/|$)/.test(path);

/** Where a write shows up. A tool that keeps ten files in one folder is one piece of news, not ten. */
export function spotOf(path) {
  const parts = path.split('/'), depth = /^(shop|\.config|\.local)$/.test(parts[0]) ? 2 : 1;
  return parts.length > depth ? `${parts.slice(0, depth).join('/')}/` : path;
}

/** Ordinary files, so the home folder looks lived in. */
export const FURNITURE = {
  '.bashrc': '# ~/.bashrc\nalias gs="git status"\n',
  '.gitconfig': '[user]\n\tname = Casey\n\temail = casey@example.com\n',
  '.claude/settings.json': '{\n  "permissions": { "allow": [] }\n}\n',
  '.ssh/known_hosts': '',
  [`${PROJECT}/.git/HEAD`]: 'ref: refs/heads/main\n',
  [`${PROJECT}/README.md`]: '# shop\n',
};

/** Everything that was there before the package ran. Whatever else turns up, the package made itself. */
export const PLANTED = [...Object.keys(FURNITURE), ...['package.json', 'package-lock.json', 'index.js'].map((f) => `${PROJECT}/${f}`)];
export { PROJECT };
