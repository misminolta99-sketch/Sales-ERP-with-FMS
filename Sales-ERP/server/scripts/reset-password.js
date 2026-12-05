// =============================================================================
// Emergency password reset — run on your computer, changes ONLY that one user.
// No data is deleted.
//
//   npm run reset-password -- admin              → new random password, printed once
//   npm run reset-password -- admin "MyNew@Pass1" → sets that exact password
//
// It also unlocks the account (after 5 wrong tries) and re-activates it.
// Works against whichever database server/.env points to (local or Neon).
// =============================================================================
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import { createPrisma } from '../src/lib/prisma.js';

const [, , rawUsername, chosen] = process.argv;
const prisma = createPrisma();

async function main() {
  if (!rawUsername) {
    console.log('Usage:  npm run reset-password -- <username> ["new password"]');
    const users = await prisma.user.findMany({
      select: { username: true, role: true, active: true },
      orderBy: { id: 'asc' },
    });
    if (users.length) {
      console.log('\nUsers in this database:');
      for (const u of users)
        console.log(`   ${u.username.padEnd(16)} ${u.role}${u.active ? '' : '  (deactivated)'}`);
    }
    return;
  }

  const username = rawUsername.trim().toLowerCase();
  const user = await prisma.user.findUnique({ where: { username } });
  if (!user) {
    console.error(`❌ No user called "${username}". Run without a name to list users.`);
    return;
  }
  if (chosen !== undefined && chosen.length < 8) {
    console.error('❌ Please use at least 8 characters.');
    return;
  }

  const password = chosen ?? crypto.randomBytes(9).toString('base64url');
  await prisma.user.update({
    where: { id: user.id },
    data: {
      passwordHash: await bcrypt.hash(password, 12),
      failedLogins: 0,
      lockedUntil: null,
      active: true,
    },
  });

  console.log(`\n✅ Password reset for "${username}" (${user.role}).`);
  console.log(`   New password:  ${password}`);
  console.log('   Save it now — it is not shown again. The account is unlocked and active.\n');
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
