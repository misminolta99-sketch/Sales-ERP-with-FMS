// =============================================================================
// /api/transactions — the sales register
//
//   GET    /transactions               list  ?search&party&item&status&salesPerson&warehouse&from&to
//                                            &page&pageSize&sort&dir     (staff)
//   GET    /transactions/options       names for dropdowns (parties, items, warehouses…)
//   GET    /transactions/export        ?format=csv|xlsx + the same filters
//   POST   /transactions               add                         (Admin, Sales)
//   PATCH  /transactions/:id           edit                        (Admin, Sales)
//   DELETE /transactions/:id           delete → returns the row     (Admin)
//   POST   /transactions/bulk-delete   {ids}  → returns the rows    (Admin)
//   POST   /transactions/restore       {rows} put deleted rows back (Admin) — the "Undo" button
//   POST   /transactions/bulk-update   {ids, status?, salesPerson?, warehouse?, transport?}  (Admin, Sales)
// =============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler, HttpError } from '../lib/errors.js';
import { normalizeParty } from '../lib/party.js';
import { adminOnly, requireAuth, staffOnly, writersOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { serializeTx, totalsOf, txFilterSchema, txWhere, TX_STATUSES } from '../lib/sales.js';
import { sendTable } from '../lib/excel.js';
import { LISTS } from '../fms/config.js';

const router = Router();
router.use(requireAuth, staffOnly);

const SORTABLE = [
  'date',
  'invoiceNo',
  'sellingParty',
  'item',
  'qty',
  'warehouse',
  'sellingPrice',
  'salesPerson',
  'status',
  'createdAt',
];

const idParam = (req) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) throw new HttpError(400, 'Invalid transaction id');
  return id;
};

// ---------------------------------------------------------------- list -------
const listSchema = txFilterSchema.extend({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(10).max(200).default(50),
  sort: z.enum(SORTABLE).default('date'),
  dir: z.enum(['asc', 'desc']).default('desc'),
});

router.get(
  '/',
  validate(listSchema, 'query'),
  asyncHandler(async (req, res) => {
    const q = req.validQuery;
    const where = txWhere(q);
    const orderBy = [{ [q.sort]: q.dir }, { id: q.dir }];
    const [total, page, all] = await Promise.all([
      prisma.transaction.count({ where }),
      prisma.transaction.findMany({
        where,
        orderBy,
        skip: (q.page - 1) * q.pageSize,
        take: q.pageSize,
      }),
      // Totals for ALL matching rows (not just this page) — only the columns needed.
      prisma.transaction.findMany({
        where,
        select: {
          qty: true,
          purchasePrice: true,
          sellingPrice: true,
          status: true,
          date: true,
          id: true,
          invoiceNo: true,
          sellingParty: true,
          item: true,
        },
      }),
    ]);
    res.json({
      rows: page.map(serializeTx),
      total,
      page: q.page,
      pageSize: q.pageSize,
      pages: Math.max(1, Math.ceil(total / q.pageSize)),
      totals: totalsOf(all.map(serializeTx)),
    });
  })
);

router.get(
  '/options',
  asyncHandler(async (req, res) => {
    const distinct = async (field) =>
      (
        await prisma.transaction.findMany({
          distinct: [field],
          select: { [field]: true },
          take: 1000,
        })
      )
        .map((r) => r[field])
        .filter(Boolean)
        .sort((a, b) => a.localeCompare(b));
    const [parties, items, warehouses, transporters, suppliers, packings, people] =
      await Promise.all([
        distinct('sellingParty'),
        distinct('item'),
        distinct('warehouse'),
        distinct('transport'),
        distinct('purchasedParty'),
        distinct('packing'),
        distinct('salesPerson'),
      ]);
    // Sales people from config.js first, then any other names already used in the data.
    const salesPeople = [...new Set([...LISTS.salesPeople, ...people])];
    res.json({
      parties,
      items,
      warehouses,
      transporters,
      suppliers,
      packings,
      salesPeople,
      statuses: TX_STATUSES,
    });
  })
);

// -------------------------------------------------------------- export -------
export const TX_EXPORT_COLUMNS = [
  { header: 'Date', key: 'date', width: 12 },
  { header: 'Invoice No', key: 'invoiceNo', width: 14 },
  { header: 'Selling Party', key: 'sellingParty', width: 30 },
  { header: 'Transport', key: 'transport', width: 16 },
  { header: 'Item Name', key: 'item', width: 18 },
  { header: 'Packing', key: 'packing', width: 16 },
  { header: 'Quantity', key: 'qty', width: 11, numFmt: '#,##0.###' },
  { header: 'Purchased Party', key: 'purchasedParty', width: 22 },
  { header: 'Warehouse', key: 'warehouse', width: 13 },
  { header: 'Purchase Price', key: 'purchasePrice', width: 13, numFmt: '#,##0.00' },
  { header: 'Selling Price', key: 'sellingPrice', width: 13, numFmt: '#,##0.00' },
  { header: 'Sales Value', key: 'value', width: 14, numFmt: '#,##0.00' },
  { header: 'Margin', key: 'margin', width: 12, numFmt: '#,##0.00' },
  { header: 'Sales Person', key: 'salesPerson', width: 14 },
  { header: 'Status', key: 'status', width: 12 },
  { header: 'Remarks', key: 'remarks', width: 24 },
];

router.get(
  '/export',
  validate(txFilterSchema.extend({ format: z.enum(['csv', 'xlsx']).default('csv') }), 'query'),
  asyncHandler(async (req, res) => {
    const q = req.validQuery;
    const rows = await prisma.transaction.findMany({
      where: txWhere(q),
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
      take: 50000,
    });
    await sendTable(res, q.format, 'transactions', TX_EXPORT_COLUMNS, rows.map(serializeTx), {
      title: 'Transactions',
    });
  })
);

// ---------------------------------------------------------- add / edit -------
const money = z.preprocess(
  (v) => (v === '' || v == null ? null : v),
  z.coerce.number().min(0, 'Price cannot be negative').max(10_000_000).nullable()
);
const optional = (max) =>
  z.preprocess(
    (v) => (typeof v === 'string' ? v.trim() || null : (v ?? null)),
    z.string().max(max).nullable()
  );

const txSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'date: use YYYY-MM-DD'),
  invoiceNo: z.string().trim().toUpperCase().min(1, 'Invoice number is required').max(30),
  sellingParty: z.string().trim().min(1, 'Selling party is required').max(120),
  transport: optional(60),
  item: z.string().trim().min(1, 'Item is required').max(120),
  packing: optional(60),
  qty: z.coerce.number().positive('Quantity must be more than 0').max(100_000_000),
  purchasedParty: optional(120),
  warehouse: optional(60),
  purchasePrice: money.optional(),
  sellingPrice: money.optional(),
  salesPerson: optional(60),
  status: z.enum(TX_STATUSES).default('PENDING'),
  remarks: optional(500),
});

function toDb(d) {
  const out = { ...d };
  if (d.date) out.date = new Date(`${d.date}T00:00:00Z`);
  if (d.sellingParty) {
    out.sellingParty = d.sellingParty.replace(/\s+/g, ' ');
    out.partyKey = normalizeParty(d.sellingParty);
  }
  return out;
}

router.post(
  '/',
  writersOnly,
  validate(txSchema),
  asyncHandler(async (req, res) => {
    const t = await prisma.transaction.create({
      data: { ...toDb(req.body), createdById: req.user.id },
    });
    res.status(201).json({ row: serializeTx(t) });
  })
);

router.patch(
  '/:id',
  writersOnly,
  validate(txSchema.partial().refine((d) => Object.keys(d).length > 0, 'Nothing to update')),
  asyncHandler(async (req, res) => {
    const t = await prisma.transaction.update({
      where: { id: idParam(req) },
      data: toDb(req.body),
    });
    res.json({ row: serializeTx(t) });
  })
);

// -------------------------------------------------------------- delete -------
const idsSchema = z.object({
  ids: z.array(z.number().int().positive()).min(1, 'Select at least one row').max(1000),
});

router.delete(
  '/:id',
  adminOnly,
  asyncHandler(async (req, res) => {
    const t = await prisma.transaction.delete({ where: { id: idParam(req) } });
    res.json({ rows: [serializeTx(t)] });
  })
);

router.post(
  '/bulk-delete',
  adminOnly,
  validate(idsSchema),
  asyncHandler(async (req, res) => {
    const rows = await prisma.$transaction(async (tx) => {
      const found = await tx.transaction.findMany({ where: { id: { in: req.body.ids } } });
      await tx.transaction.deleteMany({ where: { id: { in: found.map((r) => r.id) } } });
      return found;
    });
    res.json({ rows: rows.map(serializeTx) });
  })
);

/** Undo: puts rows returned by a delete back exactly as they were (same id). */
const restoreSchema = z.object({
  rows: z
    .array(txSchema.extend({ id: z.number().int().positive(), createdAt: z.string().optional() }))
    .min(1)
    .max(1000),
});

router.post(
  '/restore',
  adminOnly,
  validate(restoreSchema),
  asyncHandler(async (req, res) => {
    const data = req.body.rows.map(({ createdAt, ...r }) => ({
      ...toDb(r),
      createdAt: createdAt ? new Date(createdAt) : undefined,
      createdById: req.user.id,
    }));
    await prisma.transaction.createMany({ data, skipDuplicates: true });
    res.json({ restored: data.length });
  })
);

// --------------------------------------------------------- bulk update -------
const bulkUpdateSchema = idsSchema.extend({
  status: z.enum(TX_STATUSES).optional(),
  salesPerson: z.string().trim().min(1).max(60).optional(),
  warehouse: z.string().trim().min(1).max(60).optional(),
  transport: z.string().trim().min(1).max(60).optional(),
});

router.post(
  '/bulk-update',
  writersOnly,
  validate(bulkUpdateSchema),
  asyncHandler(async (req, res) => {
    const { ids, ...changes } = req.body;
    if (!Object.keys(changes).length) throw new HttpError(400, 'Choose what to change');
    const r = await prisma.transaction.updateMany({ where: { id: { in: ids } }, data: changes });
    res.json({ updated: r.count });
  })
);

export default router;
