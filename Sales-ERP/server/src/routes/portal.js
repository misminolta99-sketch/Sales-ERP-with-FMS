// =============================================================================
// GET /api/portal — the customer portal (Customer users only)
//
// A customer user has a list of party names (User.parties). They see ONLY
// orders and complaints whose party matches one of those names — matched
// case-insensitively and ignoring extra spaces (via the partyKey column).
//
// 🔒 What customers must NEVER receive: prices, internal step owners, who
//    clicked Done, Late / On-time flags, planned hours, sales notes, lost
//    enquiries, MD priority, or anything about other parties. That is why every
//    field below is copied out by hand instead of sending database rows.
// =============================================================================
import { Router } from 'express';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/errors.js';
import { normalizeParty } from '../lib/party.js';
import { customerOnly, requireAuth } from '../middleware/auth.js';
import {
  CUSTOMER_STAGE_LABELS,
  ORDER_STAGES,
  ORDER_STEPS,
  COMPLAINT_STEP_LIST,
} from '../fms/config.js';
import { logsByRecord } from '../fms/serialize.js';

const router = Router();
router.use(requireAuth, customerOnly);

// Index of the last step of each order stage (when it is done, the stage is done).
const LAST_STEP_OF_STAGE = ORDER_STAGES.map((_, i) =>
  ORDER_STEPS.findLastIndex((s) => s.stageIndex === i)
);
const FIRST_STEP_OF_STAGE = ORDER_STAGES.map((_, i) =>
  ORDER_STEPS.findIndex((s) => s.stageIndex === i)
);

/** Customer-friendly name for each complaint step. */
const COMPLAINT_STATUS = [
  'Received',
  'Received',
  'Being reviewed',
  'Under investigation',
  'Resolution shared',
  'Awaiting your confirmation',
];

function portalOrder(o, logs) {
  const doneAt = new Map(logs.filter((l) => l.doneAt).map((l) => [l.stepNo, l.doneAt]));
  const startedAt = new Map(logs.map((l) => [l.stepNo, l.startedAt]));
  const delivered = o.status === 'COMPLETED';
  const currentStage = delivered ? ORDER_STAGES.length - 1 : ORDER_STEPS[o.currentStep].stageIndex;

  const stages = CUSTOMER_STAGE_LABELS.map((label, i) => {
    const finished = doneAt.get(LAST_STEP_OF_STAGE[i]);
    if (finished) return { label, state: 'done', date: finished };
    if (i === currentStage && !delivered) {
      return { label, state: 'current', date: startedAt.get(FIRST_STEP_OF_STAGE[i]) ?? null };
    }
    return { label, state: 'upcoming', date: null };
  });

  return {
    code: o.code,
    enquiryDate: o.createdAt,
    item: o.item,
    packing: o.packing,
    qty: o.qty == null ? null : Number(o.qty),
    unit: o.unit,
    invoiceNo: o.invoiceNo,
    status: delivered ? 'DELIVERED' : 'IN_PROGRESS',
    party: o.party,
    currentStage,
    stages,
  };
}

function portalComplaint(c) {
  const closed = c.status === 'CLOSED';
  return {
    code: c.code,
    date: c.createdAt,
    invoiceNo: c.invoiceNo,
    item: c.item,
    issue: c.issue,
    status: closed ? 'CLOSED' : 'OPEN',
    statusLabel: closed ? 'Closed' : (COMPLAINT_STATUS[c.currentStep] ?? 'In progress'),
    step: closed ? COMPLAINT_STEP_LIST.length : c.currentStep, // for a simple progress bar
    totalSteps: COMPLAINT_STEP_LIST.length,
    updatedAt: c.updatedAt,
  };
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const keys = [...new Set((req.user.parties ?? []).map(normalizeParty).filter(Boolean))];
    if (!keys.length) {
      return res.json({
        customer: { name: req.user.name, parties: [] },
        orders: [],
        complaints: [],
        stageLabels: CUSTOMER_STAGE_LABELS,
      });
    }

    const [orders, complaints] = await Promise.all([
      prisma.order.findMany({
        // Lost enquiries are internal — never shown to customers.
        where: { partyKey: { in: keys }, status: { in: ['ACTIVE', 'COMPLETED'] } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      prisma.complaint.findMany({
        where: { partyKey: { in: keys } },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    ]);
    const logs = await logsByRecord(
      prisma,
      'ORDER',
      orders.map((o) => o.id)
    );

    res.json({
      customer: { name: req.user.name, parties: req.user.parties },
      orders: orders.map((o) => portalOrder(o, logs.get(o.id) ?? [])),
      complaints: complaints.map(portalComplaint),
      stageLabels: CUSTOMER_STAGE_LABELS,
    });
  })
);

export default router;
