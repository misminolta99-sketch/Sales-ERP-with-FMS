// =============================================================================
// Shared helpers for the sales side (transactions, dashboard, warehouse, reports)
//
// Money rules (same units as the original Google Sheet):
//   qty            = quantity in kg (or the unit you use)
//   purchasePrice  = purchase rate per unit (₹)
//   sellingPrice   = selling rate per unit (₹)
//   sales value    = qty × sellingPrice
//   purchase cost  = qty × purchasePrice
//   margin         = sales value − purchase cost
// Cancelled invoices are left out of value / margin totals.
// =============================================================================
import { z } from 'zod';

export const TX_STATUSES = ['PENDING', 'DISPATCHED', 'DELIVERED', 'CANCELLED'];

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
  .optional()
  .or(z.literal('').transform(() => undefined));
const text = (max = 120) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => v || undefined);

/** Filters shared by the transactions list, its export, dashboard and reports. */
export const txFilterSchema = z.object({
  search: text(100),
  party: text(),
  item: text(),
  status: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .transform((v) => v || undefined)
    .pipe(z.enum(TX_STATUSES).optional()),
  salesPerson: text(60),
  warehouse: text(60),
  from: isoDate,
  to: isoDate,
});

/** Turns the filters into a Prisma `where` object. */
export function txWhere(f = {}) {
  const where = {};
  if (f.from || f.to) {
    // `date` is a calendar date (no time), stored as midnight UTC.
    where.date = {};
    if (f.from) where.date.gte = new Date(`${f.from}T00:00:00Z`);
    if (f.to) where.date.lte = new Date(`${f.to}T00:00:00Z`);
  }
  if (f.party) where.sellingParty = { equals: f.party, mode: 'insensitive' };
  if (f.item) where.item = { equals: f.item, mode: 'insensitive' };
  if (f.status) where.status = f.status;
  if (f.salesPerson) where.salesPerson = f.salesPerson;
  if (f.warehouse) where.warehouse = f.warehouse;
  if (f.search) {
    where.OR = ['invoiceNo', 'sellingParty', 'item', 'purchasedParty', 'transport', 'remarks'].map(
      (k) => ({
        [k]: { contains: f.search, mode: 'insensitive' },
      })
    );
  }
  return where;
}

const num = (v) => (v == null ? null : Number(v));
const round2 = (n) => Math.round(n * 100) / 100;

/** Database row → JSON (Decimal → number, date → YYYY-MM-DD, plus value & margin). */
export function serializeTx(t) {
  const qty = num(t.qty) ?? 0;
  const sell = num(t.sellingPrice);
  const buy = num(t.purchasePrice);
  return {
    id: t.id,
    date: t.date.toISOString().slice(0, 10),
    invoiceNo: t.invoiceNo,
    sellingParty: t.sellingParty,
    transport: t.transport,
    item: t.item,
    packing: t.packing,
    qty,
    purchasedParty: t.purchasedParty,
    warehouse: t.warehouse,
    purchasePrice: buy,
    sellingPrice: sell,
    salesPerson: t.salesPerson,
    status: t.status,
    remarks: t.remarks,
    value: sell == null ? null : round2(qty * sell),
    margin: sell == null || buy == null ? null : round2(qty * (sell - buy)),
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

/** Adds up a list of serialized transactions (cancelled ones excluded from money). */
export function totalsOf(rows) {
  const t = { count: rows.length, qty: 0, value: 0, cost: 0, margin: 0 };
  for (const r of rows) {
    if (r.status === 'CANCELLED') continue;
    t.qty += r.qty;
    t.value += r.value ?? 0;
    t.cost += r.purchasePrice == null ? 0 : r.qty * r.purchasePrice;
    t.margin += r.margin ?? 0;
  }
  t.qty = round2(t.qty);
  t.value = round2(t.value);
  t.cost = round2(t.cost);
  t.margin = round2(t.margin);
  t.marginPct = t.value ? round2((t.margin / t.value) * 100) : 0;
  return t;
}

export { round2 };
