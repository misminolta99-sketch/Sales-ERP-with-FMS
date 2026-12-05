// POST /api/auth/login   POST /api/auth/logout   GET /api/auth/me
import { Router } from 'express';
import bcrypt from 'bcrypt';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/errors.js';
import { validate } from '../middleware/validate.js';
import { requireAuth } from '../middleware/auth.js';
import { loginIpLimiter } from '../middleware/rateLimits.js';
import { COOKIE_NAME, checkPassword, cookieOptions, publicUser, signToken } from '../lib/auth.js';

const router = Router();

export const MAX_FAILED_LOGINS = 5;
export const LOCK_MINUTES = 15;

const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1, 'Username is required').max(50),
  password: z.string().min(1, 'Password is required').max(200),
});

// A fixed hash used when the username does not exist, so the response time is
// the same either way (an attacker cannot tell which usernames are real).
const DUMMY_HASH = bcrypt.hashSync('not-a-real-password', 12);

router.post(
  '/login',
  loginIpLimiter,
  validate(loginSchema),
  asyncHandler(async (req, res) => {
    const { username, password } = req.body;
    const user = await prisma.user.findUnique({ where: { username } });
    const now = new Date();

    // 1) Locked?
    if (user?.lockedUntil && user.lockedUntil > now) {
      const mins = Math.ceil((user.lockedUntil - now) / 60000);
      return res.status(429).json({
        error: `Too many wrong passwords. Try again in ${mins} minute${mins === 1 ? '' : 's'}.`,
      });
    }

    // 2) Check password (always run bcrypt, even for unknown users)
    const ok = await checkPassword(password, user?.passwordHash ?? DUMMY_HASH);

    if (!user || !ok) {
      if (user) {
        // If an old lock has expired, start counting from zero again.
        const prior = user.lockedUntil && user.lockedUntil <= now ? 0 : user.failedLogins;
        const failed = prior + 1;
        const lock = failed >= MAX_FAILED_LOGINS;
        await prisma.user.update({
          where: { id: user.id },
          data: {
            failedLogins: lock ? 0 : failed,
            lockedUntil: lock ? new Date(now.getTime() + LOCK_MINUTES * 60000) : null,
          },
        });
        if (lock) {
          return res.status(429).json({
            error: `Too many wrong passwords. Account locked for ${LOCK_MINUTES} minutes.`,
          });
        }
      }
      return res.status(401).json({ error: 'Wrong username or password' });
    }

    if (!user.active) return res.status(403).json({ error: 'This account has been deactivated' });

    // 3) Success: reset counters, set cookie
    if (user.failedLogins || user.lockedUntil) {
      await prisma.user.update({
        where: { id: user.id },
        data: { failedLogins: 0, lockedUntil: null },
      });
    }
    res.cookie(COOKIE_NAME, signToken(user), cookieOptions());
    res.json({ user: publicUser(user) });
  })
);

router.post('/logout', (req, res) => {
  const { maxAge, ...opts } = cookieOptions(); // eslint-disable-line no-unused-vars
  res.clearCookie(COOKIE_NAME, opts);
  res.json({ ok: true });
});

router.get('/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

export default router;
