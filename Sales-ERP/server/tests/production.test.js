// The server in production mode: serves the built website and the API from one address.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from './helpers.js';

const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'dist-'));
fs.mkdirSync(path.join(dist, 'assets'));
fs.writeFileSync(
  path.join(dist, 'index.html'),
  '<!doctype html><title>Minolta Chem ERP</title><div id="root"></div>'
);
fs.writeFileSync(path.join(dist, 'assets', 'index-abc123.js'), 'console.log("app")'.repeat(200));
fs.writeFileSync(path.join(dist, 'robots.txt'), 'User-agent: *\nDisallow: /\n');
const app = createApp({ serveClient: true, clientDist: dist });

afterAll(() => prisma.$disconnect());

describe('production: one server for website + API', () => {
  it('serves the website for every page address (React Router takes over)', async () => {
    for (const p of ['/', '/login', '/fms', '/portal', '/complaint?inv=MG0950']) {
      const res = await request(app).get(p);
      expect(res.status, p).toBe(200);
      expect(res.text).toContain('Minolta Chem ERP');
      expect(res.headers['cache-control']).toBe('no-cache');
    }
  });

  it('build files are cached for a year and compressed; missing ones are a clean 404', async () => {
    const res = await request(app).get('/assets/index-abc123.js').set('Accept-Encoding', 'gzip');
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toMatch(/max-age=31536000.*immutable/);
    expect(res.headers['content-encoding']).toBe('gzip');
    const missing = await request(app).get('/assets/nope.js');
    expect(missing.status).toBe(404);
    expect(
      await request(app)
        .get('/robots.txt')
        .then((r) => r.text)
    ).toContain('Disallow: /');
  });

  it('API still answers JSON, including 404 for unknown API paths', async () => {
    expect((await request(app).get('/api/health')).body.ok).toBe(true);
    const nope = await request(app).get('/api/nope');
    expect(nope.status).toBe(404);
    expect(nope.body.error).toMatch(/Not found/);
    expect((await request(app).get('/api/auth/me')).status).toBe(401);
  });

  it('sends security headers', async () => {
    const res = await request(app).get('/');
    expect(res.headers['content-security-policy']).toMatch(/script-src 'self'/);
    expect(res.headers['content-security-policy']).toMatch(/frame-ancestors 'none'/);
    expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });
});
