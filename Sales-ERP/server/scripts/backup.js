// =============================================================================
// BACKUP — saves the whole database into one file on this computer.
//
//   npm run backup
//      → backups\minolta-backup-2026-12-05_10-30.json  (inside the project folder)
//   npm run backup -- "D:\My Backups"      → saves into that folder instead
//
// Works on whichever database server\.env points to (your live Neon database).
// ⚠️ The file contains ALL your business data and scrambled passwords — keep it
//    private (e.g. a company Google Drive / pen drive). It is never uploaded to GitHub.
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { createPrisma } from '../src/lib/prisma.js';
import { makeBackup } from '../src/lib/backup.js';

const prisma = createPrisma();
const target = process.argv.slice(2).find((a) => !a.startsWith('--'));
// npm runs this inside /server — put backups in the main project folder unless told otherwise.
const where = (p) => path.resolve(process.env.INIT_CWD || process.cwd(), p);

async function main() {
  const dir = target ? where(target) : path.resolve(process.cwd(), '..', 'backups');
  fs.mkdirSync(dir, { recursive: true });

  const ist = new Date(Date.now() + 5.5 * 3600 * 1000).toISOString(); // India time for the file name
  const file = path.join(dir, `minolta-backup-${ist.slice(0, 10)}_${ist.slice(11, 16).replace(':', '-')}.json`);

  console.log('\n💾 Reading the database…');
  const data = await makeBackup(prisma);
  fs.writeFileSync(file, JSON.stringify(data));

  const c = data.counts;
  console.log('\n✅ Backup saved:');
  console.log(`   ${file}`);
  console.log(`   ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
  console.log(
    `   ${c.users} users · ${c.transactions} transactions · ${c.orders} FMS orders · ${c.complaints} complaints · ${c.stepLogs} step history rows`
  );
  console.log('\n   Copy it somewhere safe (Google Drive / pen drive). To restore later:');
  console.log(`   npm run restore -- "${file}"\n`);
}

main()
  .catch((e) => {
    console.error('\n❌ Backup failed:', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
