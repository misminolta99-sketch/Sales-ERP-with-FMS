// =============================================================================
// /api/fms — Order FMS endpoints (complaints live in routes/complaints.js)
//
//   GET  /fms/config                  step configuration (staff)
//   GET  /fms/suggestions             party / item names for the New Enquiry form
//   GET  /fms/orders                  list + KPI summary   ?status&stage&owner&salesPerson&search
//   GET  /fms/orders/:id              one order with its full step timeline
//   POST /fms/orders                  new enquiry                     (Admin, Sales)
//   POST /fms/orders/:id/done         {step, invoiceNo?}              (Admin, Sales)
//   POST /fms/orders/:id/decide       {step, decision, reason?, remark?} (Admin, Sales)
//   GET  /fms/lost                    lost register + summaries  ?reason&salesPerson&search&from&to
//
// `step` = the step number shown on the user's screen when they clicked. If the
// order has moved on since, the server answers 409 instead of skipping a step.
// =============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { requireAuth, staffOnly, writersOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { LISTS, ORDER_DECISION_STEP, ORDER_STEPS, publicConfig } from '../fms/config.js';
import { createEnquiry, decideOrder, markOrderDone } from '../fms/engine.js';
import { stepStatus } from '../fms/status.js';
import { logsByRecord, serializeOrder } from '../fms/serialize.js';

const router = Router();
router.use(requireAuth, staffOnly); // every route below: Admin, Sales or Viewer

const idParam = (req) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Invalid order id');
  return id;
};

async function loadOrder(id) {
  const o = await prisma.order.findUnique({ where: { id } });
  if (!o) throw new HttpError(404, 'Order not found');
  const logs = await logsByRecord(prisma, 'ORDER', [id]);
  return serializeOrder(o, logs.get(id) ?? []);
}

// ------------------------------------------------------------------- config --
router.get('/config', (req, res) => res.json(publicConfig()));

router.get(
  '/suggestions',
  asyncHandler(async (req, res) => {
    const [txParties, orderParties, txItems, orderItems] = await Promise.all([
      prisma.transaction.findMany({
        distinct: ['sellingParty'],
        select: { sellingParty: true },
        take: 500,
      }),
      prisma.order.findMany({ distinct: ['party'], select: { party: true }, take: 500 }),
      prisma.transaction.findMany({ distinct: ['item'], select: { item: true }, take: 500 }),
      prisma.order.findMany({ distinct: ['item'], select: { item: true }, take: 500 }),
    ]);
    const uniq = (arr) => [...new Set(arr.filter(Boolean))].sort((a, b) => a.localeCompare(b));
    res.json({
      parties: uniq([...txParties.map((p) => p.sellingParty), ...orderParties.map((p) => p.party)]),
      items: uniq([...txItems.map((p) => p.item), ...orderItems.map((p) => p.item)]),
    });
  })
);

// -------------------------------------------------------------------- list ---
const listQuery = z.object({
  // active (default) | completed | lost | all | late | soon | ok   (last three = live status of active orders)
  status: z.enum(['active', 'completed', 'lost', 'all', 'late', 'soon', 'ok']).default('active'),
  stage: z.coerce.number().int().min(0).optional(),
  owner: z.string().trim().max(40).optional(),
  salesPerson: z.string().trim().max(60).optional(),
  search: z.string().trim().max(100).optional(),
});

router.get(
  '/orders',
  validate(listQuery, 'query'),
  asyncHandler(async (req, res) => {
    const q = req.validQuery;
    const dbStatus = {
      active: 'ACTIVE',
      late: 'ACTIVE',
      soon: 'ACTIVE',
      ok: 'ACTIVE',
      completed: 'COMPLETED',
      lost: 'LOST',
    }[q.status];

    const where = {};
    if (dbStatus) where.status = dbStatus;
    if (q.salesPerson) where.salesPerson = q.salesPerson;
    if (q.search) {
      where.OR = ['code', 'party', 'item', 'invoiceNo'].map((f) => ({
        [f]: { contains: q.search, mode: 'insensitive' },
      }));
    }

    const rows = await prisma.order.findMany({ where, orderBy: { createdAt: 'desc' }, take: 2000 });
    const logs = await logsByRecord(
      prisma,
      'ORDER',
      rows.map((r) => r.id)
    );
    const now = Date.now();

    let orders = rows.map((o) => serializeOrder(o, logs.get(o.id) ?? []));
    // Filters that depend on the current step
    orders = orders.filter((o) => {
      const step = ORDER_STEPS[o.currentStep];
      if (q.stage !== undefined && (o.status !== 'ACTIVE' || step.stageIndex !== q.stage))
        return false;
      if (q.owner && (o.status !== 'ACTIVE' || step.owner !== q.owner)) return false;
      if (['late', 'soon', 'ok'].includes(q.status)) {
        const open = o.log.find((l) => !l.doneAt);
        if (!open || stepStatus(open.startedAt, open.plannedHours, now).key !== q.status)
          return false;
      }
      return true;
    });

    // KPI summary for the whole FMS (not affected by filters)
    const [byStatus, stepsDone, stepsOnTime] = await Promise.all([
      prisma.order.groupBy({ by: ['status'], _count: true }),
      prisma.stepLog.count({
        where: { kind: 'ORDER', doneAt: { not: null }, plannedHours: { gt: 0 } },
      }),
      prisma.stepLog.count({
        where: { kind: 'ORDER', result: 'ON_TIME', plannedHours: { gt: 0 } },
      }),
    ]);
    const count = (s) => byStatus.find((x) => x.status === s)?._count ?? 0;

    res.json({
      orders,
      summary: {
        active: count('ACTIVE'),
        completed: count('COMPLETED'),
        lost: count('LOST'),
        stepsDone,
        stepsOnTime,
        onTimePct: stepsDone ? Math.round((stepsOnTime / stepsDone) * 100) : 0,
      },
      serverTime: new Date(now).toISOString(),
    });
  })
);

router.get(
  '/orders/:id',
  asyncHandler(async (req, res) => res.json({ order: await loadOrder(idParam(req)) }))
);

// ----------------------------------------------------------------- actions ---
const optionalText = (max) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);

const enquirySchema = z.object({
  party: z.string().trim().min(1, 'Party name is required').max(120),
  item: z.string().trim().min(1, 'Item is required').max(120),
  packing: optionalText(60),
  qty: z.coerce.number().positive('Quantity must be more than 0').max(10_000_000),
  unit: z.enum(LISTS.units).default('kg'),
  source: z.enum(LISTS.sources).optional(),
  salesPerson: optionalText(60),
});

router.post(
  '/orders',
  writersOnly,
  validate(enquirySchema),
  asyncHandler(async (req, res) => {
    const o = await createEnquiry(prisma, req.body, req.user);
    res.status(201).json({ order: await loadOrder(o.id) });
  })
);

const doneSchema = z.object({
  step: z.number().int().min(0),
  invoiceNo: z.string().trim().max(30).optional(),
});

router.post(
  '/orders/:id/done',
  writersOnly,
  validate(doneSchema),
  asyncHandler(async (req, res) => {
    const id = idParam(req);
    await markOrderDone(prisma, id, req.user, {
      invoiceNo: req.body.invoiceNo,
      expectedStep: req.body.step,
    });
    res.json({ order: await loadOrder(id) });
  })
);

const decideSchema = z.object({
  step: z.number().int().min(0),
  decision: z.enum(['won', 'lost']),
  reason: z.enum(LISTS.lostReasons).optional(),
  remark: z.string().trim().max(300).optional(),
});

router.post(
  '/orders/:id/decide',
  writersOnly,
  validate(decideSchema),
  asyncHandler(async (req, res) => {
    const id = idParam(req);
    const { step, ...rest } = req.body;
    await decideOrder(prisma, id, req.user, { ...rest, expectedStep: step });
    res.json({ order: await loadOrder(id) });
  })
);

// ------------------------------------------------------------ lost register --
const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .optional()
  .or(z.literal('').transform(() => undefined));

const lostQuery = z.object({
  reason: z.string().trim().max(60).optional(),
  salesPerson: z.string().trim().max(60).optional(),
  search: z.string().trim().max(100).optional(),
  from: isoDate, // enquiry date range, Indian dates (inclusive)
  to: isoDate,
});

router.get(
  '/lost',
  validate(lostQuery, 'query'),
  asyncHandler(async (req, res) => {
    const q = req.validQuery;
    // Date range filter on the enquiry date, using Indian days (IST = UTC+5:30).
    const createdAt = {};
    if (q.from) createdAt.gte = new Date(`${q.from}T00:00:00+05:30`);
    if (q.to) createdAt.lte = new Date(`${q.to}T23:59:59.999+05:30`);
    const base = {};
    if (q.from || q.to) base.createdAt = createdAt;
    if (q.salesPerson) base.salesPerson = q.salesPerson;

    // "Won" = got past the Follow-up & decision step (in progress or completed).
    const wonWhere = {
      ...base,
      OR: [{ status: 'COMPLETED' }, { status: 'ACTIVE', currentStep: { gt: ORDER_DECISION_STEP } }],
    };
    const lostWhere = { ...base, status: 'LOST' };
    const [lost, wonRows] = await Promise.all([
      prisma.order.findMany({ where: lostWhere, orderBy: { lostAt: 'desc' }, take: 5000 }),
      prisma.order.findMany({ where: wonWhere, select: { salesPerson: true } }),
    ]);

    // The table can be narrowed by reason / search; KPIs and charts use all of them.
    const needle = q.search?.toLowerCase();
    const rows = lost.filter(
      (o) =>
        (!q.reason || o.lostReason === q.reason) &&
        (!needle ||
          [o.code, o.party, o.item, o.lostRemark].some((v) => v?.toLowerCase().includes(needle)))
    );

    // Summaries
    const tally = (arr, key) => {
      const m = new Map();
      for (const x of arr) m.set(key(x) || '—', (m.get(key(x) || '—') ?? 0) + 1);
      return m;
    };
    const reasons = [...tally(lost, (o) => o.lostReason)]
      .map(([reason, count]) => ({ reason, count }))
      .sort((a, b) => b.count - a.count);
    const lostBy = tally(lost, (o) => o.salesPerson);
    const wonBy = tally(wonRows, (o) => o.salesPerson);
    const people = [...new Set([...lostBy.keys(), ...wonBy.keys()])].sort();
    const decided = lost.length + wonRows.length;

    res.json({
      lost: rows.map((o) => serializeOrder(o)),
      summary: {
        lost: lost.length,
        won: wonRows.length,
        winRate: decided ? Math.round((wonRows.length / decided) * 100) : 0,
        topReason: reasons[0]?.reason ?? null,
        topReasonCount: reasons[0]?.count ?? 0,
      },
      byReason: reasons,
      bySalesPerson: people.map((name) => ({
        name,
        lost: lostBy.get(name) ?? 0,
        won: wonBy.get(name) ?? 0,
      })),
    });
  })
);

export default router;
