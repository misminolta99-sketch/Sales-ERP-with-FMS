// =============================================================================
// Import your old Google Sheet into the database.
//
//   1. In Google Sheets: File → Download → Microsoft Excel (.xlsx)
//   2. From the main project folder run (keep the quotes):
//        npm run import -- "C:\Users\Minolta Chem\Downloads\Sales ERP.xlsx"
//      To only CHECK the file without saving anything, add  --dry-run  at the end.
//
// Safe to run again — anything already imported is skipped. See src/lib/importer.js.
// =============================================================================
import fs from 'node:fs';
import path from 'node:path';
import { createPrisma } from '../src/lib/prisma.js';
import { importWorkbook } from '../src/lib/importer.js';

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const file = args.find((a) => !a.startsWith('--'));
const prisma = createPrisma();

const LABEL = {
  data: 'Data            → Transactions',
  orders: 'FMS_Orders      → Order FMS',
  complaints: 'FMS_Complaints  → Complaints',
  log: 'FMS_Log         → Step history',
};

async function main() {
  if (!file) {
    console.log('Usage:  npm run import -- "C:\\path\\to\\your-sheet.xlsx"  [--dry-run]');
    return;
  }
  // npm runs this inside /server, so relative paths are taken from where you typed the command.
  const full = path.resolve(process.env.INIT_CWD || process.cwd(), file);
  if (!fs.existsSync(full)) {
    console.error(`❌ File not found: ${full}`);
    return;
  }
  if (!/\.xlsx$/i.test(full)) {
    console.error(
      '❌ Please give an .xlsx file (Google Sheets: File → Download → Microsoft Excel).'
    );
    return;
  }

  console.log(
    `\n📄 Reading ${path.basename(full)}${dryRun ? '   (DRY RUN — nothing will be saved)' : ''}…\n`
  );
  const s = await importWorkbook(prisma, full, { dryRun });

  for (const [tab, label] of Object.entries(LABEL)) {
    const t = s[tab];
    if (!t.found) {
      console.log(`   ${label}:  tab not found — skipped`);
      continue;
    }
    console.log(
      `   ${label}:  ${t.read} rows read · ${t.imported} ${dryRun ? 'to import' : 'imported'} · ${t.duplicates} already there · ${t.skipped} skipped`
    );
    if (tab === 'log' && t.addedOpenSteps)
      console.log(
        `      (+ ${t.addedOpenSteps} running steps created so in-progress records can continue)`
      );
    for (const p of t.problems) console.log(`      ⚠ ${p}`);
    if (t.skipped > t.problems.length)
      console.log(`      … and ${t.skipped - t.problems.length} more`);
  }
  console.log(
    dryRun
      ? '\n✅ Check finished — nothing was saved. Run again without --dry-run to import.\n'
      : '\n✅ Import finished. Open the app to see the data.\n'
  );
}

main()
  .catch((e) => {
    console.error('\n❌ Import failed — nothing was saved.\n', e.message);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
