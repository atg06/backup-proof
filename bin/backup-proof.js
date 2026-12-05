#!/usr/bin/env node
// backup-proof: does your backup actually work? Takes a sample of files back out of it and proves they are intact.
import { createRequire } from 'node:module';
import { prove, report } from '../src/check.js';
const argv = process.argv.slice(2), flags = new Set(argv.filter((a) => a.startsWith('--')));
const val = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : null; };
if (flags.has('--version')) { console.log(createRequire(import.meta.url)('../package.json').version); process.exit(0); }
const source = val('--source'), backup = val('--backup');
if (!source || !backup) {
  console.log(`backup-proof - does your backup actually work?

  backup-proof --source ~/Documents --backup /Volumes/Drive/Backup
  backup-proof --source C:\\Users\\me\\Documents --backup E:\\Backup\\Documents --sample 40
  backup-proof --source ~/Photos --backup ~/photos-2025.zip

It copies a sample of files back out of the backup into a temporary folder (a real restore), compares them
with your files, checks they open (Word, Excel, PDF, JPEG, PNG, ZIP, video...), and warns about stale backups,
missing files and backups on the same disk. Your files and the backup are only read, never changed.

  --sample 20      how many files to restore (half of them your newest files)
  --stale-days 7   warn when the backup is this much older than your newest file
  --json
  --version`); process.exit(source || backup ? 1 : 0);
}
const n = +(val('--sample') ?? 20), staleDays = +(val('--stale-days') ?? 7);
if (!Number.isInteger(n) || n < 1) { console.error('backup-proof: --sample must be a whole number of 1 or more'); process.exit(3); }
if (!Number.isFinite(staleDays) || staleDays < 0) { console.error('backup-proof: --stale-days must be a number of 0 or more'); process.exit(3); }
try {
  const r = prove({ source, backup, n, staleDays });
  console.log(flags.has('--json') ? JSON.stringify(r, null, 2) : report(r));
  process.exit(r.verdict === 'FAIL' ? 2 : r.verdict === 'WARN' ? 1 : 0);
} catch (e) { console.error('backup-proof: ' + e.message); process.exit(3); }
