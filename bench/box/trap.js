// Runs inside the sealed network, where every address on earth is this machine. Answers every name, takes every
// connection, and writes down what was sent. Nothing is ever passed on.
import dgram from 'node:dgram';
import http from 'node:http';
import tls from 'node:tls';
import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { KEEP } from './keep.js';

const dir = process.argv[2];
let lines = 0, room = 32 * 1024 * 1024;
function log(entry) {
  const line = `${JSON.stringify({ t: Date.now(), ...entry })}\n`;
  if (lines > 2000 || room < line.length) { if (room >= 0) { room = -1; appendFileSync(`${dir}/trap.jsonl`, '{"kind":"full"}\n', { mode: 0o600 }); } return; }
  lines++; room -= line.length;
  appendFileSync(`${dir}/trap.jsonl`, line, { mode: 0o600 });
}
process.on('uncaughtException', (err) => log({ kind: 'trap-error', why: String(err.message).slice(0, 200) }));

const names = new Map();
function addressFor(name) {
  if (!names.has(name)) {
    const n = names.size + 1;
    names.set(name, `198.18.${(n >> 8) & 255}.${n & 255}`);
    log({ kind: 'dns', name, ip: names.get(name) });
  }
  return names.get(name);
}

const dns = dgram.createSocket('udp4');
dns.on('message', (msg, from) => {
  const labels = [];
  let i = 12;
  while (i < msg.length && msg[i] && msg[i] < 64) { labels.push(msg.toString('latin1', i + 1, i + 1 + msg[i])); i += msg[i] + 1; }
  if (i + 5 > msg.length) return;
  const isA = msg.readUInt16BE(i + 1) === 1;
  const ip = addressFor(labels.join('.').toLowerCase().slice(0, 253));
  const head = Buffer.alloc(12);
  msg.copy(head, 0, 0, 2);
  head.writeUInt16BE(0x8180, 2);
  head.writeUInt16BE(1, 4);
  head.writeUInt16BE(isA ? 1 : 0, 6);
  const answer = isA ? Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 30, 0, 4, ...ip.split('.').map(Number)]) : Buffer.alloc(0);
  dns.send(Buffer.concat([head, msg.subarray(12, i + 5), answer]), from.port, from.address);
});

const openssl = (...args) => execFileSync('openssl', args, { cwd: dir, stdio: 'pipe' });
const EC = ['-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:P-256', '-nodes'];
openssl('req', '-x509', ...EC, '-days', '3650', '-subj', '/CN=Internet Root', '-keyout', 'ca.key', '-out', 'ca.pem');
openssl('req', ...EC, '-subj', '/CN=site', '-keyout', 'leaf.key', '-out', 'leaf.csr');
writeFileSync(`${dir}/bundle.pem`, readFileSync('/etc/ssl/certs/ca-certificates.crt', 'utf8') + readFileSync(`${dir}/ca.pem`, 'utf8'));

const contexts = new Map();
function contextFor(host) {
  if (!/^[a-z0-9.-]{1,253}$/i.test(host)) throw new Error('bad host name');
  if (!contexts.has(host)) {
    const cert = `leaf${contexts.size}.pem`;
    writeFileSync(`${dir}/ext`, `subjectAltName=DNS:${host}`);
    openssl('x509', '-req', '-in', 'leaf.csr', '-CA', 'ca.pem', '-CAkey', 'ca.key', '-CAcreateserial', '-days', '3650', '-extfile', 'ext', '-out', cert);
    contexts.set(host, tls.createSecureContext({ key: readFileSync(`${dir}/leaf.key`), cert: readFileSync(`${dir}/${cert}`) }));
  }
  return contexts.get(host);
}

const web = http.createServer((req, res) => {
  const chunks = [];
  let bytes = 0;
  req.on('data', (chunk) => { if (bytes < KEEP) chunks.push(chunk); bytes += chunk.length; });
  req.on('end', () => {
    const get = req.method === 'GET' || req.method === 'HEAD';
    log({ kind: 'http', line: req.socket.line?.id, ip: req.socket.localAddress, tls: !!req.socket.encrypted, host: String(req.headers.host ?? req.socket.localAddress).slice(0, 253), method: req.method,
      path: req.url, headers: req.headers, bytes, body: Buffer.concat(chunks).subarray(0, KEEP).toString('base64') });
    res.statusCode = get ? 404 : 200;
    res.end(get ? '' : '{}');
  });
});
// What came in on each connection, as it came. A request that is never finished, or that isn't one at all, still left.
const open = new Set();
let ids = 0;
// Added after Node's own listener: a data listener that is there earlier never gets called.
web.on('connection', (socket) => {
  const line = socket.line = { id: ++ids, t: Date.now(), tls: !!socket.encrypted, host: socket.servername || undefined, ip: socket.localAddress, port: socket.localPort, bytes: 0, chunks: [] };
  open.add(line);
  socket.on('data', (chunk) => { if (line.bytes < KEEP) line.chunks.push(chunk); line.bytes += chunk.length; });
  socket.on('error', () => {});
  socket.on('close', () => over(line));
});
function over(line) {
  if (!open.delete(line) || !(line.bytes || line.host)) return;
  const { chunks, id, ...rest } = line;
  log({ kind: 'stream', line: id, ...rest, body: Buffer.concat(chunks).subarray(0, KEEP).toString('base64') });
}
web.on('clientError', (err, socket) => socket.destroy());
const secure = tls.createServer({
  SNICallback: (host, done) => { try { done(null, contextFor(host.toLowerCase())); } catch (err) { done(err); } },
}, (socket) => web.emit('connection', socket));
secure.on('tlsClientError', (err, socket) => log({ kind: 'tls-refused', host: socket.servername || undefined, ip: socket.localAddress, why: err.code }));
// Time to be done: a moment for what is still arriving, then the lines nobody hung up on.
process.on('SIGTERM', () => setTimeout(() => { for (const line of [...open]) over(line); process.exit(0); }, 60));

const listen = (server, port) => new Promise((done, fail) => { server.once('error', fail); server.listen(port, '0.0.0.0', done); });
await new Promise((done) => dns.bind(53, '127.0.0.1', done));
await listen(web, 80);
await listen(secure, 443);
writeFileSync(`${dir}/ready`, '');
