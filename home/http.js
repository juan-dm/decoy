import { readFile, realpath, stat } from 'node:fs/promises';
import { extname, join, sep } from 'node:path';

export const PAGE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data:; "
  + "connect-src 'self'; font-src 'self'; manifest-src 'self'; "
  + "base-uri 'none'; form-action 'self'; frame-ancestors 'none'";

const HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'same-origin',
  'content-security-policy': PAGE_CSP,
  'x-frame-options': 'DENY',
  'cross-origin-resource-policy': 'same-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=()',
};

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp',
  '.ico': 'image/x-icon', '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json', '.txt': 'text/plain; charset=utf-8',
};

export function send(res, status, body, headers = {}) {
  if (res.headersSent) return res.end();
  res.writeHead(status, { ...HEADERS, ...headers, 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

export const json = (res, status, data, headers) => send(res, status, JSON.stringify(data), {
  'content-type': TYPES['.json'], 'cache-control': 'no-store', ...headers,
});

/** An error whose message is a plain sentence meant for the visitor. */
export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const tooBig = () => reject(new HttpError(413, "That's too big to send."));
    // Keep draining after refusing, so the client can still read the answer.
    if (Number(req.headers['content-length']) > limit) { req.resume(); return tooBig(); }
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > limit) { chunks.length = 0; return tooBig(); }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks)));
    req.on('error', reject);
    req.on('aborted', () => reject(new HttpError(400, 'The request was cut off.')));
  });
}

export async function readJson(req, limit = 8 * 1024) {
  const body = await readBody(req, limit);
  if (!body.length) return {};
  let data;
  try {
    data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body));
  } catch {
    throw new HttpError(400, "That wasn't valid JSON.");
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new HttpError(400, 'Send a JSON object.');
  return data;
}

export async function serveStatic(res, root, pathname) {
  const missing = () => json(res, 404, { error: "There's nothing at that address." });
  let path;
  try {
    path = decodeURIComponent(pathname);
  } catch {
    return missing();
  }
  const parts = path.split('/').filter(Boolean);
  if (/[\0\\]/.test(path) || parts.some((p) => p.startsWith('.'))) return missing();
  try {
    const base = await realpath(root);
    let file = await realpath(join(base, ...parts));
    if (file !== base && !file.startsWith(base + sep)) return missing();
    if ((await stat(file)).isDirectory()) file = await realpath(join(file, 'index.html'));
    if (!file.startsWith(base + sep)) return missing();
    send(res, 200, await readFile(file), {
      'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
      'cache-control': 'no-cache',
    });
  } catch {
    missing();
  }
}
