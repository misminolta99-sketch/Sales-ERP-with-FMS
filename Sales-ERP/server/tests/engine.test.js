// FMS engine rules. Runs against the TEST database.
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma, resetDb, makeUser } from './helpers.js';
import {
  createEnquiry,
  markOrderDone,
  decideOrder,
  createComplaint,
  markComplaintDone,
  decideComplaint,
} from '../src/fms/engine.js';
import { ORDER_STEPS, ORDER_DECISION_STEP } from '../src/fms/config.js';
import { stepStatus, duration } from '../src/fms/status.js';

const H = 3600 * 1000;
const T0 = new Date('2026-11-02T04:30:00Z'); // 10:00 IST
const at = (hours) => new Date(T0.getTime() + hours * H);
const logsOf = (kind, recordId) =>
  prisma.stepLog.findMany({ where: { kind, recordId }, orderBy: { stepNo: 'asc' } });
const INVOICE_STEP = ORDER_STEPS.findIndex((s) => s.type === 'invoice');

let user;
beforeEach(async () => {
  await resetDb();
  user = await makeUser('prem', 'SALES', { name: 'Prem' });
});
afterAll(() => prisma.$disconnect());

const newOrder = (now = T0) =>
  createEnquiry(
    prisma,
    { party: '  Sunrise   Paints ', item: 'Toluene', qty: 720, salesPerson: 'Hemang Sir' },
    user,
    now
  );

/** Click Done/Won until the order reaches `stepNo` (1 hour per step). */
async function advanceTo(order, stepNo) {
  let o = order;
  let h = 1;
  while (o.status === 'ACTIVE' && o.currentStep < stepNo) {
    const st = ORDER_STEPS[o.currentStep];
    if (st.type === 'decision')
      o = await decideOrder(prisma, o.id, user, { decision: 'won' }, at(h));
    else if (st.type === 'invoice')
      o = await markOrderDone(prisma, o.id, user, { invoiceNo: 'mg0950' }, at(h));
    else o = await markOrderDone(prisma, o.id, user, {}, at(h));
    h += 1;
  }
  return o;
}

describe('new enquiry', () => {
  it('gets an ENQ code, logs step 0 as Done and opens step 1', async () => {
    const o = await newOrder();
    expect(o.code).toBe('ENQ-1001');
    expect(o.party).toBe('Sunrise Paints');
    expect(o.partyKey).toBe('sunrise paints');
    expect(o.currentStep).toBe(1);
    expect(o.status).toBe('ACTIVE');

    const logs = await logsOf('ORDER', o.id);
    expect(logs).toHaveLength(2);
    expect(logs[0]).toMatchObject({
      stepNo: 0,
      stepName: 'Log enquiry',
      doneByName: 'Prem',
      result: 'ON_TIME',
    });
    expect(logs[0].doneById).toBe(user.id);
    expect(logs[1]).toMatchObject({
      stepNo: 1,
      stepName: 'Requirement & feasibility',
      doneAt: null,
    });

    const o2 = await newOrder();
    expect(o2.code).toBe('ENQ-1002');
  });
});

describe('Done', () => {
  it('closes the step ON_TIME when within planned hours and opens the next', async () => {
    const o = await newOrder();
    const o2 = await markOrderDone(prisma, o.id, user, {}, at(20)); // planned 24h
    expect(o2.currentStep).toBe(2);
    expect(o2.stepStartedAt.toISOString()).toBe(at(20).toISOString());
    const logs = await logsOf('ORDER', o.id);
    expect(logs[1]).toMatchObject({ result: 'ON_TIME', doneByName: 'Prem' });
    expect(logs[1].doneAt.toISOString()).toBe(at(20).toISOString());
    expect(logs[2]).toMatchObject({
      stepNo: 2,
      stepName: 'Prepare quotation',
      plannedHours: 24,
      doneAt: null,
    });
  });

  it('marks LATE when finished after planned hours', async () => {
    const o = await newOrder();
    await markOrderDone(prisma, o.id, user, {}, at(30)); // planned 24h
    const logs = await logsOf('ORDER', o.id);
    expect(logs[1].result).toBe('LATE');
  });

  it('refuses Done on the decision step', async () => {
    const o = await advanceTo(await newOrder(), ORDER_DECISION_STEP);
    await expect(markOrderDone(prisma, o.id, user, {}, at(50))).rejects.toMatchObject({
      status: 400,
    });
  });

  it('the last step completes the order', async () => {
    const o = await advanceTo(await newOrder(), ORDER_STEPS.length);
    expect(o.status).toBe('COMPLETED');
    const logs = await logsOf('ORDER', o.id);
    expect(logs).toHaveLength(ORDER_STEPS.length);
    expect(logs.every((l) => l.doneAt && l.result)).toBe(true);
  });
});

describe('Won / Lost', () => {
  it('Won moves on to "Receive PO"', async () => {
    const o = await advanceTo(await newOrder(), ORDER_DECISION_STEP);
    const won = await decideOrder(prisma, o.id, user, { decision: 'won' }, at(60));
    expect(ORDER_STEPS[won.currentStep].name).toBe('Receive PO');
  });

  it('Lost closes the step, saves reason & remark and opens nothing new', async () => {
    const o = await advanceTo(await newOrder(), ORDER_DECISION_STEP);
    const lost = await decideOrder(
      prisma,
      o.id,
      user,
      { decision: 'lost', reason: 'Price too high', remark: 'Competitor ₹3/kg less' },
      at(60)
    );
    expect(lost).toMatchObject({
      status: 'LOST',
      lostReason: 'Price too high',
      lostRemark: 'Competitor ₹3/kg less',
    });
    expect(lost.lostAt.toISOString()).toBe(at(60).toISOString());
    const logs = await logsOf('ORDER', o.id);
    expect(logs.filter((l) => !l.doneAt)).toHaveLength(0);
    expect(logs.at(-1)).toMatchObject({ stepNo: ORDER_DECISION_STEP, doneByName: 'Prem' });
  });

  it('only accepts won / lost, and only on the decision step', async () => {
    const o = await newOrder();
    await expect(decideOrder(prisma, o.id, user, { decision: 'won' })).rejects.toMatchObject({
      status: 400,
    });
    const d = await advanceTo(o, ORDER_DECISION_STEP);
    await expect(decideOrder(prisma, d.id, user, { decision: 'maybe' })).rejects.toMatchObject({
      status: 400,
    });
    await expect(decideOrder(prisma, d.id, user, { decision: 'lost' })).rejects.toMatchObject({
      status: 400,
    }); // no reason
  });

  it('rejects any action on a LOST order', async () => {
    const o = await advanceTo(await newOrder(), ORDER_DECISION_STEP);
    await decideOrder(prisma, o.id, user, { decision: 'lost', reason: 'Other' });
    await expect(markOrderDone(prisma, o.id, user)).rejects.toMatchObject({ status: 409 });
    await expect(decideOrder(prisma, o.id, user, { decision: 'won' })).rejects.toMatchObject({
      status: 409,
    });
  });
});

describe('Invoice step', () => {
  it('requires an invoice number and saves it in UPPERCASE', async () => {
    const o = await advanceTo(await newOrder(), INVOICE_STEP);
    await expect(markOrderDone(prisma, o.id, user, {}, at(90))).rejects.toMatchObject({
      status: 400,
    });
    await expect(
      markOrderDone(prisma, o.id, user, { invoiceNo: '   ' }, at(90))
    ).rejects.toMatchObject({
      status: 400,
    });
    const done = await markOrderDone(prisma, o.id, user, { invoiceNo: ' mg0950 ' }, at(90));
    expect(done.invoiceNo).toBe('MG0950');
    expect(done.currentStep).toBe(INVOICE_STEP + 1);
  });
});

describe('safety', () => {
  it('two simultaneous Done clicks: one succeeds, the other gets 409, no step skipped', async () => {
    const o = await newOrder();
    const results = await Promise.allSettled([
      markOrderDone(prisma, o.id, user, { expectedStep: 1 }, at(5)),
      markOrderDone(prisma, o.id, user, { expectedStep: 1 }, at(5)),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((r) => r.status === 'rejected').reason.status).toBe(409);
    const fresh = await prisma.order.findUnique({ where: { id: o.id } });
    expect(fresh.currentStep).toBe(2);
    const logs = await logsOf('ORDER', o.id);
    expect(logs).toHaveLength(3);
    expect(logs.filter((l) => !l.doneAt)).toHaveLength(1);
  });

  it('a stale click (screen showed an older step) → 409', async () => {
    const o = await newOrder();
    await markOrderDone(prisma, o.id, user, { expectedStep: 1 }, at(5));
    await expect(
      markOrderDone(prisma, o.id, user, { expectedStep: 1 }, at(6))
    ).rejects.toMatchObject({
      status: 409,
    });
  });

  it('unknown order → 404', async () => {
    await expect(markOrderDone(prisma, 999999, user)).rejects.toMatchObject({ status: 404 });
  });
});

describe('Complaints', () => {
  const newComplaint = () =>
    createComplaint(
      prisma,
      {
        invoiceNo: 'mg0950',
        party: 'Sunrise Paints',
        issue: 'Quantity short',
        contact: '98200 00000',
      },
      T0
    );

  it('logged by System, starts at "Acknowledge customer", awaiting MD', async () => {
    const c = await newComplaint();
    expect(c).toMatchObject({
      code: 'CMP-301',
      invoiceNo: 'MG0950',
      currentStep: 1,
      priority: 'AWAITING_MD',
    });
    const logs = await logsOf('COMPLAINT', c.id);
    expect(logs[0]).toMatchObject({ stepName: 'Complaint logged', doneByName: 'System' });
  });

  it('Critical sets priority and uses 24h for the investigation', async () => {
    let c = await newComplaint();
    c = await markComplaintDone(prisma, c.id, user, {}, at(1));
    await expect(markComplaintDone(prisma, c.id, user, {}, at(2))).rejects.toMatchObject({
      status: 400,
    });
    c = await decideComplaint(prisma, c.id, user, { decision: 'critical' }, at(2));
    expect(c.priority).toBe('CRITICAL');
    const logs = await logsOf('COMPLAINT', c.id);
    expect(logs.at(-1)).toMatchObject({ stepName: 'Investigation & action', plannedHours: 24 });
  });

  it('Normal keeps 48h, and the last step closes the complaint', async () => {
    let c = await newComplaint();
    c = await markComplaintDone(prisma, c.id, user, {}, at(1));
    c = await decideComplaint(prisma, c.id, user, { decision: 'normal' }, at(2));
    const logs = await logsOf('COMPLAINT', c.id);
    expect(logs.at(-1).plannedHours).toBe(48);
    c = await markComplaintDone(prisma, c.id, user, {}, at(3));
    c = await markComplaintDone(prisma, c.id, user, {}, at(4));
    c = await markComplaintDone(prisma, c.id, user, {}, at(5));
    expect(c.status).toBe('CLOSED');
  });

  it('only critical / normal are accepted', async () => {
    let c = await newComplaint();
    c = await markComplaintDone(prisma, c.id, user, {}, at(1));
    await expect(decideComplaint(prisma, c.id, user, { decision: 'won' })).rejects.toMatchObject({
      status: 400,
    });
  });
});

describe('live status', () => {
  const start = T0.getTime();
  it('On time / Due soon / Late', () => {
    expect(stepStatus(start, 24, start + 10 * H).key).toBe('ok');
    expect(stepStatus(start, 24, start + 20 * H)).toMatchObject({
      key: 'soon',
      label: 'Due in 4h',
    });
    expect(stepStatus(start, 24, start + 29 * H)).toMatchObject({
      key: 'late',
      label: 'Late by 5h',
    });
  });
  it('formats durations', () => {
    expect(duration(30 * 60 * 1000)).toBe('30m');
    expect(duration(50 * H)).toBe('2d 2h');
    expect(duration(48 * H)).toBe('2d');
  });
});
