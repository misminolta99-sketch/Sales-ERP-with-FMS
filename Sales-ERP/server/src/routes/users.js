// =============================================================================
// /api/users — user management (Admin only)
//
//   GET   /users                       list (never includes password hashes)
//   POST  /users                       add    {username, name, role, parties?, password?}
//                                      → if no password is given, a random one is made and
//                                        returned ONCE in the response
//   PATCH /users/:id                   change {name?, role?, parties?, active?}
//   POST  /users/:id/reset-password    {password?} → new password returned ONCE; also unlocks
//
// Safety rules:
//   - you cannot deactivate yourself or take away your own Admin role
//   - there must always be at least one active Admin
//   - Customer users must have at least one party name
// =============================================================================
import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { hashPassword } from '../lib/auth.js';
import { adminOnly, requireAuth } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';

const router = Router();
router.use(requireAuth, adminOnly);

const ROLES = ['ADMIN', 'SALES', 'VIEWER', 'CUSTOMER'];
const randomPassword = () => crypto.randomBytes(9).toString('base64url'); // 12 characters

const safeUser = (u) => ({
  id: u.id,
  username: u.username,
  name: u.name,
  role: u.role,
  active: u.active,
  parties: u.parties,
  locked: !!(u.lockedUntil && u.lockedUntil > new Date()),
  createdAt: u.createdAt,
  updatedAt: u.updatedAt,
});

const idParam = (req) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Invalid user id');
  return id;
};

const partiesSchema = z
  .array(z.string().trim().max(120))
  .max(50)
  .transform((list) => [...new Set(list.map((p) => p.replace(/\s+/g, ' ')).filter(Boolean))]);
const passwordSchema = z.string().min(8, 'Password must be at least 8 characters').max(100);

/** Customers need parties; everyone else gets none. */
function checkParties(role, parties) {
  if (role === 'CUSTOMER' && !parties?.length) {
    throw new HttpError(400, 'A customer login needs at least one party (company) name');
  }
  return role === 'CUSTOMER' ? parties : [];
}

async function activeAdminsExcept(id) {
  return prisma.user.count({ where: { role: 'ADMIN', active: true, id: { not: id } } });
}

// ------------------------------------------------------------------ list ----
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const users = await prisma.user.findMany({
      orderBy: [{ active: 'desc' }, { role: 'asc' }, { username: 'asc' }],
    });
    res.json({ users: users.map(safeUser) });
  })
);

// ------------------------------------------------------------------- add ----
const createSchema = z.object({
  username: z
    .string()
    .trim()
    .toLowerCase()
    .regex(
      /^[a-z0-9._-]{3,30}$/,
      'Username: 3–30 characters, letters, numbers, dot, dash or underscore only'
    ),
  name: z.string().trim().min(1, 'Name is required').max(80),
  role: z.enum(ROLES),
  parties: partiesSchema.optional(),
  password: passwordSchema.optional().or(z.literal('').transform(() => undefined)),
});

router.post(
  '/',
  validate(createSchema),
  asyncHandler(async (req, res) => {
    const { username, name, role, parties, password } = req.body;
    if (await prisma.user.findUnique({ where: { username } })) {
      throw new HttpError(409, `The username "${username}" is already taken`);
    }
    const pw = password ?? randomPassword();
    const u = await prisma.user.create({
      data: {
        username,
        name,
        role,
        parties: checkParties(role, parties),
        passwordHash: await hashPassword(pw),
      },
    });
    // The password is only ever shown here, once — it is stored scrambled.
    res.status(201).json({ user: safeUser(u), password: pw });
  })
);

// ---------------------------------------------------------------- change ----
const updateSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    role: z.enum(ROLES).optional(),
    parties: partiesSchema.optional(),
    active: z.boolean().optional(),
  })
  .refine((d) => Object.keys(d).length > 0, 'Nothing to change');

router.patch(
  '/:id',
  validate(updateSchema),
  asyncHandler(async (req, res) => {
    const id = idParam(req);
    const u = await prisma.user.findUnique({ where: { id } });
    if (!u) throw new HttpError(404, 'User not found');
    const b = req.body;
    const role = b.role ?? u.role;
    const active = b.active ?? u.active;

    if (id === req.user.id && (active === false || role !== 'ADMIN')) {
      throw new HttpError(400, 'You cannot deactivate yourself or remove your own Admin role');
    }
    if (
      u.role === 'ADMIN' &&
      u.active &&
      (role !== 'ADMIN' || !active) &&
      (await activeAdminsExcept(id)) === 0
    ) {
      throw new HttpError(400, 'There must always be at least one active Admin');
    }

    const updated = await prisma.user.update({
      where: { id },
      data: {
        name: b.name,
        role,
        active,
        parties: checkParties(role, b.parties ?? u.parties),
      },
    });
    res.json({ user: safeUser(updated) });
  })
);

// -------------------------------------------------------- reset password ----
router.post(
  '/:id/reset-password',
  validate(
    z.object({ password: passwordSchema.optional().or(z.literal('').transform(() => undefined)) })
  ),
  asyncHandler(async (req, res) => {
    const id = idParam(req);
    const u = await prisma.user.findUnique({ where: { id } });
    if (!u) throw new HttpError(404, 'User not found');
    const pw = req.body.password ?? randomPassword();
    const updated = await prisma.user.update({
      where: { id },
      data: { passwordHash: await hashPassword(pw), failedLogins: 0, lockedUntil: null },
    });
    res.json({ user: safeUser(updated), password: pw });
  })
);

export default router;
