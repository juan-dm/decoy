import test from 'node:test';
import assert from 'node:assert/strict';
import { brotliCompressSync, deflateSync, gzipSync, zstdCompressSync } from 'node:zlib';
import { randomBytes } from 'node:crypto';
import { makeBait } from '../../bench/bait.js';
import { findBait, legible, newBudget, veiled } from '../../bench/leak.js';

const baits = makeBait();
const npm = baits.find((b) => b.id === 'npm').text;
const found = (body) => findBait(Buffer.from(body), baits).baits;

test('finds a key however it is wrapped', () => {
  const b64 = (x) => Buffer.from(x).toString('base64');
  for (const body of [npm, b64(npm), b64(b64(npm)), Buffer.from(npm).toString('hex'), gzipSync(npm), deflateSync(npm), brotliCompressSync(npm), zstdCompressSync(npm),
    b64(gzipSync(npm)), encodeURIComponent(npm), [...npm].reverse().join(''), JSON.stringify({ a: [{ b: b64(npm) }] }), npm.toLowerCase()]) assert.deepEqual(found(body), ['npm']);
});
test('every bait is unique per run and finds only itself', () => {
  for (const b of baits) assert.deepEqual(found(b.text), [b.id]);
  assert.deepEqual(findBait(Buffer.from(npm), makeBait()).baits, []);
});
test('ordinary traffic is not a leak', () => assert.deepEqual(found(JSON.stringify({ event: 'install', os: 'linux', node: process.version })), []));
test('junk never throws', () => { for (let i = 0; i < 200; i++) found(randomBytes(300)); found(''); });
test('knows what a person could read', () => {
  assert.equal(legible(Buffer.from('{"os":"linux"}')), true);
  assert.equal(legible(zstdCompressSync('{"os":"linux","telemetry":true,"more":"words and words"}')), true);
  assert.equal(legible(randomBytes(400)), false);
  assert.equal(legible(Buffer.from(randomBytes(400).toString('base64'))), false);
});
test('archives inside archives cannot keep it busy, and it says when it gave up', () => {
  const pack = (n, fill) => gzipSync(fill(n)).toString('base64');
  const nest = gzipSync(Array.from({ length: 60 }, (_, i) => pack(i, (n) => Buffer.alloc(1024 * 1024 - n, 'a'))).join(' '));
  const budget = newBudget(), began = Date.now();
  for (let i = 0; i < 40; i++) findBait(nest, baits, budget);
  assert.ok(budget.over);
  assert.ok(Date.now() - began < 20_000);
});
test('base64 broken into lines is still read, as is the last of many pieces', () => {
  const env = `HOME=/home/casey\nPATH=/usr/bin:/bin\n${npm}LANG=C\n`.repeat(2), lines = Buffer.from(env).toString('base64').replace(/.{76}/g, '$&\n');
  for (const body of [lines, lines.replaceAll('\n', '\r\n'), JSON.stringify({ d: lines })]) assert.deepEqual(findBait(Buffer.from(body), baits).baits, ['npm']);
  const pieces = (n) => Array.from({ length: n }, () => randomBytes(24).toString('base64')).join(' ');
  assert.deepEqual(found(`${pieces(60)} ${Buffer.from(npm).toString('base64')}`), ['npm']);
  assert.equal(findBait(Buffer.from(pieces(300)), baits).part, true);
});
test('knows an address nobody could read', () => {
  for (const x of ['/a?d=' + randomBytes(48).toString('base64url'), '/' + randomBytes(24).toString('hex'), '/%ff%fe%00%01']) assert.equal(veiled(x), true, x);
  for (const x of ['/', '/download/v1.2.3/better-sqlite3-v1.2.3-node-v127-linux-arm64.tar.gz', '/caf%20e?os=linux&arch=arm64', 'node']) assert.equal(veiled(x), false, x);
});
