// Works out what someone typed: a package or a GitHub repo.
const NAME = /^(?:@[a-z0-9~][\w.~-]*\/)?[a-z0-9~][\w.~-]*$/i;
const REPO = /^[a-z0-9][a-z0-9-]*\/[\w.-]+$/i;

export function parse(input) {
  let text = input.trim().replace(/^["'`]|["'`]$/g, '');
  if (!text) return { kind: 'empty' };
  text = text.replace(/^(?:npm|pnpm|yarn|bun)\s+(?:install|i|add)\s+/i, '').replace(/(?:^|\s)-{1,2}[\w-]+/g, '').trim();
  const github = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+)/i.exec(text);
  if (github) return { kind: 'repo', repo: `${github[1]}/${github[2].replace(/\.git$/, '')}` };
  const npm = /^(?:https?:\/\/)?(?:www\.)?npmjs\.com\/package\/((?:@[^/\s]+\/)?[^/\s#?]+)/i.exec(text);
  if (npm) text = npm[1];
  const words = text.split(/\s+/);
  if (words.length > 1) return { kind: 'unclear', why: 'Type one package at a time. To check several, use your GitHub repo or drop your package.json.' };
  const at = text.indexOf('@', 1);
  const name = at > 0 ? text.slice(0, at) : text, to = at > 0 ? text.slice(at + 1) : undefined;
  if (NAME.test(name) && (!name.includes('/') || name.startsWith('@'))) return { kind: 'package', name: name.toLowerCase() === name ? name : name.toLowerCase(), ...(to && { to }) };
  if (REPO.test(text)) return { kind: 'repo', repo: text };
  return { kind: 'unclear', why: "That doesn't look like a package or a repo. Try something like puppeteer, or owner/repo." };
}
