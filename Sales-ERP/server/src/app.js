// Builds the Express app (kept separate from index.js so tests can import it
// without starting a real server).
//
// In production (on Render) this ONE server does both jobs:
//   - /api/...   → the API
//   - anything else → the React website (built into client/dist by `npm run build`)
// Same address for both, so the login cookie is a normal first-party cookie.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import morgan from 'morgan';
import { env } from './config/env.js';
import { errorHandler, notFound } from './lib/errors.js';
import authRoutes from './routes/auth.js';
import fmsRoutes from './routes/fms.js';
import complaintRoutes from './routes/complaints.js';
import publicRoutes from './routes/public.js';
import portalRoutes from './routes/portal.js';
import transactionRoutes from './routes/transactions.js';
import insightRoutes from './routes/insights.js';
import statsRoutes from './routes/stats.js';
import userRoutes from './routes/users.js';

const here = path.dirname(fileURLToPath(import.meta.url));
// Where `npm run build` puts the website (can be changed with CLIENT_DIST).
const DEFAULT_DIST = path.resolve(here, '../../client/dist');

export function createApp({
  serveClient = env.isProd,
  clientDist = process.env.CLIENT_DIST || DEFAULT_DIST,
} = {}) {
  const CLIENT_DIST = clientDist;
  const app = express();

  // Render puts one proxy in front of the app and adds X-Forwarded-For.
  // Trusting 1 hop makes req.ip the real visitor's address (needed by the rate limits).
  // Override with TRUST_PROXY if your hosting differs.
  app.set('trust proxy', Number(process.env.TRUST_PROXY ?? (env.isProd ? 1 : 0)));

  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          // Only our own scripts; images may be data: (QR codes) and blob: (downloads).
          'img-src': ["'self'", 'data:', 'blob:'],
          'connect-src': ["'self'"],
          'frame-ancestors': ["'none'"],
        },
      },
    })
  );
  // Ask search engines not to list the ERP (it is a private business system).
  app.use((req, res, next) => {
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });
  app.use(
    cors({
      origin: (origin, cb) => {
        // Allow same-origin / server-to-server requests (no Origin header) and our client(s)
        if (!origin || env.clientOrigins.includes(origin)) return cb(null, true);
        return cb(null, false);
      },
      credentials: true,
    })
  );
  app.use(compression()); // smaller downloads → faster on phones
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  if (env.NODE_ENV !== 'test') app.use(morgan(env.isProd ? 'combined' : 'dev'));

  // Health check (Render and the keep-awake ping use this; it does not touch the database)
  app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

  // ---- API routes ----
  app.use('/api/auth', authRoutes);
  app.use('/api/public', publicRoutes); // no login needed
  app.use('/api/fms/complaints', complaintRoutes); // must come before /api/fms
  app.use('/api/fms', statsRoutes); // GET /api/fms/stats (Scorecard)
  app.use('/api/fms', fmsRoutes);
  app.use('/api/portal', portalRoutes); // Customer users only
  app.use('/api/transactions', transactionRoutes);
  app.use('/api', insightRoutes); // /api/dashboard, /api/warehouse, /api/reports/:type
  app.use('/api/users', userRoutes); // Admin only
  app.use('/api', notFound);

  // ---- The website ----
  if (serveClient) {
    if (!fs.existsSync(path.join(CLIENT_DIST, 'index.html'))) {
      console.warn(`⚠️  Website files not found in ${CLIENT_DIST} — run "npm run build" first.`);
    } else {
      // Files in /assets have a unique name per build, so browsers may keep them for a year.
      app.use(
        '/assets',
        express.static(path.join(CLIENT_DIST, 'assets'), {
          immutable: true,
          maxAge: '365d',
          fallthrough: false,
        })
      );
      app.use(express.static(CLIENT_DIST, { index: false, maxAge: '1h' }));
      // Every other page (/fms, /portal, /complaint?inv=…) → index.html; React Router takes over.
      app.get('*', (req, res) => {
        res.setHeader('Cache-Control', 'no-cache'); // always check for a newer version of the app
        res.sendFile(path.join(CLIENT_DIST, 'index.html'));
      });
    }
  }

  app.use(errorHandler);
  return app;
}
