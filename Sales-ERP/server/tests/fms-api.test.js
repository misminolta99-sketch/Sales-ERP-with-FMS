import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, prisma, resetDb, makeUser, loginAs } from './helpers.js';
import { ORDER_STEPS, ORDER_DECISION_STEP } from '../src/fms/config.js';

const INVOICE_STEP = ORDER_STEPS.findIndex((s) => s.type === 'invoice');
const enquiry = {
  party: 'Deccan Coatings LLP',
  item: 'Mix-Xylene',
  packing: '4 X 180 KGS',
  qty: 720,
  source: 'Phone',
  salesPerson: 'Hemang Sir',
};

let sales, viewer, admin, customer;
beforeEach(async () => {
  await resetDb();
  await makeUser('sales', 'SALES', { name: 'Prem' });
  await makeUser('viewer', 'VIEWER');
  await makeUser('admin', 'ADMIN');
  await makeUser('cust', 'CUSTOMER', { parties: ['Deccan Coatings LLP'] });
  [sales, viewer, admin, customer] = await Promise.all(
    ['sales', 'viewer', 'admin', 'cust'].map((u) => loginAs(u))
  );
});
afterAll(() => prisma.$disconnect());

/** Click through the flow via the API until `stepNo`. */
async function walkTo(agent, order, stepNo) {
  let o = order;
  while (o.status === 'ACTIVE' && o.currentStep < stepNo) {
    const st = ORDER_STEPS[o.currentStep];
    const res =
      st.type === 'decision'
        ? await agent
            .post(`/api/fms/orders/${o.id}/decide`)
            .send({ step: o.currentStep, decision: 'won' })
        : await agent.post(`/api/fms/orders/${o.id}/done`).send({
            step: o.currentStep,
            ...(st.type === 'invoice' ? { invoiceNo: 'mg0950' } : {}),
          });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    o = res.body.order;
  }
  return o;
}

describe('GET /api/fms/config', () => {
  it('returns stages, flat steps and lists to staff', async () => {
    const res = await viewer.get('/api/fms/config');
    expect(res.status).toBe(200);
    expect(res.body.orderStages).toHaveLength(7);
    expect(res.body.orderSteps).toHaveLength(ORDER_STEPS.length);
    expect(res.body.orderSteps[ORDER_DECISION_STEP]).toMatchObject({
      name: 'Follow-up & decision',
      type: 'decision',
    });
    expect(res.body.salesPeople).toContain('Hemang Sir');
    expect(res.body.customerStageLabels).toHaveLength(7);
  });

  it('is blocked for customers (403) and logged-out users (401)', async () => {
    expect((await customer.get('/api/fms/config')).status).toBe(403);
    expect((await request(app).get('/api/fms/config')).status).toBe(401);
  });
});

describe('orders', () => {
  it('Sales creates an enquiry; it shows in the active list with its timeline', async () => {
    const res = await sales.post('/api/fms/orders').send(enquiry);
    expect(res.status).toBe(201);
    expect(res.body.order).toMatchObject({
      code: 'ENQ-1001',
      qty: 720,
      unit: 'kg',
      currentStep: 1,
    });
    expect(res.body.order.log[0]).toMatchObject({
      stepName: 'Log enquiry',
      doneByName: 'Prem',
      result: 'ON_TIME',
    });

    const list = await viewer.get('/api/fms/orders');
    expect(list.status).toBe(200);
    expect(list.body.orders).toHaveLength(1);
    expect(list.body.summary).toMatchObject({
      active: 1,
      lost: 0,
      completed: 0,
      stepsDone: 1,
      onTimePct: 100,
    });
  });

  it('validates the enquiry form (400 with a message)', async () => {
    const res = await sales.post('/api/fms/orders').send({ ...enquiry, party: '  ', qty: 0 });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/party/i);
  });

  it('Viewer cannot create, mark Done or decide (403)', async () => {
    const { body } = await sales.post('/api/fms/orders').send(enquiry);
    const id = body.order.id;
    expect((await viewer.post('/api/fms/orders').send(enquiry)).status).toBe(403);
    expect((await viewer.post(`/api/fms/orders/${id}/done`).send({ step: 1 })).status).toBe(403);
    expect(
      (await viewer.post(`/api/fms/orders/${id}/decide`).send({ step: 1, decision: 'won' })).status
    ).toBe(403);
  });

  it('Customers cannot reach any staff FMS endpoint (403)', async () => {
    const { body } = await sales.post('/api/fms/orders').send(enquiry);
    expect((await customer.get('/api/fms/orders')).status).toBe(403);
    expect((await customer.get(`/api/fms/orders/${body.order.id}`)).status).toBe(403);
    expect((await customer.post('/api/fms/orders').send(enquiry)).status).toBe(403);
  });

  it('Done → Won → invoice → completed, through the API', async () => {
    const { body } = await sales.post('/api/fms/orders').send(enquiry);
    let o = await walkTo(sales, body.order, INVOICE_STEP);

    // invoice step without a number → 400
    const bad = await sales.post(`/api/fms/orders/${o.id}/done`).send({ step: o.currentStep });
    expect(bad.status).toBe(400);
    expect(bad.body.error).toMatch(/invoice/i);

    o = await walkTo(admin, o, ORDER_STEPS.length);
    expect(o.status).toBe('COMPLETED');
    expect(o.invoiceNo).toBe('MG0950');
    expect(o.log.every((l) => l.doneAt)).toBe(true);
    expect(new Set(o.log.map((l) => l.doneByName))).toEqual(new Set(['Prem', 'admin']));

    const done = await viewer.get('/api/fms/orders?status=completed');
    expect(done.body.orders.map((x) => x.code)).toEqual(['ENQ-1001']);
  });

  it('Lost needs a valid reason and is then read-only (409)', async () => {
    const { body } = await sales.post('/api/fms/orders').send(enquiry);
    const o = await walkTo(sales, body.order, ORDER_DECISION_STEP);
    const noReason = await sales
      .post(`/api/fms/orders/${o.id}/decide`)
      .send({ step: o.currentStep, decision: 'lost' });
    expect(noReason.status).toBe(400);
    const badReason = await sales
      .post(`/api/fms/orders/${o.id}/decide`)
      .send({ step: o.currentStep, decision: 'lost', reason: 'Because' });
    expect(badReason.status).toBe(400);

    const lost = await sales.post(`/api/fms/orders/${o.id}/decide`).send({
      step: o.currentStep,
      decision: 'lost',
      reason: 'Price too high',
      remark: 'L1 lower',
    });
    expect(lost.status).toBe(200);
    expect(lost.body.order).toMatchObject({ status: 'LOST', lostReason: 'Price too high' });

    const again = await sales.post(`/api/fms/orders/${o.id}/done`).send({ step: o.currentStep });
    expect(again.status).toBe(409);
  });

  it('a double click with the same step number → second one 409', async () => {
    const { body } = await sales.post('/api/fms/orders').send(enquiry);
    const first = await sales.post(`/api/fms/orders/${body.order.id}/done`).send({ step: 1 });
    const second = await sales.post(`/api/fms/orders/${body.order.id}/done`).send({ step: 1 });
    expect(first.status).toBe(200);
    expect(second.status).toBe(409);
  });

  it('filters by stage, owner, search and live status', async () => {
    const a = (await sales.post('/api/fms/orders').send(enquiry)).body.order;
    await sales
      .post('/api/fms/orders')
      .send({ ...enquiry, party: 'Prism Ink Works', item: 'Toluene' });
    await walkTo(
      sales,
      a,
      ORDER_STEPS.findIndex((s) => s.name === 'Stock check')
    ); // Stores, stage 4

    const byStage = await viewer.get('/api/fms/orders?stage=3');
    expect(byStage.body.orders.map((o) => o.code)).toEqual(['ENQ-1001']);
    const byOwner = await viewer.get('/api/fms/orders?owner=Stores');
    expect(byOwner.body.orders).toHaveLength(1);
    const bySearch = await viewer.get('/api/fms/orders?search=prism');
    expect(bySearch.body.orders.map((o) => o.party)).toEqual(['Prism Ink Works']);
    const late = await viewer.get('/api/fms/orders?status=late');
    expect(late.body.orders).toHaveLength(0);
  });

  it('unknown order → 404, bad id → 400', async () => {
    expect((await viewer.get('/api/fms/orders/99999')).status).toBe(404);
    expect((await viewer.get('/api/fms/orders/abc')).status).toBe(400);
  });
});
