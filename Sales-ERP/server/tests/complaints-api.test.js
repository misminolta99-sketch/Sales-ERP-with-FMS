import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { app, prisma, resetDb, makeUser, loginAs } from './helpers.js';
import { ORDER_DECISION_STEP, ORDER_STEPS } from '../src/fms/config.js';

const form = {
  invoiceNo: 'mg0950',
  party: 'Deccan Coatings LLP',
  contact: '98200 12345',
  item: 'Toluene',
  issue: 'Quantity short',
  description: 'Two drums short',
};

let sales, viewer, admin, customer;
beforeEach(async () => {
  await resetDb();
  await makeUser('sales', 'SALES', { name: 'Prem' });
  await makeUser('viewer', 'VIEWER');
  await makeUser('admin', 'ADMIN', { name: 'MD' });
  await makeUser('cust', 'CUSTOMER', { parties: ['Deccan Coatings LLP'] });
  [sales, viewer, admin, customer] = await Promise.all(
    ['sales', 'viewer', 'admin', 'cust'].map((u) => loginAs(u))
  );
});
afterAll(() => prisma.$disconnect());

describe('public complaint form', () => {
  it('works without logging in and returns ONLY the complaint number', async () => {
    const res = await request(app).post('/api/public/complaints').send(form);
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ code: 'CMP-301' });

    const saved = await prisma.complaint.findFirst();
    expect(saved).toMatchObject({
      invoiceNo: 'MG0950',
      party: 'Deccan Coatings LLP',
      partyKey: 'deccan coatings llp',
    });
  });

  it('lists the issue types publicly', async () => {
    const res = await request(app).get('/api/public/complaint-options');
    expect(res.status).toBe(200);
    expect(res.body.issues).toContain('Quantity short');
  });

  it('validates the form (400 with a helpful message)', async () => {
    const noInvoice = await request(app)
      .post('/api/public/complaints')
      .send({ ...form, invoiceNo: '' });
    expect(noInvoice.status).toBe(400);
    expect(noInvoice.body.error).toMatch(/invoice/i);
    const badIssue = await request(app)
      .post('/api/public/complaints')
      .send({ ...form, issue: 'Hacked' });
    expect(badIssue.status).toBe(400);
    expect(badIssue.body.error).toMatch(/type of issue/);
    const noContact = await request(app)
      .post('/api/public/complaints')
      .send({ ...form, contact: '' });
    expect(noContact.status).toBe(400);
    expect(await prisma.complaint.count()).toBe(0);
  });

  it('silently ignores spam bots (honeypot filled)', async () => {
    const res = await request(app)
      .post('/api/public/complaints')
      .send({ ...form, website: 'http://spam' });
    expect(res.status).toBe(201);
    expect(await prisma.complaint.count()).toBe(0);
  });

  it('is rate-limited: 11th complaint in an hour from one network → 429', async () => {
    // 4 requests were already made from this IP by the tests above.
    let last;
    for (let i = 0; i < 8; i++) last = await request(app).post('/api/public/complaints').send(form);
    expect(last.status).toBe(429);
    expect(last.body.error).toMatch(/Too many complaints/);
  });
});

describe('staff complaints', () => {
  async function newComplaint() {
    await prisma.counter.deleteMany();
    const { createComplaint } = await import('../src/fms/engine.js');
    return createComplaint(prisma, { ...form, invoiceNo: 'MG0950' });
  }

  it('lists open complaints with KPIs; customers are blocked', async () => {
    await newComplaint();
    const res = await viewer.get('/api/fms/complaints');
    expect(res.status).toBe(200);
    expect(res.body.complaints).toHaveLength(1);
    expect(res.body.summary).toMatchObject({ open: 1, awaitingMd: 1, critical: 0, closed: 0 });
    expect((await customer.get('/api/fms/complaints')).status).toBe(403);
  });

  it('Sales can mark Done, but only Admin can make the MD decision', async () => {
    const c = await newComplaint();
    const ack = await sales.post(`/api/fms/complaints/${c.id}/done`).send({ step: 1 });
    expect(ack.status).toBe(200);
    expect(ack.body.complaint.currentStep).toBe(2);

    expect(
      (
        await sales
          .post(`/api/fms/complaints/${c.id}/decide`)
          .send({ step: 2, decision: 'critical' })
      ).status
    ).toBe(403);
    expect(
      (
        await viewer
          .post(`/api/fms/complaints/${c.id}/decide`)
          .send({ step: 2, decision: 'critical' })
      ).status
    ).toBe(403);
    expect((await viewer.post(`/api/fms/complaints/${c.id}/done`).send({ step: 2 })).status).toBe(
      403
    );

    const md = await admin
      .post(`/api/fms/complaints/${c.id}/decide`)
      .send({ step: 2, decision: 'critical' });
    expect(md.status).toBe(200);
    expect(md.body.complaint.priority).toBe('CRITICAL');
    expect(md.body.complaint.log.at(-1)).toMatchObject({
      stepName: 'Investigation & action',
      plannedHours: 24,
    });
    expect(md.body.complaint.log.find((l) => l.stepNo === 2).doneByName).toBe('MD');
  });

  it('runs to CLOSED and shows the linked order', async () => {
    const order = await prisma.order.create({
      data: {
        code: 'ENQ-2000',
        party: 'Deccan Coatings LLP',
        partyKey: 'deccan coatings llp',
        item: 'Toluene',
        invoiceNo: 'MG0950',
        status: 'COMPLETED',
        currentStep: 18,
      },
    });
    const c = await newComplaint();
    await sales.post(`/api/fms/complaints/${c.id}/done`).send({ step: 1 });
    await admin.post(`/api/fms/complaints/${c.id}/decide`).send({ step: 2, decision: 'normal' });
    for (const step of [3, 4, 5]) {
      const r = await sales.post(`/api/fms/complaints/${c.id}/done`).send({ step });
      expect(r.status).toBe(200);
    }
    const res = await viewer.get(`/api/fms/complaints/${c.id}`);
    expect(res.body.complaint).toMatchObject({ status: 'CLOSED', priority: 'NORMAL' });
    expect(res.body.complaint.relatedOrder).toEqual({ id: order.id, code: 'ENQ-2000' });
    expect((await sales.post(`/api/fms/complaints/${c.id}/done`).send({ step: 5 })).status).toBe(
      409
    );
  });
});

describe('GET /api/fms/lost', () => {
  it('returns the register, win rate and breakdowns', async () => {
    const enq = { party: 'Prism Ink Works', item: 'MEK', qty: 330, salesPerson: 'Hemang Sir' };
    const make = async () => (await sales.post('/api/fms/orders').send(enq)).body.order;
    const walk = async (o) => {
      while (o.currentStep < ORDER_DECISION_STEP) {
        o = (await sales.post(`/api/fms/orders/${o.id}/done`).send({ step: o.currentStep })).body
          .order;
      }
      return o;
    };
    const a = await walk(await make());
    const b = await walk(await make());
    const c = await walk(await make());
    await sales
      .post(`/api/fms/orders/${a.id}/decide`)
      .send({ step: a.currentStep, decision: 'lost', reason: 'Price too high' });
    await sales
      .post(`/api/fms/orders/${b.id}/decide`)
      .send({ step: b.currentStep, decision: 'lost', reason: 'Other', remark: 'budget' });
    await sales
      .post(`/api/fms/orders/${c.id}/decide`)
      .send({ step: c.currentStep, decision: 'won' });

    const res = await viewer.get('/api/fms/lost');
    expect(res.status).toBe(200);
    expect(res.body.lost).toHaveLength(2);
    expect(res.body.summary).toMatchObject({ lost: 2, won: 1, winRate: 33 });
    expect(res.body.bySalesPerson).toEqual([{ name: 'Hemang Sir', lost: 2, won: 1 }]);

    const filtered = await viewer.get('/api/fms/lost?reason=Other');
    expect(filtered.body.lost.map((o) => o.lostRemark)).toEqual(['budget']);
    expect(filtered.body.summary.lost).toBe(2); // KPIs not affected by table filters

    expect((await customer.get('/api/fms/lost')).status).toBe(403);
    expect(ORDER_STEPS[ORDER_DECISION_STEP].type).toBe('decision');
  });
});
