// backup-proof: take a sample of your files back out of the backup and prove they are intact and openable.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { readZip } from './zip.js';

const SKIP = new Set(['.git', 'node_modules', '$RECYCLE.BIN', 'System Volume Information', '.Trash', '.DS_Store', 'Thumbs.db', 'desktop.ini']);
export function listTree(root, { max = 500000 } = {}) {
  const out = new Map(); const walk = (d) => {
    let ents; try { ents = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of ents) {
      if (SKIP.has(e.name) || e.isSymbolicLink() || out.size >= max) continue;
      const abs = path.join(d, e.name);
      if (e.isDirectory()) walk(abs); else if (e.isFile()) { try { const st = fs.statSync(abs); out.set(path.relative(root, abs).split(path.sep).join('/'), { size: st.size, mtime: st.mtimeMs }); } catch {} }
    }
  };
  walk(root); return out;
}
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// Is the file a real, openable file of its type? Cheap structural checks, no external programs.
export function openable(name, buf) {
  const ext = path.extname(name).toLowerCase();
  try {
    if (['.docx', '.xlsx', '.pptx', '.zip', '.odt', '.ods', '.epub', '.jar'].includes(ext)) { const z = readZip(buf); if (!z.names.length) return { ok: false, why: 'empty archive' }; for (const n of z.names.slice(0, 50)) if (!n.endsWith('/')) z.readBuf(n); if (ext === '.docx' && !z.names.includes('word/document.xml')) return { ok: false, why: 'not a Word document inside' }; if (ext === '.xlsx' && !z.names.includes('xl/workbook.xml')) return { ok: false, why: 'not an Excel workbook inside' }; return { ok: true }; }
    if (ext === '.pdf') return buf.subarray(0, 5).toString() === '%PDF-' && buf.subarray(-1024).toString('latin1').includes('%%EOF') ? { ok: true } : { ok: false, why: 'PDF start or end marker missing' };
    if (ext === '.jpg' || ext === '.jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf.subarray(-2048).includes(Buffer.from([0xff, 0xd9])) ? { ok: true } : { ok: false, why: 'JPEG is cut off or not a JPEG' };
    if (ext === '.png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) && buf.subarray(-12).includes(Buffer.from('IEND')) ? { ok: true } : { ok: false, why: 'PNG is cut off or not a PNG' };
    if (ext === '.gif') return /^GIF8[79]a/.test(buf.subarray(0, 6).toString('latin1')) && buf[buf.length - 1] === 0x3b ? { ok: true } : { ok: false, why: 'GIF is cut off' };
    if (['.mp4', '.mov', '.m4a', '.heic'].includes(ext)) return buf.subarray(4, 8).toString('latin1') === 'ftyp' ? { ok: true } : { ok: false, why: 'video/photo header missing' };
    if (['.txt', '.md', '.csv', '.json', '.xml', '.html'].includes(ext)) { if (buf.length && buf.subarray(0, 65536).every((b) => b === 0)) return { ok: false, why: 'only zero bytes (a placeholder or broken copy)' }; if (ext === '.json') JSON.parse(buf.toString('utf8').replace(/^﻿/, '')); return { ok: true }; }
    if (buf.length > 4096 && buf.subarray(0, 4096).every((b) => b === 0)) return { ok: false, why: 'starts with only zero bytes' };
    return { ok: true, unchecked: true };
  } catch (e) { return { ok: false, why: String(e.message || e).slice(0, 80) }; }
}

// Backup can be a folder that mirrors the source (maybe one level deeper, e.g. Backup/Documents/...) or a .zip.
export function openBackup(backup, sourceName) {
  if (/\.zip$/i.test(backup) && fs.statSync(backup).isFile()) {
    const z = readZip(fs.readFileSync(backup)); const files = new Map(), mtime = fs.statSync(backup).mtimeMs;
    // Windows PowerShell's Compress-Archive writes "sub\file.txt"; the zip standard says "sub/file.txt". Accept both.
    const real = new Map();
    for (const n of z.names) { const k = n.replace(/\\/g, '/'); if (!k.endsWith('/')) { files.set(k, { size: null, mtime }); real.set(k, n); } }
    return { kind: 'zip', files, get: (rel) => z.readBuf(real.get(rel) ?? rel), mtimeOf: () => mtime, dev: fs.statSync(backup).dev };
  }
  const files = listTree(backup);
  return { kind: 'folder', files, get: (rel) => fs.readFileSync(path.join(backup, rel)), mtimeOf: (rel) => files.get(rel)?.mtime ?? 0, dev: fs.statSync(backup).dev };
}
export function findPrefix(srcRels, bkFiles, sourceName) {   // "Backup/Documents/x.docx" vs "x.docx": detect the extra folder level
  const byBase = new Map(); for (const b of bkFiles.keys()) { const k = b.slice(b.lastIndexOf('/') + 1); if (!byBase.has(k)) byBase.set(k, []); byBase.get(k).push(b); }
  const counts = new Map();
  for (const rel of srcRels.slice(0, 3000)) for (const b of byBase.get(rel.slice(rel.lastIndexOf('/') + 1)) || []) { if (b === rel) counts.set('', (counts.get('') || 0) + 1); else if (b.endsWith('/' + rel)) { const p = b.slice(0, b.length - rel.length); counts.set(p, (counts.get(p) || 0) + 1); } }
  let best = '', n = 0; for (const [p, c] of counts) if (c > n || (c === n && p.endsWith(sourceName + '/'))) { best = p; n = c; }
  return best;
}
export function sample(src, n, rnd = Math.random) {   // half the newest files (staleness shows up there), half random
  const all = [...src.entries()].filter(([, f]) => f.size > 0);
  const newest = [...all].sort((a, b) => b[1].mtime - a[1].mtime).slice(0, Math.ceil(n / 2)).map(([r]) => r);
  const rest = all.map(([r]) => r).filter((r) => !newest.includes(r));
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  return [...newest, ...rest.slice(0, n - newest.length)];
}

export function prove({ source, backup, n = 20, rnd = Math.random, now = Date.now(), staleDays = 7 }) {
  const src = listTree(source), bk = openBackup(backup, path.basename(source)), rels = [...src.keys()];
  if (!src.size) throw new Error('no files in ' + source);
  const prefix = findPrefix(rels, bk.files, path.basename(source));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'backup-proof-')), results = [];
  try {
    for (const rel of sample(src, Math.min(n, src.size), rnd)) {
      const r = { file: rel, size: src.get(rel).size };
      const brel = prefix + rel;
      if (!bk.files.has(brel)) { r.status = 'missing'; results.push(r); continue; }
      let buf; try { buf = bk.get(brel); } catch (e) { r.status = 'unreadable'; r.why = e.message; results.push(r); continue; }
      const restored = path.join(tmp, rel); fs.mkdirSync(path.dirname(restored), { recursive: true }); fs.writeFileSync(restored, buf);   // a real restore, into a temporary folder
      const back = fs.readFileSync(restored), same = sha(back) === sha(fs.readFileSync(path.join(source, rel))), o = openable(rel, back);
      if (!o.ok) { r.status = 'broken'; r.why = o.why; }
      else if (same) r.status = 'ok';
      else r.status = src.get(rel).mtime > bk.mtimeOf(brel) + 2000 ? 'older' : 'different';
      results.push(r);
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  // coverage + staleness from the full lists (cheap: names only)
  const present = rels.filter((r) => bk.files.has(prefix + r)).length;
  const newestSrc = Math.max(...[...src.values()].map((f) => f.mtime)), newestBk = Math.max(0, ...[...bk.files.keys()].map((k) => bk.mtimeOf(k)));
  const notBacked = rels.filter((r) => !bk.files.has(prefix + r)).sort((a, b) => src.get(b).mtime - src.get(a).mtime).slice(0, 5);
  const warnings = [];
  let sameDisk = false; try { sameDisk = fs.statSync(source).dev === bk.dev; } catch {}   // same volume (on Windows: same volume serial)
  if (sameDisk) warnings.push('The backup is on the same disk as the files. If that disk dies, both are gone.');
  if (newestSrc - newestBk > staleDays * 864e5) warnings.push(`The backup looks stale: its newest file is ${Math.round((newestSrc - newestBk) / 864e5)} days older than your newest file.`);
  if (present / rels.length < 0.95) warnings.push(`Only ${Math.round(present / rels.length * 100)}% of your files are in the backup.` + (notBacked.length ? ' Newest missing: ' + notBacked.join(', ') : ''));
  const differs = results.filter((r) => r.status === 'different').map((r) => r.file);   // not older than your file, yet not identical: possible corruption
  if (differs.length) warnings.push(`${differs.length} backup file(s) differ from your files although the backup is not older: ${differs.slice(0, 5).join(', ')}. Open them to check.`);
  const bad = results.filter((r) => ['missing', 'broken', 'unreadable'].includes(r.status)).length, older = results.filter((r) => r.status === 'older').length;
  const verdict = bad ? 'FAIL' : warnings.length || older ? 'WARN' : 'OK';
  return { verdict, results, coverage: { present, total: rels.length }, warnings, prefix, backupKind: bk.kind, checkedAt: new Date(now).toISOString() };
}

export function report(r) {
  const L = [], icon = { ok: 'ok  ', older: 'old ', different: 'diff', missing: 'MISS', broken: 'BAD ', unreadable: 'BAD ' };
  const bad = r.results.filter((x) => ['missing', 'broken', 'unreadable'].includes(x.status));
  L.push(r.verdict === 'OK' ? `Backup OK: ${r.results.length} of ${r.results.length} files came back intact and openable.`
    : r.verdict === 'FAIL' ? `Backup has problems: ${bad.length} of ${r.results.length} files are missing or broken.`
    : `Backup works, but read the warnings: ${r.results.filter((x) => x.status === 'ok').length} of ${r.results.length} files are identical.`);
  for (const w of r.warnings) L.push('! ' + w);
  L.push('', `Coverage: ${r.coverage.present} of ${r.coverage.total} files are in the backup${r.prefix ? ` (under "${r.prefix}")` : ''}.`, '');
  for (const x of r.results) L.push(`  [${icon[x.status]}] ${x.file}` + (x.why ? `  - ${x.why}` : x.status === 'older' ? '  - backup has an older version' : x.status === 'different' ? '  - content differs from your file' : ''));
  return L.join('\n');
}
