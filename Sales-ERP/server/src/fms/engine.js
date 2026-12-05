// =============================================================================
// FMS engine — the business rules for moving orders & complaints through steps.
//
// Every change happens inside ONE database transaction: either everything is
// saved (order row + step logs) or nothing is. If two people click "Done" on
// the same order at the same moment, only the first succeeds; the second gets
// a 409 "already updated" error instead of skipping a step.
//
// Each function takes `db` (the Prisma client) and an optional `now` (used by
// tests and the seed script to simulate time; normally it is "right now").
// =============================================================================
import { HttpError } from '../lib/errors.js';
import { normalizeParty } from '../lib/party.js';
import { COMPLAINT_STEP_LIST, ORDER_STEPS } from './config.js';
import { resultFor } from './status.js';

// Per-kind settings so orders and complaints share the same code.
const KINDS = {
  ORDER: {
    steps: ORDER_STEPS,
    model: (tx) => tx.order,
    openStatus: 'ACTIVE',
    finishedStatus: 'COMPLETED',
    label: 'Order',
  },
  COMPLAINT: {
    steps: COMPLAINT_STEP_LIST,
    model: (tx) => tx.complaint,
    openStatus: 'OPEN',
    finishedStatus: 'CLOSED',
    label: 'Complaint',
  },
};

/** Planned hours for a step (complaint investigation is shorter when Critical). */
export function plannedHours(kind, stepNo, rec) {
  const st = KINDS[kind].steps[stepNo];
  if (!st) return 0;
  if (kind === 'COMPLAINT' && rec?.priority === 'CRITICAL' && st.critHours) return st.critHours;
  return st.hours;
}

/** Next running number for ENQ-xxxx / CMP-xxx codes (safe inside a transaction). */
async function nextCode(tx, name, prefix, start) {
  const c = await tx.counter.upsert({
    where: { name },
    update: { value: { increment: 1 } },
    create: { name, value: start },
  });
  return `${prefix}${c.value}`;
}

/** Starts a step: writes an open StepLog row. */
async function openStep(tx, kind, rec, stepNo, now) {
  const st = KINDS[kind].steps[stepNo];
  await tx.stepLog.create({
    data: {
      kind,
      recordId: rec.id,
      stepNo,
      stage: st.stage,
      stepName: st.name,
      owner: st.owner,
      plannedHours: plannedHours(kind, stepNo, rec),
      startedAt: now,
    },
  });
}

/** Finishes the current step: stamps time, who did it, and On time / Late. */
async function closeStep(tx, kind, rec, user, now) {
  const log = await tx.stepLog.findFirst({
    where: { kind, recordId: rec.id, stepNo: rec.currentStep, doneAt: null },
    orderBy: { id: 'desc' },
  });
  if (!log) throw new HttpError(409, `No open step found for ${rec.code}`);
  await tx.stepLog.update({
    where: { id: log.id },
    data: {
      doneAt: now,
      doneById: user?.id ?? null,
      doneByName: user?.name ?? 'System',
      result: resultFor(log.startedAt, log.plannedHours, now),
    },
  });
}

/**
 * Loads a record that must still be in progress, and "claims" it so a second
 * simultaneous click fails. `changes` are the new values for the record.
 */
async function claim(tx, kind, rec, changes) {
  const k = KINDS[kind];
  const res = await k.model(tx).updateMany({
    where: { id: rec.id, status: k.openStatus, currentStep: rec.currentStep },
    data: changes,
  });
  if (res.count !== 1) {
    throw new HttpError(409, `${rec.code} was just updated by someone else. Please refresh.`);
  }
}

/**
 * Loads a record that must still be in progress.
 * `expectedStep` = the step number the user was looking at when they clicked.
 * If the record has moved on since (double-click, or a colleague clicked first)
 * we refuse with 409 instead of skipping a step.
 */
async function loadOpen(tx, kind, id, expectedStep) {
  const k = KINDS[kind];
  const rec = await k.model(tx).findUnique({ where: { id: Number(id) } });
  if (!rec) throw new HttpError(404, `${k.label} not found`);
  if (rec.status !== k.openStatus) {
    throw new HttpError(409, `${rec.code} is already ${rec.status.toLowerCase()}`);
  }
  if (
    expectedStep !== undefined &&
    expectedStep !== null &&
    Number(expectedStep) !== rec.currentStep
  ) {
    throw new HttpError(409, `${rec.code} was already moved to the next step. Please refresh.`);
  }
  return rec;
}

/**
 * Close the current step and open the next one (or finish the record).
 * `extra` = additional fields to save on the record (e.g. invoiceNo, priority).
 */
async function advance(tx, kind, rec, user, now, extra = {}) {
  const k = KINDS[kind];
  const next = rec.currentStep + 1;
  const finished = next >= k.steps.length;
  const changes = finished
    ? { ...extra, status: k.finishedStatus }
    : { ...extra, currentStep: next, stepStartedAt: now };

  await claim(tx, kind, rec, changes);
  await closeStep(tx, kind, rec, user, now);
  if (!finished) await openStep(tx, kind, { ...rec, ...extra }, next, now);
  return k.model(tx).findUnique({ where: { id: rec.id } });
}

function currentStepOf(kind, rec) {
  return KINDS[kind].steps[rec.currentStep];
}

// ============================================================== ORDERS ======

/**
 * New enquiry. Step 0 "Log enquiry" is created and immediately marked Done by
 * the person logging it; step 1 starts at the same moment.
 */
export async function createEnquiry(db, input, user, now = new Date()) {
  return db.$transaction(async (tx) => {
    const code = await nextCode(tx, 'order', 'ENQ-', 1001);
    const rec = await tx.order.create({
      data: {
        code,
        createdAt: now,
        party: input.party.trim().replace(/\s+/g, ' '),
        partyKey: normalizeParty(input.party),
        item: input.item.trim(),
        packing: input.packing?.trim() || null,
        qty: input.qty ?? null,
        unit: input.unit || 'kg',
        source: input.source || null,
        salesPerson: input.salesPerson || null,
        status: 'ACTIVE',
        currentStep: 0,
        stepStartedAt: now,
      },
    });
    await openStep(tx, 'ORDER', rec, 0, now);
    return advance(tx, 'ORDER', rec, user, now);
  });
}

/** "Done" on the current order step. The invoice step needs `invoiceNo`. */
export async function markOrderDone(
  db,
  id,
  user,
  { invoiceNo, expectedStep } = {},
  now = new Date()
) {
  return db.$transaction(async (tx) => {
    const rec = await loadOpen(tx, 'ORDER', id, expectedStep);
    const st = currentStepOf('ORDER', rec);
    if (st.type === 'decision')
      throw new HttpError(400, 'This step needs a Won / Lost decision, not Done');

    const extra = {};
    if (st.type === 'invoice') {
      const inv = String(invoiceNo ?? '')
        .trim()
        .toUpperCase();
      if (!inv) throw new HttpError(400, 'Invoice number is required for this step');
      extra.invoiceNo = inv;
    }
    return advance(tx, 'ORDER', rec, user, now, extra);
  });
}

/** Won → continue to PO Received. Lost → close the step and record the reason. */
export async function decideOrder(
  db,
  id,
  user,
  { decision, reason, remark, expectedStep } = {},
  now = new Date()
) {
  return db.$transaction(async (tx) => {
    const rec = await loadOpen(tx, 'ORDER', id, expectedStep);
    if (currentStepOf('ORDER', rec).type !== 'decision') {
      throw new HttpError(400, 'This step is not a Won / Lost decision step');
    }
    if (decision === 'won') return advance(tx, 'ORDER', rec, user, now);
    if (decision === 'lost') {
      if (!reason) throw new HttpError(400, 'Please choose a reason');
      await claim(tx, 'ORDER', rec, {
        status: 'LOST',
        lostReason: reason,
        lostRemark: remark?.trim() || null,
        lostAt: now,
      });
      await closeStep(tx, 'ORDER', rec, user, now);
      return tx.order.findUnique({ where: { id: rec.id } });
    }
    throw new HttpError(400, "Decision must be 'won' or 'lost'");
  });
}

// ========================================================== COMPLAINTS ======
// (Pages and endpoints come in Phase 3; the rules live here with the orders.)

/** New complaint: "Complaint logged" is done by the System straight away. */
export async function createComplaint(db, input, now = new Date()) {
  return db.$transaction(async (tx) => {
    const code = await nextCode(tx, 'complaint', 'CMP-', 301);
    const rec = await tx.complaint.create({
      data: {
        code,
        createdAt: now,
        invoiceNo: input.invoiceNo.trim().toUpperCase(),
        party: input.party.trim().replace(/\s+/g, ' '),
        partyKey: normalizeParty(input.party),
        contact: input.contact?.trim() || null,
        item: input.item?.trim() || null,
        issue: input.issue,
        description: input.description?.trim() || null,
        priority: 'AWAITING_MD',
        status: 'OPEN',
        currentStep: 0,
        stepStartedAt: now,
      },
    });
    await openStep(tx, 'COMPLAINT', rec, 0, now);
    return advance(tx, 'COMPLAINT', rec, null, now);
  });
}

export async function markComplaintDone(db, id, user, { expectedStep } = {}, now = new Date()) {
  return db.$transaction(async (tx) => {
    const rec = await loadOpen(tx, 'COMPLAINT', id, expectedStep);
    if (currentStepOf('COMPLAINT', rec).type === 'decision') {
      throw new HttpError(400, 'This step needs the MD decision (Critical / Normal)');
    }
    return advance(tx, 'COMPLAINT', rec, user, now);
  });
}

/** MD decision. Critical → shorter planned time for the investigation step. */
export async function decideComplaint(
  db,
  id,
  user,
  { decision, expectedStep } = {},
  now = new Date()
) {
  return db.$transaction(async (tx) => {
    const rec = await loadOpen(tx, 'COMPLAINT', id, expectedStep);
    if (currentStepOf('COMPLAINT', rec).type !== 'decision') {
      throw new HttpError(400, 'This step is not the MD decision step');
    }
    if (decision !== 'critical' && decision !== 'normal') {
      throw new HttpError(400, "Decision must be 'critical' or 'normal'");
    }
    const priority = decision === 'critical' ? 'CRITICAL' : 'NORMAL';
    return advance(tx, 'COMPLAINT', rec, user, now, { priority });
  });
}
