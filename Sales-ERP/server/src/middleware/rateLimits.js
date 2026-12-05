// IP-based rate limits (express-rate-limit).
// The per-USERNAME login lock (5 tries -> 15 min) lives in routes/auth.js and is
// stored in the database, so it survives server restarts.
import rateLimit from 'express-rate-limit';

const json429 = (message) => (req, res) => res.status(429).json({ error: message });

/**
 * Extra safety net on /auth/login: max 30 FAILED attempts per IP per 15 minutes.
 * Successful logins are not counted, so staff sharing the office internet
 * connection never block each other.
 */
export const loginIpLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  skipSuccessfulRequests: true,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: json429('Too many login attempts from this network. Try again in 15 minutes.'),
});

/** Public complaint form: 10 submissions per IP per hour. */
export const publicComplaintLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  handler: json429('Too many complaints submitted from this network. Please try again later.'),
});
