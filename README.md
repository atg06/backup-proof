# backup-proof

**Does your backup actually work?** backup-proof takes a sample of your files back out of the backup, puts them in a
temporary folder (a real restore), compares them with your files and checks they still open. Then it gives you a plain verdict.

```
npx github:atg06/backup-proof --source ~/Documents --backup /Volumes/MyDrive/Backup
npx github:atg06/backup-proof --source C:\Users\me\Documents --backup E:\Backup --sample 40
npx github:atg06/backup-proof --source ~/Photos --backup ~/photos-2025.zip
```

```
Backup has problems: 1 of 20 files are missing or broken.
! The backup looks stale: its newest file is 23 days older than your newest file.

Coverage: 1840 of 1912 files are in the backup (under "Documents/").

  [ok  ] taxes/2025.xlsx
  [old ] cv.docx  - backup has an older version
  [BAD ] scans/passport.pdf  - PDF start or end marker missing
  [MISS] projects/new-offer.docx
```

## Install
**Install only from this GitHub repository.** We have no npm account, so `backup-proof` is not on npm. A package with the same name there is not ours; do not use `npx backup-proof` or `npm install backup-proof`. Install from GitHub (needs Node.js 18+ and git):

```
npm install -g github:atg06/backup-proof
```

Then run `backup-proof ...`. To try it once without installing: `npx github:atg06/backup-proof ...`

## What it checks
- **Real restore:** It restores 20 files by default (`--sample`). Half of them are your newest files, because that is where stale backups show. The other half are picked at random.
- **Identical:** Each restored file is compared with your file using a SHA-256 hash.
- **Openable:** Structural checks for Word, Excel, PowerPoint, ZIP, PDF, JPEG, PNG, GIF, MP4/MOV/HEIC, JSON and text. These catch cut-off copies and zero-filled "placeholder" files.
- **Traps:**
  - A stale backup (`--stale-days`).
  - Files that never made it into the backup, newest first.
  - A backup on the same disk as your files.
- **Backups it understands:**
  - A folder that mirrors yours, even one level deeper, such as `Backup/Documents/...`.
  - OneDrive, Dropbox or Google Drive sync folders.
  - External drives, NAS shares.
  - `.zip` archives, including ones made by Windows "Compress-Archive" or "Send to > Compressed folder".
- **Exit code:** 0 = OK, 1 = warnings, 2 = problems. Use it in a monthly scheduled task. `--json` gives a machine-readable report.

It only **reads** your files and the backup. The temporary folder is deleted afterwards. No dependencies, no network.
Windows, macOS, Linux, Node.js 18+.

## Limits (honest)
- Backup programs that use their own format (Time Machine, Windows File History database, Veeam, restic, Borg...) cannot be read directly. Restore a folder with that program first, then point `--backup` at it.
- "Openable" is a structural check, not opening the file in Word. A file can pass and still have wrong content; the hash compare catches that when your copy still exists.

## Türkçe
Yedeğiniz gerçekten çalışıyor mu? backup-proof yedekten rastgele dosyaları (yarısı en yeni dosyalarınız) geçici bir klasöre geri yükler.
Sonra orijinalleriyle karşılaştırır ve açılıp açılmadıklarını kontrol eder.
Eski kalmış yedekleri, yedeğe hiç girmemiş dosyaları ve aynı diskteki yedekleri de uyarır.
Dosyalarınıza ve yedeğinize sadece okur, hiçbir şey değiştirmez.

## License
MIT
