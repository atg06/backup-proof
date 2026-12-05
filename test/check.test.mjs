import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { prove, openable, report, findPrefix } from '../src/check.js';
import { writeZip } from '../src/zip.js';

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'bp-'));
const w = (r, f, b, t) => { const p = path.join(r, f); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, b); if (t) fs.utimesSync(p, t / 1000, t / 1000); };
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj\n%%EOF\n'), PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(20), Buffer.from('IEND'), Buffer.alloc(4)]);
const DOCX = writeZip({ 'word/document.xml': '<w:document/>' });

function setup() {
  const src = tmp(), bk = tmp(), t = Date.now() - 864e5;
  const files = { 'cv.docx': DOCX, 'scan.pdf': PDF, 'photo/a.png': PNG, 'notes.txt': Buffer.from('hello'), 'data.json': Buffer.from('{"a":1}') };
  for (const [f, b] of Object.entries(files)) { w(src, f, b, t); w(bk, 'Documents/' + f, b, t); }
  return { src, bk };
}
test('a healthy backup (one folder deeper) passes', () => {
  const { src, bk } = setup(); const r = prove({ source: src, backup: bk, n: 10 });
  assert.equal(r.prefix, 'Documents/'); assert.ok(r.results.every((x) => x.status === 'ok')); assert.equal(r.coverage.present, 5);
  assert.ok(['OK', 'WARN'].includes(r.verdict));   // WARN only for "same disk" (temp folders share a disk in CI)
  assert.match(report(r), /5 of 5|files are identical/);
});
test('missing, cut-off and stale files are caught', () => {
  const { src, bk } = setup();
  fs.rmSync(path.join(bk, 'Documents/notes.txt')); w(bk, 'Documents/scan.pdf', PDF.subarray(0, 20), Date.now() - 864e5);
  w(src, 'new-report.pdf', PDF, Date.now()); w(src, 'cv.docx', writeZip({ 'word/document.xml': '<w:document>v2</w:document>' }), Date.now());
  const r = prove({ source: src, backup: bk, n: 10, staleDays: 0.5 }), by = Object.fromEntries(r.results.map((x) => [x.file, x.status]));
  assert.equal(by['notes.txt'], 'missing'); assert.equal(by['scan.pdf'], 'broken'); assert.equal(by['new-report.pdf'], 'missing'); assert.equal(by['cv.docx'], 'older');
  assert.equal(r.verdict, 'FAIL'); assert.ok(r.warnings.some((x) => /stale/.test(x))); assert.ok(r.warnings.some((x) => /new-report\.pdf/.test(x)));
});
test('a zip archive works as a backup', () => {
  const { src } = setup(), z = path.join(tmp(), 'b.zip'); const entries = {};
  for (const f of ['cv.docx', 'scan.pdf', 'photo/a.png', 'notes.txt', 'data.json']) entries[f] = fs.readFileSync(path.join(src, f));
  fs.writeFileSync(z, writeZip(entries));
  const r = prove({ source: src, backup: z, n: 5 }); assert.equal(r.backupKind, 'zip'); assert.ok(r.results.every((x) => x.status === 'ok'), JSON.stringify(r.results));
});
test('openable spots broken files by type', () => {
  assert.equal(openable('a.pdf', PDF).ok, true); assert.equal(openable('a.pdf', Buffer.from('<html>')).ok, false);
  assert.equal(openable('a.docx', Buffer.from('not zip')).ok, false); assert.equal(openable('a.docx', writeZip({ 'x.xml': 'y' })).ok, false);
  assert.equal(openable('a.jpg', Buffer.from([0xff, 0xd8, 1, 2, 0xff, 0xd9])).ok, true); assert.equal(openable('a.jpg', Buffer.from([0xff, 0xd8, 1, 2])).ok, false);
  assert.equal(openable('a.txt', Buffer.alloc(100)).ok, false); assert.equal(openable('a.json', Buffer.from('{bad')).ok, false);
  assert.equal(findPrefix(['a/b.txt'], new Map([['x/y/a/b.txt', {}]]), 'y'), 'x/y/');
});
test('a backup copy with different content (not just older) is never reported as OK', () => {
  const { src, bk } = setup(), t = Date.now() - 864e5;
  w(bk, 'Documents/notes.txt', Buffer.from('HELLO'), t);   // same date, different bytes: silent corruption
  const r = prove({ source: src, backup: bk, n: 10 });
  assert.equal(r.results.find((x) => x.file === 'notes.txt').status, 'different');
  assert.notEqual(r.verdict, 'OK'); assert.ok(r.warnings.some((x) => /notes\.txt/.test(x) && /differ/.test(x)), JSON.stringify(r.warnings));
});
test('the CLI refuses a --sample or --stale-days that is not a number instead of checking nothing', async () => {
  const { spawnSync } = await import('node:child_process'), { fileURLToPath } = await import('node:url');
  const { src, bk } = setup(), bin = new URL('../bin/backup-proof.js', import.meta.url);
  for (const extra of [['--sample', 'abc'], ['--sample', '0'], ['--stale-days', 'x']]) {
    const p = spawnSync(process.execPath, [fileURLToPath(bin),'--source', src, '--backup', bk, ...extra], { encoding: 'utf8' });
    assert.equal(p.status, 3, extra.join(' ') + ': ' + p.stdout + p.stderr); assert.match(p.stderr, /must be/);
  }
});
test('a zip made by Windows PowerShell (backslashes in names) finds files in subfolders', () => {
  const { src } = setup(), z = path.join(tmp(), 'ps.zip'), entries = {};
  for (const f of ['cv.docx', 'scan.pdf', 'photo/a.png', 'notes.txt', 'data.json']) entries[f.replace('/', '\\')] = fs.readFileSync(path.join(src, f));
  fs.writeFileSync(z, writeZip(entries));
  const r = prove({ source: src, backup: z, n: 5 });
  assert.equal(r.results.find((x) => x.file === 'photo/a.png').status, 'ok'); assert.equal(r.coverage.present, 5);
});
