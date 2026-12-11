// =============================================================================
// RESTORE — replaces EVERYTHING in the database with a backup file.
//
//   npm run restore -- "C:\...\minolta-backup-2026-12-05_10-30.json"
//
// ⚠️ Everything currently in the database is replaced by the backup's contents.
//    It shows what is in the file and asks you to type RESTORE before doing anything.
//    Tip: run `npm run backup` first, so you can go back if you picked the wrong file.
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline/promises';
import { createPrisma } from '../src/lib/prisma.js';
import { checkBackup, restoreBackup } from '../src/lib/backup.js';

const prisma = createPrisma();
const args = process.argv.slice(2);
const file = args.find((a) => !a.startsWith('--'));

async function main() {
  if (!file) {
    console.log('Usage:  npm run restore -- "C:\\path\\to\\minolta-backup-….json"');
    return;
  }
  const full = path.resolve(process.env.INIT_CWD || process.cwd(), file);
  if (!fs.existsSync(full)) {
    console.error(`❌ File not found: ${full}`);
    return;
  }

  const data = checkBackup(JSON.parse(fs.readFileSync(full, 'utf8')));
  const c = data.counts;
  const [users, tx, orders] = await Promise.all([prisma.user.count(), prisma.transaction.count(), prisma.order.count()]);

  console.log(`\n📦 Backup made on ${new Date(data.createdAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} (IST) contains:`);
  console.log(`     ${c.users} users · ${c.transactions} transactions · ${c.orders} FMS orders · ${c.complaints} complaints · ${c.stepLogs} history rows`);
  console.log(`\n⚠️  It will REPLACE what the database has now: ${users} users · ${tx} transactions · ${orders} FMS orders\n`);

  let ok = args.includes('--yes'); // for automated tests only
  if (!ok) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question('   Type RESTORE (in capitals) to continue, or anything else to cancel: ');
    rl.close();
    ok = answer.trim() === 'RESTORE';
  }
  if (!ok) {
    console.log('\n   Cancelled — nothing was changed.\n');
    return;
  }

  console.log('\n   Restoring… (this can take a minute for large backups)');
  await restoreBackup(prisma, data);
  console.log('\n✅ Restore complete. Everyone keeps the passwords they had when the backup was made.\n');
}

main()
  .catch((e) => {
    console.error('\n❌ Restore failed — nothing was changed.\n  ', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
