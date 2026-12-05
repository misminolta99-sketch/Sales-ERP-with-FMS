import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import ExcelJS from 'exceljs';
import { app, prisma, resetDb, makeUser, loginAs } from './helpers.js';

const base = {
  date: '2026-11-02',
  invoiceNo: 'mg0950',
  sellingParty: '  Sunrise   Paints Pvt Ltd ',
  transport: 'VRL Logistics',
  item: 'Toluene',
  packing: '4 X 180 KGS',
  qty: 720,
  purchasedParty: 'Gujarat Solvents',
  warehouse: 'Bhiwandi',
  purchasePrice: 78,
  sellingPrice: 85,
  salesPerson: 'Hemang Sir',
  status: 'PENDING',
};

let admin, sales, viewer, customer;
beforeEach(async () => {
  await resetDb();
  await makeUser('admin', 'ADMIN');
  await makeUser('sales', 'SALES');
  await makeUser('viewer', 'VIEWER');
  await makeUser('cust', 'CUSTOMER', { parties: ['Sunrise Paints Pvt Ltd'] });
  [admin, sales, viewer, customer] = await Promise.all(
    ['admin', 'sales', 'viewer', 'cust'].map((u) => loginAs(u))
  );
});
afterAll(() => prisma.$disconnect());

const add = (agent, over = {}) => agent.post('/api/transactions').send({ ...base, ...over });

async function seedSome() {
  await add(sales);
  await add(sales, {
    invoiceNo: 'MG0951',
    item: 'Mix-Xylene',
    qty: 360,
    purchasePrice: 82,
    sellingPrice: 90,
    date: '2026-10-15',
    status: 'DELIVERED',
    warehouse: 'Taloja',
    salesPerson: 'Ramesh Sir',
  });
  await add(sales, {
    invoiceNo: 'MG0952',
    sellingParty: 'Deccan Coatings LLP',
    qty: 180,
    date: '2026-10-20',
    status: 'DISPATCHED',
  });
  await add(sales, {
    invoiceNo: 'MG0953',
    sellingParty: 'Deccan Coatings LLP',
    item: 'IPA',
    qty: 100,
    status: 'CANCELLED',
  });
}

describe('transactions: add / edit / validate', () => {
  it('Sales adds a row; invoice upper-cased, party tidied, value & margin computed', async () => {
    const res = await add(sales);
    expect(res.status).toBe(201);
    expect(res.body.row).toMatchObject({
      invoiceNo: 'MG0950',
      sellingParty: 'Sunrise Paints Pvt Ltd',
      date: '2026-11-02',
      qty: 720,
      value: 61200, // 720 × 85
      margin: 5040, // 720 × (85 − 78)
    });
    const saved = await prisma.transaction.findFirst();
    expect(saved.partyKey).toBe('sunrise paints pvt ltd');
  });

  it('rejects bad input with 400 and duplicates (same invoice + item) with 409', async () => {
    const bad = await add(sales, { qty: 0, invoiceNo: '' });
    expect(bad.status).toBe(400);
    await add(sales);
    const dup = await add(sales, { invoiceNo: 'MG0950' });
    expect(dup.status).toBe(409);
    expect(dup.body.error).toMatch(/already exists/);
  });

  it('Sales can edit; Viewer and Customer cannot write (403)', async () => {
    const { body } = await add(sales);
    const ed = await sales
      .patch(`/api/transactions/${body.row.id}`)
      .send({ status: 'DISPATCHED', remarks: 'Sent by VRL' });
    expect(ed.status).toBe(200);
    expect(ed.body.row).toMatchObject({ status: 'DISPATCHED', remarks: 'Sent by VRL', qty: 720 });
    expect(
      (await viewer.patch(`/api/transactions/${body.row.id}`).send({ status: 'DELIVERED' })).status
    ).toBe(403);
    expect((await add(viewer)).status).toBe(403);
    expect((await customer.get('/api/transactions')).status).toBe(403);
    expect((await customer.get('/api/dashboard')).status).toBe(403);
    expect((await customer.get('/api/reports/party')).status).toBe(403);
    expect((await request(app).get('/api/transactions')).status).toBe(401);
  });
});

describe('transactions: list, filters, sort, pages', () => {
  it('filters, searches, sorts and pages; totals cover all matching rows', async () => {
    await seedSome();
    const all = await viewer.get('/api/transactions');
    expect(all.status).toBe(200);
    expect(all.body.total).toBe(4);
    expect(all.body.rows[0].date).toBe('2026-11-02'); // newest first
    // Cancelled rows are excluded from money totals: 61200 + 32400 + 15300
    expect(all.body.totals).toMatchObject({ value: 108900, qty: 1260 });

    const deccan = await viewer.get('/api/transactions?party=deccan coatings llp');
    expect(deccan.body.rows.map((r) => r.invoiceNo).sort()).toEqual(['MG0952', 'MG0953']);
    const search = await viewer.get('/api/transactions?search=xylene');
    expect(search.body.rows.map((r) => r.invoiceNo)).toEqual(['MG0951']);
    const oct = await viewer.get('/api/transactions?from=2026-10-01&to=2026-10-31');
    expect(oct.body.total).toBe(2);
    const st = await viewer.get('/api/transactions?status=delivered');
    expect(st.body.rows.map((r) => r.invoiceNo)).toEqual(['MG0951']);
    const byQty = await viewer.get('/api/transactions?sort=qty&dir=asc');
    expect(byQty.body.rows.map((r) => r.qty)).toEqual([100, 180, 360, 720]);
    const paged = await viewer.get('/api/transactions?pageSize=10&page=1&sort=invoiceNo&dir=asc');
    expect(paged.body).toMatchObject({ page: 1, pages: 1 });
    expect((await viewer.get('/api/transactions?sort=passwordHash')).status).toBe(400);
  });

  it('options list distinct names for dropdowns', async () => {
    await seedSome();
    const res = await viewer.get('/api/transactions/options');
    expect(res.body.parties).toEqual(['Deccan Coatings LLP', 'Sunrise Paints Pvt Ltd']);
    expect(res.body.warehouses).toEqual(['Bhiwandi', 'Taloja']);
  });
});

describe('transactions: delete, undo, bulk', () => {
  it('only Admin can delete; Undo puts the row back with the same id', async () => {
    const { body } = await add(sales);
    const id = body.row.id;
    expect((await sales.delete(`/api/transactions/${id}`)).status).toBe(403);
    expect((await viewer.delete(`/api/transactions/${id}`)).status).toBe(403);

    const del = await admin.delete(`/api/transactions/${id}`);
    expect(del.status).toBe(200);
    expect(await prisma.transaction.count()).toBe(0);

    expect(
      (await sales.post('/api/transactions/restore').send({ rows: del.body.rows })).status
    ).toBe(403);
    const undo = await admin.post('/api/transactions/restore').send({ rows: del.body.rows });
    expect(undo.status).toBe(200);
    const back = await prisma.transaction.findUnique({ where: { id } });
    expect(back).toMatchObject({ invoiceNo: 'MG0950', sellingParty: 'Sunrise Paints Pvt Ltd' });
    expect((await admin.delete('/api/transactions/999999')).status).toBe(404);
  });

  it('bulk update (Sales) and bulk delete (Admin only)', async () => {
    await seedSome();
    const ids = (
      await prisma.transaction.findMany({ where: { status: { not: 'CANCELLED' } } })
    ).map((r) => r.id);
    const upd = await sales
      .post('/api/transactions/bulk-update')
      .send({ ids, status: 'DELIVERED' });
    expect(upd.body.updated).toBe(3);
    expect(await prisma.transaction.count({ where: { status: 'DELIVERED' } })).toBe(3);
    expect((await sales.post('/api/transactions/bulk-update').send({ ids })).status).toBe(400); // nothing to change
    expect(
      (await viewer.post('/api/transactions/bulk-update').send({ ids, status: 'PENDING' })).status
    ).toBe(403);

    expect((await sales.post('/api/transactions/bulk-delete').send({ ids })).status).toBe(403);
    const del = await admin.post('/api/transactions/bulk-delete').send({ ids });
    expect(del.body.rows).toHaveLength(3);
    expect(await prisma.transaction.count()).toBe(1);
    await admin.post('/api/transactions/restore').send({ rows: del.body.rows });
    expect(await prisma.transaction.count()).toBe(4);
  });
});

describe('exports', () => {
  it('CSV respects filters and opens in Excel (BOM, header row)', async () => {
    await seedSome();
    const res = await viewer.get('/api/transactions/export?format=csv&party=Deccan Coatings LLP');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/text\/csv/);
    expect(res.headers['content-disposition']).toMatch(/transactions-\d{4}-\d{2}-\d{2}\.csv/);
    const lines = res.text
      .replace(/^\uFEFF/, '')
      .trim()
      .split('\r\n');
    expect(lines[0]).toMatch(/^Date,Invoice No,Selling Party/);
    expect(lines).toHaveLength(3);
  });

  it('Excel file is a real workbook with the rows', async () => {
    await seedSome();
    const res = await viewer
      .get('/api/transactions/export?format=xlsx')
      .buffer(true)
      .parse((r, cb) => {
        const chunks = [];
        r.on('data', (c) => chunks.push(c));
        r.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body);
    const ws = wb.worksheets[0];
    expect(ws.getRow(1).getCell(2).value).toBe('Invoice No');
    expect(ws.rowCount).toBe(5);
  });

  it('CSV neutralises cells that look like Excel formulas', async () => {
    await add(sales, { remarks: '=HYPERLINK("http://x")' });
    const res = await viewer.get('/api/transactions/export?format=csv');
    expect(res.text).toContain(`"'=HYPERLINK(""http://x"")"`);
  });
});

describe('dashboard, warehouse, reports', () => {
  it('dashboard KPIs and charts', async () => {
    await seedSome();
    const res = await viewer.get('/api/dashboard');
    expect(res.status).toBe(200);
    expect(res.body.kpis).toMatchObject({
      invoices: 3,
      qty: 1260,
      value: 108900,
      pending: 1,
      dispatched: 1,
      delivered: 1,
      cancelled: 1,
    });
    expect(res.body.kpis.margin).toBe(5040 + 2880 + 1260);
    expect(res.body.byMonth.map((m) => m.month)).toEqual(['2026-10', '2026-11']);
    expect(res.body.topParties[0].name).toBe('Sunrise Paints Pvt Ltd');
    expect(res.body.statusSplit).toHaveLength(4);
    const nov = await viewer.get('/api/dashboard?from=2026-11-01&to=2026-11-30');
    expect(nov.body.kpis.invoices).toBe(1);
  });

  it('warehouse totals with item breakdown (cancelled left out)', async () => {
    await seedSome();
    const res = await viewer.get('/api/warehouse');
    const bhi = res.body.warehouses.find((w) => w.warehouse === 'Bhiwandi');
    expect(bhi).toMatchObject({ qty: 900, pendingQty: 720, dispatchedQty: 180 });
    expect(bhi.items[0]).toMatchObject({ item: 'Toluene', qty: 900 });
  });

  it('reports group correctly, export, and reject unknown types', async () => {
    await seedSome();
    const party = await viewer.get('/api/reports/party');
    expect(party.body.rows[0]).toMatchObject({
      key: 'Sunrise Paints Pvt Ltd',
      invoices: 2,
      qty: 1080,
      value: 93600,
    });
    const sp = await viewer.get('/api/reports/salesperson');
    expect(sp.body.rows.map((r) => r.key).sort()).toEqual(['Hemang Sir', 'Ramesh Sir']);
    const month = await viewer.get('/api/reports/month');
    expect(month.body.rows.map((r) => r.key)).toEqual(['2026-10', '2026-11']);
    const csv = await viewer.get('/api/reports/item?format=csv');
    expect(csv.text).toMatch(/TOTAL/);
    expect((await viewer.get('/api/reports/secret')).status).toBe(404);
  });

  it('unknown API routes still answer 404, not 401', async () => {
    expect((await request(app).get('/api/nope')).status).toBe(404);
  });
});
