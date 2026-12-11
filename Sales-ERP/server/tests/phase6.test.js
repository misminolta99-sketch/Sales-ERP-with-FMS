import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { app, prisma, resetDb, makeUser, loginAs, PASSWORD } from './helpers.js';
import { createEnquiry, markOrderDone } from '../src/fms/engine.js';
import { importWorkbook } from '../src/lib/importer.js';

const H = 3600 * 1000;
let admin, sales, viewer;
beforeEach(async () => {
  await resetDb();
  await makeUser('admin', 'ADMIN', { name: 'Admin' });
  await makeUser('sales', 'SALES', { name: 'Prem' });
  await makeUser('viewer', 'VIEWER');
  [admin, sales, viewer] = await Promise.all(['admin', 'sales', 'viewer'].map((u) => loginAs(u)));
});
afterAll(() => prisma.$disconnect());

// ============================================================== Scorecard ===
describe('GET /api/fms/stats', () => {
  it('on-time % by owner, step, person and week; open + late-now counts', async () => {
    const prem = await prisma.user.findUnique({ where: { username: 'sales' } });
    const t0 = new Date(Date.now() - 100 * H);
    // Order A: step 1 (24h) done in 10h → on time; step 2 (24h) done in 30h → late
    let a = await createEnquiry(prisma, { party: 'P1', item: 'Toluene', qty: 1 }, prem, t0);
    a = await markOrderDone(prisma, a.id, prem, {}, new Date(t0.getTime() + 10 * H));
    await markOrderDone(prisma, a.id, prem, {}, new Date(t0.getTime() + 40 * H));
    // Order A is now on "Send quotation" (4h) since 60h → late right now.
    // Order B: still on step 1 for 100h → late right now
    await createEnquiry(prisma, { party: 'P2', item: 'MEK', qty: 1 }, prem, t0);

    const res = await viewer.get('/api/fms/stats?kind=order');
    expect(res.status).toBe(200);
    // Done steps (planned > 0): A0, A1, A2, B0 → 4 done, 1 late
    expect(res.body.summary).toMatchObject({
      done: 4,
      onTime: 3,
      late: 1,
      pct: 75,
      openNow: 2,
      lateNow: 2,
    });
    const salesOwner = res.body.byOwner.find((o) => o.owner === 'Sales');
    expect(salesOwner).toMatchObject({ done: 4, late: 1, pct: 75, openNow: 2, lateNow: 2 });
    expect(salesOwner.avgLateBy).toBe(6); // 30h actual − 24h planned
    const prep = res.body.byStep.find((s) => s.stepName === 'Prepare quotation');
    expect(prep).toMatchObject({ done: 1, late: 1, pct: 0, planned: 24 });
    expect(res.body.byPerson).toEqual([
      expect.objectContaining({ name: 'Prem', done: 4, pct: 75 }),
    ]);
    expect(res.body.weekly.length).toBeGreaterThan(0);
    expect(res.body.weekly[0].week).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('is staff-only', async () => {
    await makeUser('cust', 'CUSTOMER', { parties: ['X'] });
    expect((await (await loginAs('cust')).get('/api/fms/stats')).status).toBe(403);
    expect((await request(app).get('/api/fms/stats')).status).toBe(401);
  });
});

// ================================================================== Users ===
describe('/api/users (Admin only)', () => {
  it('lists users without password hashes; non-admins are blocked', async () => {
    const res = await admin.get('/api/users');
    expect(res.status).toBe(200);
    expect(res.body.users.map((u) => u.username).sort()).toEqual(['admin', 'sales', 'viewer']);
    expect(JSON.stringify(res.body)).not.toMatch(/passwordHash|\$2[aby]\$/);
    expect((await sales.get('/api/users')).status).toBe(403);
    expect(
      (await viewer.post('/api/users').send({ username: 'x', name: 'x', role: 'SALES' })).status
    ).toBe(403);
  });

  it('adds a staff user with a generated password that works for login', async () => {
    const res = await admin
      .post('/api/users')
      .send({ username: 'Ramesh.S', name: 'Ramesh Sir', role: 'SALES' });
    expect(res.status).toBe(201);
    expect(res.body.user).toMatchObject({ username: 'ramesh.s', role: 'SALES', parties: [] });
    expect(res.body.password).toHaveLength(12);
    const login = await request(app)
      .post('/api/auth/login')
      .send({ username: 'ramesh.s', password: res.body.password });
    expect(login.status).toBe(200);
  });

  it('customer logins need at least one party; duplicates and bad usernames are refused', async () => {
    const noParty = await admin
      .post('/api/users')
      .send({ username: 'deccan', name: 'Deccan', role: 'CUSTOMER', parties: [] });
    expect(noParty.status).toBe(400);
    expect(noParty.body.error).toMatch(/party/);
    const ok = await admin.post('/api/users').send({
      username: 'deccan',
      name: 'Deccan',
      role: 'CUSTOMER',
      parties: [' Deccan  Coatings LLP ', 'Deccan Coatings LLP'],
      password: 'Deccan@2026',
    });
    expect(ok.status).toBe(201);
    expect(ok.body.user.parties).toEqual(['Deccan Coatings LLP']);
    expect(ok.body.password).toBe('Deccan@2026');
    expect(
      (await admin.post('/api/users').send({ username: 'deccan', name: 'X', role: 'SALES' })).status
    ).toBe(409);
    expect(
      (await admin.post('/api/users').send({ username: 'a b', name: 'X', role: 'SALES' })).status
    ).toBe(400);
    expect(
      (
        await admin
          .post('/api/users')
          .send({ username: 'abc', name: 'X', role: 'SALES', password: 'short' })
      ).status
    ).toBe(400);
  });

  it('edits role / name / parties; staff roles drop parties', async () => {
    const { body } = await admin
      .post('/api/users')
      .send({ username: 'cust1', name: 'C', role: 'CUSTOMER', parties: ['A Ltd'] });
    const r = await admin
      .patch(`/api/users/${body.user.id}`)
      .send({ parties: ['A Ltd', 'B Ltd'], name: 'C Two' });
    expect(r.body.user).toMatchObject({ name: 'C Two', parties: ['A Ltd', 'B Ltd'] });
    const staff = await admin.patch(`/api/users/${body.user.id}`).send({ role: 'VIEWER' });
    expect(staff.body.user).toMatchObject({ role: 'VIEWER', parties: [] });
  });

  it('deactivating blocks login at once; reset password unlocks and works', async () => {
    const u = await prisma.user.findUnique({ where: { username: 'sales' } });
    await prisma.user.update({
      where: { id: u.id },
      data: { lockedUntil: new Date(Date.now() + 10 * 60000) },
    });
    const reset = await admin.post(`/api/users/${u.id}/reset-password`).send({});
    expect(reset.status).toBe(200);
    expect(reset.body.user.locked).toBe(false);
    expect(
      (
        await request(app)
          .post('/api/auth/login')
          .send({ username: 'sales', password: reset.body.password })
      ).status
    ).toBe(200);
    expect(
      (await request(app).post('/api/auth/login').send({ username: 'sales', password: PASSWORD }))
        .status
    ).toBe(401);

    await admin.patch(`/api/users/${u.id}`).send({ active: false });
    expect((await sales.get('/api/auth/me')).status).toBe(401); // old session ends too
  });

  it('protects against locking everyone out', async () => {
    const me = await prisma.user.findUnique({ where: { username: 'admin' } });
    const self = await admin.patch(`/api/users/${me.id}`).send({ active: false });
    expect(self.status).toBe(400);
    const demote = await admin.patch(`/api/users/${me.id}`).send({ role: 'SALES' });
    expect(demote.status).toBe(400);
    // A second admin cannot remove the last *other* admin either when it would leave none.
    const b = await admin
      .post('/api/users')
      .send({ username: 'admin2', name: 'A2', role: 'ADMIN', password: 'Admin2@2026' });
    const a2 = await loginAs('admin2', 'Admin2@2026');
    await a2.patch(`/api/users/${me.id}`).send({ active: false }).expect(200); // fine: admin2 still active
    const last = await a2.patch(`/api/users/${b.body.user.id}`).send({ role: 'VIEWER' });
    expect(last.status).toBe(400); // admin2 is the only active admin now (and it's themselves)
  });
});

// ================================================================= Import ===
/** Builds a workbook shaped exactly like the old Google Sheet. */
async function makeSheet(file) {
  const wb = new ExcelJS.Workbook();
  const data = wb.addWorksheet('Data');
  data.addRow([
    'ID',
    'Date',
    'Invoice No',
    'Selling Party',
    'Transport',
    'Item Name',
    'Packing',
    'Quantity',
    'Purchased Party',
    'Warehouse',
    'Purchase Price',
    'Selling Price',
    'Sales Person',
    'Status',
    'Remarks',
  ]);
  data.addRow([
    1,
    new Date(Date.UTC(2026, 9, 5)),
    'mg0700',
    'Sunrise Paints Pvt Ltd',
    'VRL',
    'Toluene',
    '4 X 180 KGS',
    720,
    'Gujarat Solvents',
    'Bhiwandi',
    78,
    85,
    'Hemang Sir',
    'Delivered',
    '',
  ]);
  data.addRow([
    2,
    '06/10/2026',
    'MG0701',
    'Deccan Coatings LLP',
    '',
    'MEK',
    '',
    '1,650',
    '',
    'Taloja',
    '₹105',
    '112',
    'Ramesh Sir',
    'pending',
    'urgent',
  ]);
  data.addRow([
    3,
    '07/10/2026',
    'MG0701',
    'Deccan Coatings LLP',
    '',
    'MEK',
    '',
    10,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
  ]); // duplicate in file
  data.addRow([4, '', 'MG0702', 'X', '', 'IPA', '', 5, '', '', '', '', '', '', '']); // no date
  data.addRow([5, '08/10/2026', 'MG0703', 'X', '', 'IPA', '', 0, '', '', '', '', '', '', '']); // qty 0

  const orders = wb.addWorksheet('FMS_Orders');
  orders.addRow([
    'ID',
    'Created',
    'Party',
    'Item',
    'Packing',
    'Quantity',
    'Unit',
    'Source',
    'Sales Person',
    'Invoice No',
    'Status',
    'Step No',
    'Current Step',
    'Owner',
    'Step Started',
    'Lost Reason',
    'Lost Remark',
    'Lost At',
  ]);
  const c1 = new Date(Date.now() - 50 * H);
  orders.addRow([
    'ENQ-1005',
    c1,
    'Sunrise Paints Pvt Ltd',
    'Toluene',
    '4 X 180 KGS',
    720,
    'kg',
    'Phone',
    'Hemang Sir',
    '',
    'Active',
    2,
    'Prepare quotation',
    'Sales',
    new Date(c1.getTime() + 20 * H),
    '',
    '',
    '',
  ]);
  orders.addRow([
    'ENQ-1006',
    c1,
    'Prism Ink Works',
    'MEK',
    '',
    330,
    'kg',
    'Email',
    'Anand Sir',
    '',
    'Lost',
    4,
    'Follow-up & decision',
    'Sales',
    c1,
    'Price too high',
    'L1 lower',
    c1,
  ]);
  orders.addRow([
    'ENQ-1007',
    c1,
    'Prism Ink Works',
    'IPA',
    '',
    160,
    'kg',
    'Visit',
    'Anand Sir',
    '',
    'Active',
    3,
    'Send quotation',
    'Sales',
    c1,
    '',
    '',
    '',
  ]); // no log rows → open step created
  orders.addRow([
    'XYZ',
    c1,
    'Bad',
    'IPA',
    '',
    1,
    'kg',
    '',
    '',
    '',
    'Active',
    1,
    '',
    '',
    c1,
    '',
    '',
    '',
  ]); // bad ID
  orders.addRow([
    'ENQ-1008',
    c1,
    'Bad',
    'IPA',
    '',
    1,
    'kg',
    '',
    '',
    '',
    'Active',
    99,
    '',
    '',
    c1,
    '',
    '',
    '',
  ]); // bad step

  const cmp = wb.addWorksheet('FMS_Complaints');
  cmp.addRow([
    'ID',
    'Created',
    'Invoice No',
    'Party',
    'Contact',
    'Item',
    'Issue',
    'Description',
    'Priority',
    'Status',
    'Step No',
    'Current Step',
    'Owner',
    'Step Started',
  ]);
  cmp.addRow([
    'CMP-310',
    c1,
    'mg0700',
    'Sunrise Paints Pvt Ltd',
    '98200 00000',
    'Toluene',
    'Quantity short',
    '2 drums short',
    'Critical',
    'Open',
    3,
    'Investigation & action',
    'QC',
    c1,
  ]);

  const log = wb.addWorksheet('FMS_Log');
  log.addRow([
    'Type',
    'Record ID',
    'Step No',
    'Stage',
    'Step',
    'Owner',
    'Planned Hrs',
    'Started',
    'Done',
    'Done By',
    'Result',
  ]);
  const at = (h) => new Date(c1.getTime() + h * H);
  log.addRow([
    'order',
    'ENQ-1005',
    0,
    'Enquiry',
    'Log enquiry',
    'Sales',
    2,
    c1,
    c1,
    'Prem',
    'On time',
  ]);
  log.addRow([
    'order',
    'ENQ-1005',
    1,
    'Enquiry',
    'Requirement & feasibility',
    'Sales',
    24,
    c1,
    at(20),
    'Prem',
    'On time',
  ]);
  log.addRow([
    'order',
    'ENQ-1005',
    2,
    'Quotation',
    'Prepare quotation',
    'Sales',
    24,
    at(20),
    '',
    '',
    '',
  ]);
  log.addRow([
    'order',
    'ENQ-1006',
    4,
    'Quotation',
    'Follow-up & decision',
    'Sales',
    72,
    c1,
    at(80),
    'Prem',
    'Late',
  ]);
  log.addRow([
    'order',
    'ENQ-9999',
    0,
    'Enquiry',
    'Log enquiry',
    'Sales',
    2,
    c1,
    c1,
    'Prem',
    'On time',
  ]); // unknown record
  log.addRow([
    'complaint',
    'CMP-310',
    2,
    '',
    'MD review: critical?',
    'MD',
    8,
    c1,
    at(1),
    'MD',
    'On time',
  ]);
  await wb.xlsx.writeFile(file);
}

describe('Google Sheet import', () => {
  it('imports all four tabs, skips bad rows, and running it again adds nothing', async () => {
    const file = path.join(os.tmpdir(), `import-test-${process.pid}.xlsx`);
    await makeSheet(file);

    const dry = await importWorkbook(prisma, file, { dryRun: true });
    expect(dry.data).toMatchObject({ read: 5, imported: 2, duplicates: 1, skipped: 2 });
    expect(await prisma.transaction.count()).toBe(0); // dry run saved nothing

    const s = await importWorkbook(prisma, file);
    expect(s.data).toMatchObject({ imported: 2, duplicates: 1, skipped: 2 });
    expect(s.orders).toMatchObject({ read: 5, imported: 3, skipped: 2 });
    expect(s.complaints).toMatchObject({ imported: 1 });
    expect(s.log.addedOpenSteps).toBe(2); // ENQ-1007 and CMP-310 had no running step in the sheet

    const mek = await prisma.transaction.findFirst({ where: { invoiceNo: 'MG0701' } });
    expect(mek).toMatchObject({
      status: 'PENDING',
      warehouse: 'Taloja',
      remarks: 'urgent',
      partyKey: 'deccan coatings llp',
    });
    expect(Number(mek.qty)).toBe(1650);
    expect(Number(mek.purchasePrice)).toBe(105);
    expect(mek.date.toISOString().slice(0, 10)).toBe('2026-10-06'); // dd/mm/yyyy read correctly
    const tol = await prisma.transaction.findFirst({ where: { invoiceNo: 'MG0700' } });
    expect(tol.date.toISOString().slice(0, 10)).toBe('2026-10-05');

    const lost = await prisma.order.findUnique({ where: { code: 'ENQ-1006' } });
    expect(lost).toMatchObject({
      status: 'LOST',
      lostReason: 'Price too high',
      lostRemark: 'L1 lower',
    });
    const cmp = await prisma.complaint.findUnique({ where: { code: 'CMP-310' } });
    expect(cmp).toMatchObject({ priority: 'CRITICAL', status: 'OPEN', invoiceNo: 'MG0700' });
    const cmpOpen = await prisma.stepLog.findFirst({
      where: { kind: 'COMPLAINT', recordId: cmp.id, doneAt: null },
    });
    expect(cmpOpen).toMatchObject({ stepNo: 3, plannedHours: 24 }); // critical hours

    // Imported in-progress orders can be continued with Done
    const o = await prisma.order.findUnique({ where: { code: 'ENQ-1005' } });
    const next = await sales.post(`/api/fms/orders/${o.id}/done`).send({ step: 2 });
    expect(next.status).toBe(200);
    expect(next.body.order.currentStep).toBe(3);
    const o7 = await prisma.order.findUnique({ where: { code: 'ENQ-1007' } });
    expect((await sales.post(`/api/fms/orders/${o7.id}/done`).send({ step: 3 })).status).toBe(200);

    // New enquiries continue after the highest imported number
    const fresh = await sales.post('/api/fms/orders').send({ party: 'New', item: 'IPA', qty: 1 });
    expect(fresh.body.order.code).toBe('ENQ-1009');

    // Second run: everything already there
    const again = await importWorkbook(prisma, file);
    expect(again.data.imported).toBe(0);
    expect(again.orders.imported).toBe(0);
    expect(again.complaints.imported).toBe(0);
    expect(again.log.imported).toBe(0);
    expect(s.log.imported).toBe(5); // ENQ-1005 ×3 + ENQ-1006 ×1 + CMP-310 ×1 (ENQ-9999 is unknown, left out)
    expect(await prisma.transaction.count()).toBe(2);
  });
});

// ================================================================= Backup ===
describe('backup and restore', () => {
  it('a backup restored into a wiped database brings back everything exactly', async () => {
    const { makeBackup, restoreBackup } = await import('../src/lib/backup.js');
    const prem = await prisma.user.findUnique({ where: { username: 'sales' } });
    let o = await createEnquiry(prisma, { party: 'Sunrise Paints', item: 'Toluene', qty: 720.5 }, prem);
    o = await markOrderDone(prisma, o.id, prem);
    await sales.post('/api/transactions').send({ date: '2026-11-02', invoiceNo: 'MG0950', sellingParty: 'Sunrise', item: 'MEK', qty: 165.25, purchasePrice: 105.5, sellingPrice: 112.75 });

    const backup = JSON.parse(JSON.stringify(await makeBackup(prisma))); // as if written to a file and read back
    expect(backup.counts).toMatchObject({ users: 3, orders: 1, transactions: 1, stepLogs: 3, counters: 1 });

    await resetDb(); // disaster!
    expect(await prisma.user.count()).toBe(0);
    await restoreBackup(prisma, backup);

    const back = await prisma.order.findUnique({ where: { id: o.id } });
    expect(back).toMatchObject({ code: o.code, currentStep: 2 });
    expect(Number(back.qty)).toBe(720.5);
    const t = await prisma.transaction.findFirst();
    expect(Number(t.sellingPrice)).toBe(112.75);
    const logs = await prisma.stepLog.findMany({ where: { recordId: o.id }, orderBy: { stepNo: 'asc' } });
    expect(logs[1]).toMatchObject({ doneById: prem.id, doneByName: 'Prem', result: 'ON_TIME' });

    // Old passwords still work, and new records get fresh ids (no clash with restored ones)
    const again = await loginAs('sales');
    const fresh = await again.post('/api/fms/orders').send({ party: 'New Co', item: 'IPA', qty: 1 });
    expect(fresh.status).toBe(201);
    expect(fresh.body.order.id).toBeGreaterThan(o.id);
    expect(fresh.body.order.code).toBe('ENQ-1002');
    expect((await again.post('/api/transactions').send({ date: '2026-11-03', invoiceNo: 'MG0951', sellingParty: 'X', item: 'IPA', qty: 1 })).status).toBe(201);
  });

  it('refuses files that are not backups', async () => {
    const { restoreBackup } = await import('../src/lib/backup.js');
    await expect(restoreBackup(prisma, { hello: 'world' })).rejects.toThrow(/not a Minolta ERP backup/);
    expect(await prisma.user.count()).toBe(3); // nothing touched
  });
});
