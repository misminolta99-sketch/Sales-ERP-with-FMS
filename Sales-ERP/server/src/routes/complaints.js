// =============================================================================
// /api/fms/complaints — staff side of the complaints CRM
//
//   GET  /fms/complaints               list + KPIs  ?status=open|closed|all|late|soon|ok &search
//   GET  /fms/complaints/:id           one complaint + timeline + linked order (by invoice no.)
//   POST /fms/complaints/:id/done      {step}                        (Admin, Sales)
//   POST /fms/complaints/:id/decide    {step, decision: critical|normal}  (Admin ONLY — MD decision)
//
// Customers log complaints through the public form (routes/public.js).
// =============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { adminOnly, requireAuth, staffOnly, writersOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { decideComplaint, markComplaintDone } from '../fms/engine.js';
import { stepStatus } from '../fms/status.js';
import { logsByRecord, serializeComplaint } from '../fms/serialize.js';

const router = Router();
router.use(requireAuth, staffOnly);

const idParam = (req) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Invalid complaint id');
  return id;
};

async function loadComplaint(id) {
  const c = await prisma.complaint.findUnique({ where: { id } });
  if (!c) throw new HttpError(404, 'Complaint not found');
  const [logs, order] = await Promise.all([
    logsByRecord(prisma, 'COMPLAINT', [id]),
    prisma.order.findFirst({ where: { invoiceNo: c.invoiceNo }, select: { id: true, code: true } }),
  ]);
  return { ...serializeComplaint(c, logs.get(id) ?? []), relatedOrder: order };
}

const listQuery = z.object({
  status: z.enum(['open', 'closed', 'all', 'late', 'soon', 'ok']).default('open'),
  search: z.string().trim().max(100).optional(),
});

router.get(
  '/',
  validate(listQuery, 'query'),
  asyncHandler(async (req, res) => {
    const q = req.validQuery;
    const where = {};
    if (q.status === 'closed') where.status = 'CLOSED';
    else if (q.status !== 'all') where.status = 'OPEN';
    if (q.search) {
      where.OR = ['code', 'party', 'invoiceNo', 'item', 'issue'].map((f) => ({
        [f]: { contains: q.search, mode: 'insensitive' },
      }));
    }

    const rows = await prisma.complaint.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 2000,
    });
    const logs = await logsByRecord(
      prisma,
      'COMPLAINT',
      rows.map((r) => r.id)
    );
    const now = Date.now();
    let complaints = rows.map((c) => serializeComplaint(c, logs.get(c.id) ?? []));
    if (['late', 'soon', 'ok'].includes(q.status)) {
      complaints = complaints.filter((c) => {
        const open = c.log.find((l) => !l.doneAt);
        return open && stepStatus(open.startedAt, open.plannedHours, now).key === q.status;
      });
    }

    const [byStatus, byPriority, stepsDone, stepsOnTime] = await Promise.all([
      prisma.complaint.groupBy({ by: ['status'], _count: true }),
      prisma.complaint.groupBy({ by: ['priority'], where: { status: 'OPEN' }, _count: true }),
      prisma.stepLog.count({
        where: { kind: 'COMPLAINT', doneAt: { not: null }, plannedHours: { gt: 0 } },
      }),
      prisma.stepLog.count({
        where: { kind: 'COMPLAINT', result: 'ON_TIME', plannedHours: { gt: 0 } },
      }),
    ]);
    const n = (arr, key, val) => arr.find((x) => x[key] === val)?._count ?? 0;

    res.json({
      complaints,
      summary: {
        open: n(byStatus, 'status', 'OPEN'),
        closed: n(byStatus, 'status', 'CLOSED'),
        awaitingMd: n(byPriority, 'priority', 'AWAITING_MD'),
        critical: n(byPriority, 'priority', 'CRITICAL'),
        stepsDone,
        stepsOnTime,
        onTimePct: stepsDone ? Math.round((stepsOnTime / stepsDone) * 100) : 0,
      },
    });
  })
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => res.json({ complaint: await loadComplaint(idParam(req)) }))
);

router.post(
  '/:id/done',
  writersOnly,
  validate(z.object({ step: z.number().int().min(0) })),
  asyncHandler(async (req, res) => {
    const id = idParam(req);
    await markComplaintDone(prisma, id, req.user, { expectedStep: req.body.step });
    res.json({ complaint: await loadComplaint(id) });
  })
);

router.post(
  '/:id/decide',
  adminOnly, // the MD decision is for Admin users only
  validate(z.object({ step: z.number().int().min(0), decision: z.enum(['critical', 'normal']) })),
  asyncHandler(async (req, res) => {
    const id = idParam(req);
    await decideComplaint(prisma, id, req.user, {
      decision: req.body.decision,
      expectedStep: req.body.step,
    });
    res.json({ complaint: await loadComplaint(id) });
  })
);

export default router;
