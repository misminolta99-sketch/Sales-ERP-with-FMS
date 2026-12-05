// Shared helpers for API tests. Tests run against the TEST database from .env.test.
import request from 'supertest';
import bcrypt from 'bcrypt';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

export const app = createApp();
export { prisma };

export const PASSWORD = 'Test@12345';
let cachedHash;

/** Empty every table. */
export async function resetDb() {
  await prisma.stepLog.deleteMany();
  await prisma.transaction.deleteMany();
  await prisma.order.deleteMany();
  await prisma.complaint.deleteMany();
  await prisma.counter.deleteMany();
  await prisma.user.deleteMany();
}

/** Create a user with the shared test password. */
export async function makeUser(username, role, extra = {}) {
  cachedHash ??= await bcrypt.hash(PASSWORD, 4); // low cost = fast tests
  return prisma.user.create({
    data: { username, name: username, role, passwordHash: cachedHash, ...extra },
  });
}

/** Log in and return a supertest agent that keeps the cookie. */
export async function loginAs(username, password = PASSWORD) {
  const agent = request.agent(app);
  const res = await agent.post('/api/auth/login').send({ username, password });
  if (res.status !== 200)
    throw new Error(`login failed for ${username}: ${res.status} ${res.text}`);
  return agent;
}
