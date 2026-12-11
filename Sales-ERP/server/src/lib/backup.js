// =============================================================================
// Backup / restore of the whole database as ONE JSON file.
// Used by:  npm run backup      and      npm run restore -- "<file>"
//
// A backup holds every table: users (with scrambled passwords), transactions,
// FMS orders, complaints, step history and the ENQ-/CMP- counters.
// Restoring puts everything back EXACTLY (same ids), so links between records
// and "who clicked Done" stay correct.
// =============================================================================

const FORMAT = 'minolta-erp-backup';
const VERSION = 1;

// Order matters: users first (other tables point to them), step logs last.
const TABLES = [
  ['users', 'user', 'User'],
  ['transactions', 'transaction', 'Transaction'],
  ['orders', 'order', 'Order'],
  ['complaints', 'complaint', 'Complaint'],
  ['stepLogs', 'stepLog', 'StepLog'],
  ['counters', 'counter', null], // no auto-number id
];

// Fields that must be turned back into dates / numbers when restoring.
const DATES = ['createdAt', 'updatedAt', 'lockedUntil', 'date', 'stepStartedAt', 'lostAt', 'startedAt', 'doneAt'];
const DECIMALS = ['qty', 'purchasePrice', 'sellingPrice'];

/** Reads every table into a plain object, ready to JSON.stringify. */
export async function makeBackup(db) {
  const out = { format: FORMAT, version: VERSION, createdAt: new Date().toISOString(), counts: {}, tables: {} };
  for (const [key, model] of TABLES) {
    const rows = await db[model].findMany({ orderBy: model === 'counter' ? { name: 'asc' } : { id: 'asc' } });
    // Prisma Decimal → string keeps every digit exactly.
    out.tables[key] = rows.map((r) =>
      Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v && typeof v === 'object' && 'toFixed' in v ? v.toString() : v]))
    );
    out.counts[key] = rows.length;
  }
  return out;
}

/** Checks that a parsed file really is one of our backups. */
export function checkBackup(data) {
  if (data?.format !== FORMAT || !data.tables) throw new Error('This file is not a Minolta ERP backup.');
  if (data.version > VERSION) throw new Error('This backup was made by a newer version of the app — update the app first.');
  return data;
}

function revive(row) {
  const r = { ...row };
  for (const k of DATES) if (r[k] != null) r[k] = new Date(r[k]);
  for (const k of DECIMALS) if (r[k] != null) r[k] = String(r[k]);
  return r;
}

/**
 * Replaces EVERYTHING in the database with the backup's contents.
 * Runs in one transaction: if anything fails, the database is left as it was.
 */
export async function restoreBackup(db, data) {
  checkBackup(data);
  await db.$transaction(
    async (tx) => {
      // Empty the tables (children first).
      await tx.stepLog.deleteMany();
      await tx.transaction.deleteMany();
      await tx.order.deleteMany();
      await tx.complaint.deleteMany();
      await tx.counter.deleteMany();
      await tx.user.deleteMany();

      for (const [key, model] of TABLES) {
        const rows = (data.tables[key] ?? []).map(revive);
        for (let i = 0; i < rows.length; i += 1000) {
          await tx[model].createMany({ data: rows.slice(i, i + 1000) });
        }
      }

      // Restored rows keep their ids, so move each auto-number past the highest id —
      // otherwise the next new record would try to reuse an existing id.
      for (const [, , table] of TABLES) {
        if (!table) continue;
        await tx.$executeRawUnsafe(
          `SELECT setval(pg_get_serial_sequence('"${table}"', 'id'), COALESCE((SELECT MAX(id) FROM "${table}"), 1), (SELECT COUNT(*) > 0 FROM "${table}"))`
        );
      }
    },
    { timeout: 600_000, maxWait: 30_000 }
  );
}
