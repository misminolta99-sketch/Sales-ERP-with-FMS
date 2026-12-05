import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import express from 'express';
import cookieParser from 'cookie-parser';
import { app, prisma, resetDb, makeUser, loginAs, PASSWORD } from './helpers.js';
import {
  requireAuth,
  staffOnly,
  writersOnly,
  adminOnly,
  customerOnly,
} from '../src/middleware/auth.js';
import { errorHandler } from '../src/lib/errors.js';

beforeEach(resetDb);
afterAll(() => prisma.$disconnect());

describe('POST /api/auth/login', () => {
  it('logs in, sets an httpOnly cookie and never returns the password hash', async () => {
    await makeUser('alice', 'SALES');
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'Alice ', password: PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body.user).toMatchObject({ username: 'alice', role: 'SALES' });
    expect(res.body.user.passwordHash).toBeUndefined();
    const cookie = res.headers['set-cookie'][0];
    expect(cookie).toMatch(/mc_session=/);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it('wrong password → 401 with a JSON error', async () => {
    await makeUser('alice', 'SALES');
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'alice', password: 'nope' });
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: 'Wrong username or password' });
  });

  it('unknown user → same 401 message', async () => {
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'ghost', password: 'x' });
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Wrong username or password');
  });

  it('missing fields → 400', async () => {
    const res = await request(app).post('/api/auth/login').send({ username: '' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBeTruthy();
  });

  it('5 wrong passwords → locked for 15 minutes, even with the right password', async () => {
    await makeUser('bob', 'SALES');
    for (let i = 1; i <= 4; i++) {
      const r = await request(app)
        .post('/api/auth/login')
        .send({ username: 'bob', password: 'bad' });
      expect(r.status).toBe(401);
    }
    const fifth = await request(app)
      .post('/api/auth/login')
      .send({ username: 'bob', password: 'bad' });
    expect(fifth.status).toBe(429);
    expect(fifth.body.error).toMatch(/locked for 15 minutes/);

    const right = await request(app)
      .post('/api/auth/login')
      .send({ username: 'bob', password: PASSWORD });
    expect(right.status).toBe(429);

    const u = await prisma.user.findUnique({ where: { username: 'bob' } });
    const mins = (u.lockedUntil - Date.now()) / 60000;
    expect(mins).toBeGreaterThan(14);
    expect(mins).toBeLessThanOrEqual(15);
  });

  it('lock expires after 15 minutes', async () => {
    await makeUser('carol', 'SALES', {
      lockedUntil: new Date(Date.now() - 1000), // lock already expired
    });
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'carol', password: PASSWORD });
    expect(res.status).toBe(200);
  });

  it('deactivated user cannot log in', async () => {
    await makeUser('dave', 'SALES', { active: false });
    const res = await request(app)
      .post('/api/auth/login')
      .send({ username: 'dave', password: PASSWORD });
    expect(res.status).toBe(403);
  });
});

describe('GET /api/auth/me and logout', () => {
  it('401 without a cookie', async () => {
    const res = await request(app).get('/api/auth/me');
    expect(res.status).toBe(401);
    expect(res.body.error).toBeTruthy();
  });

  it('returns the logged-in user, then 401 after logout', async () => {
    await makeUser('erin', 'CUSTOMER', { parties: ['Sunrise Paints Pvt Ltd'] });
    const agent = await loginAs('erin');
    const me = await agent.get('/api/auth/me');
    expect(me.status).toBe(200);
    expect(me.body.user).toMatchObject({
      username: 'erin',
      role: 'CUSTOMER',
      parties: ['Sunrise Paints Pvt Ltd'],
    });

    await agent.post('/api/auth/logout').expect(200);
    const after = await agent.get('/api/auth/me');
    expect(after.status).toBe(401);
  });

  it('a user deactivated after login is blocked immediately', async () => {
    const u = await makeUser('frank', 'SALES');
    const agent = await loginAs('frank');
    await prisma.user.update({ where: { id: u.id }, data: { active: false } });
    const res = await agent.get('/api/auth/me');
    expect(res.status).toBe(401);
  });

  it('a forged cookie is rejected', async () => {
    const res = await request(app).get('/api/auth/me').set('Cookie', 'mc_session=abc.def.ghi');
    expect(res.status).toBe(401);
  });
});

describe('role middleware', () => {
  // A tiny test app with one route per guard.
  const t = express();
  t.use(cookieParser());
  t.get('/staff', requireAuth, staffOnly, (q, r) => r.json({ ok: true }));
  t.get('/write', requireAuth, writersOnly, (q, r) => r.json({ ok: true }));
  t.get('/admin', requireAuth, adminOnly, (q, r) => r.json({ ok: true }));
  t.get('/customer', requireAuth, customerOnly, (q, r) => r.json({ ok: true }));
  t.use(errorHandler);

  const matrix = {
    ADMIN: { staff: 200, write: 200, admin: 200, customer: 403 },
    SALES: { staff: 200, write: 200, admin: 403, customer: 403 },
    VIEWER: { staff: 200, write: 403, admin: 403, customer: 403 },
    CUSTOMER: { staff: 403, write: 403, admin: 403, customer: 200 },
  };

  for (const [role, expected] of Object.entries(matrix)) {
    it(`${role} gets the right access`, async () => {
      await makeUser(role.toLowerCase(), role);
      const login = await request(app)
        .post('/api/auth/login')
        .send({ username: role.toLowerCase(), password: PASSWORD });
      const cookie = login.headers['set-cookie'][0].split(';')[0];
      for (const [path, status] of Object.entries(expected)) {
        const res = await request(t).get(`/${path}`).set('Cookie', cookie);
        expect(res.status, `${role} → /${path}`).toBe(status);
      }
    });
  }
});

describe('misc', () => {
  it('unknown API route → 404 JSON', async () => {
    const res = await request(app).get('/api/nope');
    expect(res.status).toBe(404);
    expect(res.body.error).toMatch(/Not found/);
  });
});
