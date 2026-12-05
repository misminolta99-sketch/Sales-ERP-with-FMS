// =============================================================================
// Summaries of the sales register (staff only)
//
//   GET /dashboard          KPIs + chart data           ?from&to (+ any transaction filter)
//   GET /warehouse          totals per warehouse, with item breakdown
//   GET /reports/:type      party | item | salesperson | warehouse | transport | month
//                           ?format=json (default) | csv | xlsx
//
// Value and margin follow lib/sales.js (qty × rate; cancelled invoices excluded).
// =============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { requireAuth, staffOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { round2, serializeTx, totalsOf, txFilterSchema, txWhere } from '../lib/sales.js';
import { sendTable } from '../lib/excel.js';

const router = Router();
// Login + staff check on each route (this router is mounted on /api itself).
const staff = [requireAuth, staffOnly];

async function loadRows(filters) {
  const rows = await prisma.transaction.findMany({
    where: txWhere(filters),
    orderBy: { date: 'asc' },
  });
  return rows.map(serializeTx);
}

/** Groups rows by key(row) and adds up qty / value / margin for each group. */
function groupRows(rows, keyOf) {
  const map = new Map();
  for (const r of rows) {
    const key = keyOf(r) || '—';
    if (!map.has(key)) map.set(key, { key, rows: [] });
    map.get(key).rows.push(r);
  }
  return [...map.values()].map(({ key, rows: g }) => {
    const t = totalsOf(g);
    const live = g.filter((r) => r.status !== 'CANCELLED');
    return {
      key,
      entries: g.length,
      invoices: new Set(live.map((r) => r.invoiceNo)).size,
      qty: t.qty,
      value: t.value,
      cost: t.cost,
      margin: t.margin,
      marginPct: t.marginPct,
      pending: g.filter((r) => r.status === 'PENDING').length,
      lastDate: g.reduce((m, r) => (r.date > m ? r.date : m), ''),
    };
  });
}

// ------------------------------------------------------------- dashboard -----
router.get(
  '/dashboard',
  staff,
  validate(txFilterSchema, 'query'),
  asyncHandler(async (req, res) => {
    const rows = await loadRows(req.validQuery);
    const live = rows.filter((r) => r.status !== 'CANCELLED');
    const totals = totalsOf(rows);
    const count = (s) => rows.filter((r) => r.status === s).length;

    const byMonth = groupRows(rows, (r) => r.date.slice(0, 7))
      .sort((a, b) => a.key.localeCompare(b.key))
      .map((g) => ({ month: g.key, qty: g.qty, value: g.value, margin: g.margin }));
    const topParties = groupRows(rows, (r) => r.sellingParty)
      .sort((a, b) => b.value - a.value)
      .slice(0, 8)
      .map((g) => ({ name: g.key, value: g.value, qty: g.qty }));
    const topItems = groupRows(rows, (r) => r.item)
      .sort((a, b) => b.qty - a.qty)
      .slice(0, 8)
      .map((g) => ({ name: g.key, qty: g.qty, value: g.value }));

    res.json({
      kpis: {
        invoices: new Set(live.map((r) => r.invoiceNo)).size,
        entries: rows.length,
        qty: totals.qty,
        value: totals.value,
        margin: totals.margin,
        marginPct: totals.marginPct,
        pending: count('PENDING'),
        dispatched: count('DISPATCHED'),
        delivered: count('DELIVERED'),
        cancelled: count('CANCELLED'),
      },
      byMonth,
      topParties,
      topItems,
      statusSplit: ['PENDING', 'DISPATCHED', 'DELIVERED', 'CANCELLED'].map((s) => ({
        status: s,
        count: count(s),
      })),
    });
  })
);

// ------------------------------------------------------------- warehouse -----
router.get(
  '/warehouse',
  staff,
  validate(txFilterSchema, 'query'),
  asyncHandler(async (req, res) => {
    const rows = (await loadRows(req.validQuery)).filter((r) => r.status !== 'CANCELLED');
    const sumQty = (g, s) =>
      round2(g.filter((r) => !s || r.status === s).reduce((a, r) => a + r.qty, 0));
    const byWh = new Map();
    for (const r of rows) {
      const k = r.warehouse || 'Unassigned';
      if (!byWh.has(k)) byWh.set(k, []);
      byWh.get(k).push(r);
    }
    const warehouses = [...byWh.entries()]
      .map(([warehouse, g]) => {
        const items = new Map();
        for (const r of g) {
          if (!items.has(r.item)) items.set(r.item, []);
          items.get(r.item).push(r);
        }
        return {
          warehouse,
          entries: g.length,
          invoices: new Set(g.map((r) => r.invoiceNo)).size,
          qty: sumQty(g),
          pendingQty: sumQty(g, 'PENDING'),
          dispatchedQty: sumQty(g, 'DISPATCHED'),
          deliveredQty: sumQty(g, 'DELIVERED'),
          value: totalsOf(g).value,
          items: [...items.entries()]
            .map(([item, ig]) => ({
              item,
              entries: ig.length,
              qty: sumQty(ig),
              pendingQty: sumQty(ig, 'PENDING'),
              dispatchedQty: sumQty(ig, 'DISPATCHED'),
              deliveredQty: sumQty(ig, 'DELIVERED'),
            }))
            .sort((a, b) => b.qty - a.qty),
        };
      })
      .sort((a, b) => b.qty - a.qty);
    res.json({ warehouses, totalQty: sumQty(rows), pendingQty: sumQty(rows, 'PENDING') });
  })
);

// --------------------------------------------------------------- reports -----
const REPORTS = {
  party: { label: 'Party', key: (r) => r.sellingParty },
  item: { label: 'Item', key: (r) => r.item },
  salesperson: { label: 'Sales person', key: (r) => r.salesPerson },
  warehouse: { label: 'Warehouse', key: (r) => r.warehouse },
  transport: { label: 'Transport', key: (r) => r.transport },
  month: { label: 'Month', key: (r) => r.date.slice(0, 7) },
};

router.get(
  '/reports/:type',
  staff,
  validate(
    txFilterSchema.extend({ format: z.enum(['json', 'csv', 'xlsx']).default('json') }),
    'query'
  ),
  asyncHandler(async (req, res) => {
    const def = REPORTS[req.params.type];
    if (!def) throw new HttpError(404, `Unknown report "${req.params.type}"`);
    const q = req.validQuery;
    const rows = await loadRows(q);
    const groups = groupRows(rows, def.key).sort((a, b) =>
      req.params.type === 'month' ? a.key.localeCompare(b.key) : b.value - a.value || b.qty - a.qty
    );
    const totals = totalsOf(rows);

    if (q.format !== 'json') {
      const columns = [
        { header: def.label, key: 'key', width: 30 },
        { header: 'Invoices', key: 'invoices', width: 10 },
        { header: 'Entries', key: 'entries', width: 10 },
        { header: 'Quantity', key: 'qty', width: 12, numFmt: '#,##0.###' },
        { header: 'Sales Value', key: 'value', width: 15, numFmt: '#,##0.00' },
        { header: 'Purchase Cost', key: 'cost', width: 15, numFmt: '#,##0.00' },
        { header: 'Margin', key: 'margin', width: 14, numFmt: '#,##0.00' },
        { header: 'Margin %', key: 'marginPct', width: 10, numFmt: '0.00' },
        { header: 'Pending', key: 'pending', width: 10 },
        { header: 'Last Date', key: 'lastDate', width: 12 },
      ];
      const totalRow = {
        key: 'TOTAL',
        invoices: groups.reduce((a, g) => a + g.invoices, 0),
        entries: rows.length,
        ...totals,
        pending: rows.filter((r) => r.status === 'PENDING').length,
        lastDate: '',
      };
      return sendTable(res, q.format, `report-${req.params.type}`, columns, [...groups, totalRow], {
        title: `${def.label} report`,
      });
    }
    res.json({
      type: req.params.type,
      label: def.label,
      rows: groups,
      totals: { ...totals, entries: rows.length },
    });
  })
);

export default router;
