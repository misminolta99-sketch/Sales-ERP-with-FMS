// Authentication + role checks used by every protected route.
//
//   router.get('/x', requireAuth, requireRole('ADMIN'), handler)
//
// requireAuth reads the login cookie, verifies it, then re-loads the user from
// the database on every request. That way a deactivated user, or one whose role
// was changed, is affected immediately — not only after the 8-hour cookie expires.
import { prisma } from '../lib/prisma.js';
import { COOKIE_NAME, verifyToken } from '../lib/auth.js';

export const ROLES = { ADMIN: 'ADMIN', SALES: 'SALES', VIEWER: 'VIEWER', CUSTOMER: 'CUSTOMER' };
export const STAFF = [ROLES.ADMIN, ROLES.SALES, ROLES.VIEWER];
export const WRITERS = [ROLES.ADMIN, ROLES.SALES];

export async function requireAuth(req, res, next) {
  try {
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) return res.status(401).json({ error: 'Please log in' });

    let payload;
    try {
      payload = verifyToken(token);
    } catch {
      return res.status(401).json({ error: 'Session expired, please log in again' });
    }

    const user = await prisma.user.findUnique({ where: { id: Number(payload.sub) } });
    if (!user || !user.active) return res.status(401).json({ error: 'Account not active' });

    req.user = user;
    next();
  } catch (err) {
    next(err);
  }
}

/** Allow only the listed roles. Use after requireAuth. */
export function requireRole(...allowed) {
  const list = allowed.flat();
  return (req, res, next) => {
    if (!req.user) return res.status(401).json({ error: 'Please log in' });
    if (!list.includes(req.user.role)) {
      return res.status(403).json({ error: 'You do not have permission to do this' });
    }
    next();
  };
}

// Handy shortcuts
export const staffOnly = requireRole(STAFF); // Admin, Sales, Viewer
export const writersOnly = requireRole(WRITERS); // Admin, Sales
export const adminOnly = requireRole(ROLES.ADMIN);
export const customerOnly = requireRole(ROLES.CUSTOMER);
