// Customer portal: each customer sees ONLY their own parties' orders & complaints,
// and never any internal data (prices, owners, who clicked Done, late flags, lost).
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, prisma, resetDb, makeUser, loginAs } from './helpers.js';
import { createEnquiry, markOrderDone, decideOrder, createComplaint } from '../src/fms/engine.js';
import { ORDER_STEPS, ORDER_DECISION_STEP } from '../src/fms/config.js';

let staff;
beforeEach(async () => {
  await resetDb();
  staff = await makeUser('sales', 'SALES', { name: 'Prem' });
  // Customer A has two parties; note the different spacing / case from the orders.
  await makeUser('custa', 'CUSTOMER', {
    parties: ['sunrise paints pvt ltd', 'Kalyan  Printing Inks'],
  });
  await makeUser('custb', 'CUSTOMER', { parties: ['Deccan Coatings LLP'] });
  await makeUser('custnone', 'CUSTOMER', { parties: [] });
});
afterAll(() => prisma.$disconnect());

async function orderFor(party, upTo = 1) {
  let o = await createEnquiry(
    prisma,
    { party, item: 'Toluene', qty: 720, salesPerson: 'Hemang Sir' },
    staff
  );
  while (o.status === 'ACTIVE' && o.currentStep < upTo) {
    const st = ORDER_STEPS[o.currentStep];
    if (st.type === 'decision') o = await decideOrder(prisma, o.id, staff, { decision: 'won' });
    else
      o = await markOrderDone(prisma, o.id, staff, {
        invoiceNo: st.type === 'invoice' ? 'MG0950' : undefined,
      });
  }
  return o;
}

/** Every key anywhere inside a JSON value. */
function allKeys(v, out = new Set()) {
  if (Array.isArray(v)) v.forEach((x) => allKeys(x, out));
  else if (v && typeof v === 'object')
    for (const [k, x] of Object.entries(v)) (out.add(k), allKeys(x, out));
  return out;
}

describe('GET /api/portal', () => {
  it('two customers each see only their own orders and complaints', async () => {
    const a1 = await orderFor('Sunrise Paints Pvt Ltd', 3);
    const a2 = await orderFor('  KALYAN printing   inks ', ORDER_STEPS.length); // delivered
    const b1 = await orderFor('Deccan Coatings LLP', 6);
    await createComplaint(prisma, {
      invoiceNo: 'MG0950',
      party: 'Sunrise Paints Pvt Ltd',
      contact: '98200 00000',
      issue: 'Quantity short',
    });
    await createComplaint(prisma, {
      invoiceNo: 'MG0951',
      party: 'Deccan Coatings LLP',
      contact: '98200 00001',
      issue: 'Late delivery',
    });

    const A = await (await loginAs('custa')).get('/api/portal');
    expect(A.status).toBe(200);
    expect(A.body.orders.map((o) => o.code).sort()).toEqual([a1.code, a2.code].sort());
    expect(A.body.complaints.map((c) => c.invoiceNo)).toEqual(['MG0950']);

    const B = await (await loginAs('custb')).get('/api/portal');
    expect(B.body.orders.map((o) => o.code)).toEqual([b1.code]);
    expect(B.body.complaints.map((c) => c.invoiceNo)).toEqual(['MG0951']);

    const none = await (await loginAs('custnone')).get('/api/portal');
    expect(none.body.orders).toEqual([]);
    expect(none.body.complaints).toEqual([]);
  });

  it('never shows lost enquiries', async () => {
    const lost = await orderFor('Sunrise Paints Pvt Ltd', ORDER_DECISION_STEP);
    await decideOrder(prisma, lost.id, staff, {
      decision: 'lost',
      reason: 'Price too high',
      remark: 'internal note',
    });
    const kept = await orderFor('Sunrise Paints Pvt Ltd', 2);
    const res = await (await loginAs('custa')).get('/api/portal');
    expect(res.body.orders.map((o) => o.code)).toEqual([kept.code]);
    expect(JSON.stringify(res.body)).not.toContain('internal note');
  });

  it('never returns internal fields (prices, owners, who clicked Done, late flags…)', async () => {
    await orderFor('Sunrise Paints Pvt Ltd', ORDER_STEPS.length);
    await orderFor('Sunrise Paints Pvt Ltd', 9);
    const c = await createComplaint(prisma, {
      invoiceNo: 'MG0950',
      party: 'Sunrise Paints Pvt Ltd',
      contact: '1234567',
      issue: 'Other',
    });
    await prisma.complaint.update({ where: { id: c.id }, data: { priority: 'CRITICAL' } });

    const res = await (await loginAs('custa')).get('/api/portal');
    const keys = allKeys(res.body);
    for (const bad of [
      'purchasePrice',
      'sellingPrice',
      'price',
      'owner',
      'doneByName',
      'doneById',
      'doneBy',
      'result',
      'plannedHours',
      'lostReason',
      'lostRemark',
      'salesPerson',
      'priority',
      'id',
      'partyKey',
      'log',
      'contact',
    ]) {
      expect(keys.has(bad), `portal must not expose "${bad}"`).toBe(false);
    }
    const text = JSON.stringify(res.body);
    for (const bad of ['Prem', 'ON_TIME', 'LATE', 'CRITICAL', 'Accounts', 'Stores'])
      expect(text).not.toContain(bad);
  });

  it('gives 7 customer stages with dates for finished stages', async () => {
    await orderFor(
      'Sunrise Paints Pvt Ltd',
      ORDER_STEPS.findIndex((s) => s.name === 'Stock check')
    );
    const res = await (await loginAs('custa')).get('/api/portal');
    const o = res.body.orders[0];
    expect(o.stages.map((s) => s.label)).toEqual([
      'Enquiry received',
      'Quotation',
      'Order confirmed',
      'Material arranged',
      'Packing & quality check',
      'Dispatched',
      'Delivered',
    ]);
    expect(o.stages.map((s) => s.state)).toEqual([
      'done',
      'done',
      'done',
      'current',
      'upcoming',
      'upcoming',
      'upcoming',
    ]);
    expect(o.stages[0].date).toBeTruthy();
    expect(o.stages[3].date).toBeTruthy(); // date the current stage started
    expect(o.stages[4].date).toBeNull();
    expect(o).toMatchObject({ status: 'IN_PROGRESS', currentStage: 3 });
  });

  it('a delivered order shows every stage done', async () => {
    await orderFor('Sunrise Paints Pvt Ltd', ORDER_STEPS.length);
    const o = (await (await loginAs('custa')).get('/api/portal')).body.orders[0];
    expect(o.status).toBe('DELIVERED');
    expect(o.invoiceNo).toBe('MG0950');
    expect(o.stages.every((s) => s.state === 'done' && s.date)).toBe(true);
  });

  it('staff get 403, logged-out visitors 401', async () => {
    expect((await (await loginAs('sales')).get('/api/portal')).status).toBe(403);
    expect((await request(app).get('/api/portal')).status).toBe(401);
  });
});
