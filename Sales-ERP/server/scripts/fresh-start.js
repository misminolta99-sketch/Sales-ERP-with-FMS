// =============================================================================
// FRESH START — deletes ALL data and leaves one Admin login, ready for real data.
//
//   npm run fresh-start
//
// Deletes: transactions, FMS orders, lost enquiries, complaints, step history,
//          and ALL users (staff + customers). Then creates a new "admin" user
//          with a random password (printed once).
//
// ⚠️  This cannot be undone. It asks you to type DELETE before doing anything.
//     It works on whichever database server/.env points to (local or Neon).
// =============================================================================
import crypto from 'node:crypto';
import readline from 'node:readline/promises';
import bcrypt from 'bcrypt';
import { createPrisma } from '../src/lib/prisma.js';

const prisma = createPrisma();

async function main() {
  const [users, tx, orders, complaints] = await Promise.all([
    prisma.user.count(),
    prisma.transaction.count(),
    prisma.order.count(),
    prisma.complaint.count(),
  ]);

  console.log('\n⚠️  FRESH START — this permanently deletes everything in the database:');
  console.log(
    `     ${tx} transactions, ${orders} FMS orders, ${complaints} complaints, ${users} users`
  );
  console.log('   and creates one new Admin login.\n');

  // Allow "--yes" only for automated tests; people must type DELETE.
  let ok = process.argv.includes('--yes');
  if (!ok) {
    const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
    const answer = await rl.question(
      '   Type DELETE (in capitals) to continue, or anything else to cancel: '
    );
    rl.close();
    ok = answer.trim() === 'DELETE';
  }
  if (!ok) {
    console.log('\n   Cancelled — nothing was changed.\n');
    return;
  }

  const password = crypto.randomBytes(9).toString('base64url');
  await prisma.$transaction(async (db) => {
    await db.stepLog.deleteMany();
    await db.transaction.deleteMany();
    await db.order.deleteMany();
    await db.complaint.deleteMany();
    await db.counter.deleteMany();
    await db.user.deleteMany();
    // Numbering restarts: first enquiry ENQ-1001, first complaint CMP-301.
    await db.counter.createMany({
      data: [
        { name: 'order', value: 1000 },
        { name: 'complaint', value: 300 },
      ],
    });
    await db.user.create({
      data: {
        username: 'admin',
        name: 'Administrator',
        role: 'ADMIN',
        passwordHash: await bcrypt.hash(password, 12),
      },
    });
  });

  console.log('\n✅ Done. The database is empty and ready for your real data.');
  console.log('   ┌────────────────────────────────────────────┐');
  console.log(`   │  Username: admin                           │`);
  console.log(`   │  Password: ${password.padEnd(32)}│`);
  console.log('   └────────────────────────────────────────────┘');
  console.log('   Save this password now — it is shown only once.');
  console.log('   (Forgot it later?  npm run reset-password -- admin)\n');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
