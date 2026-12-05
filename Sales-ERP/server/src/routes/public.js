// =============================================================================
// /api/public — endpoints that work WITHOUT logging in (customers scanning the
// QR code on an invoice). They reveal nothing about orders or other customers.
//
//   GET  /public/complaint-options   the list of issue types for the form
//   POST /public/complaints          log a complaint → returns { code } only
//                                    rate-limited: 10 per hour per network
// =============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/errors.js';
import { validate } from '../middleware/validate.js';
import { publicComplaintLimiter } from '../middleware/rateLimits.js';
import { LISTS } from '../fms/config.js';
import { createComplaint } from '../fms/engine.js';

const router = Router();

router.get('/complaint-options', (req, res) => res.json({ issues: LISTS.issues }));

const complaintSchema = z.object({
  invoiceNo: z
    .string()
    .trim()
    .min(1, 'Invoice number is required')
    .max(30)
    .regex(/^[A-Za-z0-9/\-_. ]+$/, 'Invoice number has invalid characters'),
  party: z.string().trim().min(2, 'Company name is required').max(120),
  contact: z.string().trim().min(5, 'Please give a phone number or email').max(80),
  item: z.string().trim().max(120).optional(),
  issue: z.enum(LISTS.issues, { errorMap: () => ({ message: 'Please choose the type of issue' }) }),
  description: z.string().trim().max(2000).optional(),
  website: z.string().optional(), // hidden "honeypot" field — real people leave it empty
});

router.post(
  '/complaints',
  publicComplaintLimiter,
  validate(complaintSchema),
  asyncHandler(async (req, res) => {
    const { website, ...data } = req.body;
    // Spam bots fill every field. Pretend it worked, but save nothing.
    if (website) return res.status(201).json({ code: 'CMP-000' });

    const c = await createComplaint(prisma, data);
    res.status(201).json({ code: c.code });
  })
);

export default router;
