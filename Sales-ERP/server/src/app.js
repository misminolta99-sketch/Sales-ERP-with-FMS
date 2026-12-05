// Builds the Express app (kept separate from index.js so tests can import it
// without starting a real server).
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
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

export function createApp() {
  const app = express();

  // Render (and the Netlify proxy in front of it) add X-Forwarded-For headers.
  // Trusting 2 hops makes req.ip the real visitor IP, which the rate limits need.
  // Override with TRUST_PROXY if your hosting differs.
  app.set('trust proxy', Number(process.env.TRUST_PROXY ?? (env.isProd ? 2 : 0)));

  app.use(helmet());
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
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());
  if (env.NODE_ENV !== 'test') app.use(morgan(env.isProd ? 'combined' : 'dev'));

  // Health check (Render pings this)
  app.get('/api/health', (req, res) => res.json({ ok: true, time: new Date().toISOString() }));

  // ---- Routes ----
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
  app.use(errorHandler);
  return app;
}
