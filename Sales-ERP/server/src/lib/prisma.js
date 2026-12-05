// One shared Prisma client for the whole server (creating many wastes DB connections).
// We use Prisma's "driver adapter" mode: Prisma talks to Postgres through the
// standard `pg` driver, so no extra engine binary is needed on Render.
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';

export function createPrisma(connectionString = process.env.DATABASE_URL) {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString }) });
}

export const prisma = createPrisma();
