// =============================================================================
// Google Sheet importer — copies an .xlsx download of the old Google Sheet into
// the database. Used by:  npm run import -- "C:\path\to\Sales ERP.xlsx"
//
// Tabs read (names are matched ignoring capitals/spaces; missing tabs are skipped):
//   Data            → transactions
//   FMS_Orders      → FMS orders / enquiries   (ENQ-…)
//   FMS_Complaints  → complaints               (CMP-…)
//   FMS_Log         → step history for the orders & complaints above
//
// Safe to run more than once:
//   - a transaction already in the database (same Invoice No + Item) is skipped
//   - an order / complaint whose ID already exists is skipped, and so is its history
// Rows missing required values are skipped and listed in the summary.
// Everything is saved in ONE database transaction: all of it, or nothing.
// =============================================================================
import ExcelJS from 'exceljs';
import { normalizeParty } from './party.js';
import { COMPLAINT_STEP_LIST, ORDER_STEPS } from '../fms/config.js';
import { resultFor } from '../fms/status.js';

// ------------------------------------------------------------- helpers ------
const keyOf = (s) =>
  String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');

/** Column header aliases → field name (headers compared without spaces/case). */
const COLS = {
  data: {
    date: ['date', 'invoicedate'],
    invoiceNo: ['invoiceno', 'invoice', 'invoicenumber', 'billno'],
    sellingParty: ['sellingparty', 'party', 'partyname', 'customer'],
    transport: ['transport', 'transporter'],
    item: ['itemname', 'item', 'product'],
    packing: ['packing'],
    qty: ['quantity', 'qty'],
    purchasedParty: ['purchasedparty', 'supplier', 'purchasedfrom'],
    warehouse: ['warehouse', 'godown'],
    purchasePrice: ['purchaseprice', 'purchaserate', 'buyprice'],
    sellingPrice: ['sellingprice', 'sellingrate', 'rate', 'saleprice'],
    salesPerson: ['salesperson', 'salesman'],
    status: ['status'],
    remarks: ['remarks', 'remark', 'notes'],
  },
  orders: {
    code: ['id', 'enquiryno', 'code'],
    createdAt: ['created', 'createdat', 'date'],
    party: ['party', 'partyname'],
    item: ['item', 'itemname'],
    packing: ['packing'],
    qty: ['quantity', 'qty'],
    unit: ['unit'],
    source: ['source'],
    salesPerson: ['salesperson'],
    invoiceNo: ['invoiceno', 'invoice'],
    status: ['status'],
    currentStep: ['stepno', 'step'],
    stepStartedAt: ['stepstarted', 'stepstart'],
    lostReason: ['lostreason'],
    lostRemark: ['lostremark'],
    lostAt: ['lostat'],
  },
  complaints: {
    code: ['id', 'complaintno', 'code'],
    createdAt: ['created', 'createdat', 'date'],
    invoiceNo: ['invoiceno', 'invoice'],
    party: ['party', 'company', 'partyname'],
    contact: ['contact', 'phone', 'mobile'],
    item: ['item', 'itemname', 'product'],
    issue: ['issue'],
    description: ['description', 'details'],
    priority: ['priority'],
    status: ['status'],
    currentStep: ['stepno', 'step'],
    stepStartedAt: ['stepstarted', 'stepstart'],
  },
  log: {
    kind: ['type', 'kind'],
    recordCode: ['recordid', 'record', 'id'],
    stepNo: ['stepno'],
    stage: ['stage'],
    stepName: ['step', 'stepname', 'currentstep'],
    owner: ['owner'],
    plannedHours: ['plannedhrs', 'plannedhours', 'planned'],
    startedAt: ['started', 'startedat', 'start'],
    doneAt: ['done', 'doneat'],
    doneByName: ['doneby', 'by'],
    result: ['result'],
  },
};

const TABS = { data: 'data', orders: 'fmsorders', complaints: 'fmscomplaints', log: 'fmslog' };

/** Cell → plain JS value (handles rich text, formulas, hyperlinks). */
function cellValue(v) {
  if (v == null) return null;
  if (typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) return cellValue(v.result); // formula
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
    if ('text' in v) return v.text; // hyperlink
    if ('error' in v) return null;
  }
  return v;
}

const str = (v, max = 500) => {
  const s = v == null ? '' : String(v).trim().replace(/\s+/g, ' ');
  return s ? s.slice(0, max) : null;
};

const num = (v) => {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  const n = Number(String(v).replace(/[₹,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
};

/**
 * Date / time → JS Date. Accepts real dates, Excel serial numbers, ISO text,
 * and Indian style text "dd/mm/yyyy", "dd-mm-yyyy", "dd.mm.yyyy" (optional hh:mm).
 * Text without a time zone is treated as India time.
 */
function toDate(v) {
  if (v == null || v === '') return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'number') {
    if (v > 20000 && v < 80000) return new Date(Math.round((v - 25569) * 86400000)); // Excel serial
    return null;
  }
  const s = String(v).trim();
  let m = s.match(
    /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})(?:[ ,T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?)?$/i
  );
  if (m) {
    let [, d, mo, y, h = '0', mi = '0', sec = '0', ap] = m;
    if (y.length === 2) y = `20${y}`;
    let hh = Number(h);
    if (ap) hh = (hh % 12) + (ap.toLowerCase() === 'pm' ? 12 : 0);
    const pad = (x) => String(x).padStart(2, '0');
    const iso = `${y}-${pad(mo)}-${pad(d)}T${pad(hh)}:${pad(mi)}:${pad(sec)}+05:30`;
    const dt = new Date(iso);
    return Number.isNaN(dt.getTime()) || Number(mo) > 12 ? null : dt;
  }
  m = s.match(/^\d{4}-\d{2}-\d{2}$/);
  if (m) return new Date(`${s}T00:00:00+05:30`);
  const dt = new Date(s);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/** A calendar date (no time) as stored for transactions: midnight UTC of the Indian date. */
function toCalendarDate(v) {
  // Real dates from Excel already represent a calendar day; text dates are India time.
  const d = toDate(v);
  if (!d) return null;
  const ist = new Date(d.getTime() + 5.5 * 3600 * 1000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}

const TX_STATUS = {
  pending: 'PENDING',
  dispatched: 'DISPATCHED',
  delivered: 'DELIVERED',
  cancelled: 'CANCELLED',
  canceled: 'CANCELLED',
};
const ORDER_STATUS = {
  active: 'ACTIVE',
  inprogress: 'ACTIVE',
  lost: 'LOST',
  completed: 'COMPLETED',
  delivered: 'COMPLETED',
  closed: 'COMPLETED',
};
const CMP_STATUS = { open: 'OPEN', closed: 'CLOSED' };
const PRIORITY = { awaitingmd: 'AWAITING_MD', critical: 'CRITICAL', normal: 'NORMAL' };
const RESULT = { ontime: 'ON_TIME', late: 'LATE' };

/** Reads one worksheet into [{ _row, field: value }] using the alias table. */
function readSheet(ws, aliases) {
  const header = ws.getRow(1);
  const map = {}; // column number → field
  header.eachCell({ includeEmpty: false }, (cell, col) => {
    const k = keyOf(cellValue(cell.value));
    for (const [field, names] of Object.entries(aliases)) {
      if (names.includes(k) && !Object.values(map).includes(field)) {
        map[col] = field;
        break;
      }
    }
  });
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row, n) => {
    if (n === 1) return;
    const o = { _row: n };
    let any = false;
    for (const [col, field] of Object.entries(map)) {
      const v = cellValue(row.getCell(Number(col)).value);
      if (v != null && v !== '') any = true;
      o[field] = v;
    }
    if (any) rows.push(o);
  });
  return { rows, found: Object.values(map) };
}

// ------------------------------------------------------------- import -------
/**
 * @param db        Prisma client
 * @param filePath  path to the .xlsx
 * @param opts.dryRun  true = check everything, save nothing
 * @returns summary object (also printed by the CLI)
 */
export async function importWorkbook(db, filePath, { dryRun = false } = {}) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(filePath);
  const sheets = {};
  wb.eachSheet((ws) => {
    for (const [name, key] of Object.entries(TABS)) if (keyOf(ws.name) === key) sheets[name] = ws;
  });

  const summary = {};
  const note = (tab, reason, row) => {
    const s = summary[tab];
    s.skipped += 1;
    if (s.problems.length < 15) s.problems.push(`row ${row}: ${reason}`);
  };
  const start = (tab) =>
    (summary[tab] = {
      found: !!sheets[tab],
      read: 0,
      imported: 0,
      duplicates: 0,
      skipped: 0,
      problems: [],
    });
  Object.keys(TABS).forEach(start);

  // ---------------- Data → transactions ----------------
  const txRows = [];
  if (sheets.data) {
    const { rows } = readSheet(sheets.data, COLS.data);
    summary.data.read = rows.length;
    const existing = await db.transaction.findMany({ select: { invoiceNo: true, item: true } });
    const seen = new Set(
      existing.map((t) => `${t.invoiceNo.toUpperCase()}|${t.item.toLowerCase()}`)
    );
    for (const r of rows) {
      const date = toCalendarDate(r.date);
      const invoiceNo = str(r.invoiceNo, 30)?.toUpperCase();
      const party = str(r.sellingParty, 120);
      const item = str(r.item, 120);
      const qty = num(r.qty);
      if (!date) {
        note('data', 'missing or unreadable Date', r._row);
        continue;
      }
      if (!invoiceNo || !party || !item) {
        note('data', 'missing Invoice No, Selling Party or Item Name', r._row);
        continue;
      }
      if (qty == null || qty <= 0) {
        note('data', 'Quantity missing or not more than 0', r._row);
        continue;
      }
      const k = `${invoiceNo}|${item.toLowerCase()}`;
      if (seen.has(k)) {
        summary.data.duplicates += 1;
        continue;
      }
      seen.add(k);
      txRows.push({
        date,
        invoiceNo,
        sellingParty: party,
        partyKey: normalizeParty(party),
        transport: str(r.transport, 60),
        item,
        packing: str(r.packing, 60),
        qty,
        purchasedParty: str(r.purchasedParty, 120),
        warehouse: str(r.warehouse, 60),
        purchasePrice: num(r.purchasePrice),
        sellingPrice: num(r.sellingPrice),
        salesPerson: str(r.salesPerson, 60),
        status: TX_STATUS[keyOf(r.status)] ?? 'PENDING',
        remarks: str(r.remarks, 500),
      });
    }
  }

  // ---------------- FMS_Orders / FMS_Complaints ----------------
  const records = { ORDER: [], COMPLAINT: [] };
  // Highest ENQ-/CMP- number seen anywhere in the sheet (even in skipped rows), so new
  // records in the app never reuse a number that exists in the old sheet.
  const maxSeen = { ORDER: 0, COMPLAINT: 0 };
  async function readRecords(tab, kind) {
    if (!sheets[tab]) return;
    const isOrder = kind === 'ORDER';
    const steps = isOrder ? ORDER_STEPS : COMPLAINT_STEP_LIST;
    const { rows } = readSheet(sheets[tab], COLS[tab]);
    summary[tab].read = rows.length;
    const model = isOrder ? db.order : db.complaint;
    const existing = new Set(
      (await model.findMany({ select: { code: true } })).map((x) => x.code.toUpperCase())
    );
    for (const r of rows) {
      const code = str(r.code, 20)?.toUpperCase();
      const createdAt = toDate(r.createdAt);
      const party = str(r.party, 120);
      const codeNo = Number(code?.match(/^(?:ENQ|CMP)-(\d+)$/)?.[1] ?? 0);
      if (codeNo > maxSeen[kind]) maxSeen[kind] = codeNo;
      if (!code || !/^(ENQ|CMP)-\d+$/.test(code)) {
        note(tab, `ID "${r.code ?? ''}" is not like ${isOrder ? 'ENQ-1001' : 'CMP-301'}`, r._row);
        continue;
      }
      if (!createdAt || !party) {
        note(tab, 'missing Created date or Party', r._row);
        continue;
      }
      if (existing.has(code)) {
        summary[tab].duplicates += 1;
        continue;
      }
      existing.add(code);

      const status = (isOrder ? ORDER_STATUS : CMP_STATUS)[keyOf(r.status)];
      if (!status) {
        note(tab, `unknown Status "${r.status ?? ''}"`, r._row);
        continue;
      }
      let step = num(r.currentStep);
      if (step == null || step < 0 || step >= steps.length || !Number.isInteger(step)) {
        note(tab, `Step No "${r.currentStep ?? ''}" is out of range`, r._row);
        continue;
      }

      const base = {
        code,
        createdAt,
        party,
        partyKey: normalizeParty(party),
        status,
        currentStep: step,
        stepStartedAt: toDate(r.stepStartedAt) ?? createdAt,
      };
      if (isOrder) {
        const item = str(r.item, 120);
        if (!item) {
          note(tab, 'missing Item', r._row);
          continue;
        }
        records.ORDER.push({
          ...base,
          item,
          packing: str(r.packing, 60),
          qty: num(r.qty),
          unit: str(r.unit, 10) ?? 'kg',
          source: str(r.source, 30),
          salesPerson: str(r.salesPerson, 60),
          invoiceNo: str(r.invoiceNo, 30)?.toUpperCase() ?? null,
          lostReason: status === 'LOST' ? (str(r.lostReason, 60) ?? 'Other') : null,
          lostRemark: status === 'LOST' ? str(r.lostRemark, 300) : null,
          lostAt: status === 'LOST' ? (toDate(r.lostAt) ?? base.stepStartedAt) : null,
        });
      } else {
        const invoiceNo = str(r.invoiceNo, 30)?.toUpperCase();
        const issue = str(r.issue, 60);
        if (!invoiceNo || !issue) {
          note(tab, 'missing Invoice No or Issue', r._row);
          continue;
        }
        records.COMPLAINT.push({
          ...base,
          invoiceNo,
          contact: str(r.contact, 80),
          item: str(r.item, 120),
          issue,
          description: str(r.description, 2000),
          priority: PRIORITY[keyOf(r.priority)] ?? 'AWAITING_MD',
        });
      }
    }
  }
  await readRecords('orders', 'ORDER');
  await readRecords('complaints', 'COMPLAINT');

  // ---------------- FMS_Log (only for records imported now) ----------------
  const newCodes = {
    ORDER: new Set(records.ORDER.map((o) => o.code)),
    COMPLAINT: new Set(records.COMPLAINT.map((c) => c.code)),
  };
  const logRows = [];
  if (sheets.log) {
    const { rows } = readSheet(sheets.log, COLS.log);
    summary.log.read = rows.length;
    for (const r of rows) {
      const k = keyOf(r.kind);
      const kind = k.startsWith('order') ? 'ORDER' : k.startsWith('complaint') ? 'COMPLAINT' : null;
      const code = str(r.recordCode, 20)?.toUpperCase();
      if (!kind || !code) {
        note('log', 'missing Type or Record ID', r._row);
        continue;
      }
      if (!newCodes[kind].has(code)) {
        summary.log.duplicates += 1;
        continue;
      } // its record was skipped / already there
      const steps = kind === 'ORDER' ? ORDER_STEPS : COMPLAINT_STEP_LIST;
      const stepNo = num(r.stepNo);
      const startedAt = toDate(r.startedAt);
      if (stepNo == null || !steps[stepNo] || !startedAt) {
        note('log', 'missing Step No or Started time', r._row);
        continue;
      }
      const st = steps[stepNo];
      const plannedHours = num(r.plannedHours) ?? st.hours;
      const doneAt = toDate(r.doneAt);
      logRows.push({
        kind,
        code,
        stepNo,
        stage: str(r.stage, 60) ?? st.stage,
        stepName: str(r.stepName, 80) ?? st.name,
        owner: str(r.owner, 40) ?? st.owner,
        plannedHours,
        startedAt,
        doneAt,
        doneByName: doneAt ? (str(r.doneByName, 80) ?? 'Unknown') : null,
        result: doneAt
          ? (RESULT[keyOf(r.result)] ?? resultFor(startedAt, plannedHours, doneAt))
          : null,
      });
    }
  }

  // Every record still in progress needs an open step log for its current step,
  // otherwise "Done" could not continue it. Add one where the sheet had none.
  let addedOpen = 0;
  for (const kind of ['ORDER', 'COMPLAINT']) {
    const steps = kind === 'ORDER' ? ORDER_STEPS : COMPLAINT_STEP_LIST;
    for (const rec of records[kind]) {
      if (rec.status !== (kind === 'ORDER' ? 'ACTIVE' : 'OPEN')) continue;
      const hasOpen = logRows.some(
        (l) => l.kind === kind && l.code === rec.code && l.stepNo === rec.currentStep && !l.doneAt
      );
      if (hasOpen) continue;
      const st = steps[rec.currentStep];
      const planned =
        kind === 'COMPLAINT' && rec.priority === 'CRITICAL' && st.critHours
          ? st.critHours
          : st.hours;
      logRows.push({
        kind,
        code: rec.code,
        stepNo: rec.currentStep,
        stage: st.stage,
        stepName: st.name,
        owner: st.owner,
        plannedHours: planned,
        startedAt: rec.stepStartedAt,
        doneAt: null,
        doneByName: null,
        result: null,
      });
      addedOpen += 1;
    }
  }

  summary.data.imported = txRows.length;
  summary.orders.imported = records.ORDER.length;
  summary.complaints.imported = records.COMPLAINT.length;
  summary.log.imported = logRows.length - addedOpen; // rows from the sheet (running steps added are counted separately)
  summary.log.addedOpenSteps = addedOpen;
  summary.dryRun = dryRun;
  if (dryRun) return summary;

  // ---------------- Save everything in one transaction ----------------
  await db.$transaction(
    async (tx) => {
      if (txRows.length) await tx.transaction.createMany({ data: txRows });
      const ids = { ORDER: new Map(), COMPLAINT: new Map() };
      for (const o of records.ORDER)
        ids.ORDER.set(o.code, (await tx.order.create({ data: o, select: { id: true } })).id);
      for (const c of records.COMPLAINT)
        ids.COMPLAINT.set(
          c.code,
          (await tx.complaint.create({ data: c, select: { id: true } })).id
        );
      if (logRows.length) {
        await tx.stepLog.createMany({
          data: logRows.map(({ code, ...l }) => ({ ...l, recordId: ids[l.kind].get(code) })),
        });
      }
      // Keep ENQ- / CMP- numbering after the highest imported number.
      for (const [name, kind, base] of [
        ['order', 'ORDER', 1000],
        ['complaint', 'COMPLAINT', 300],
      ]) {
        const maxNo = Math.max(base, maxSeen[kind]);
        const c = await tx.counter.findUnique({ where: { name } });
        if (!c) await tx.counter.create({ data: { name, value: maxNo } });
        else if (c.value < maxNo)
          await tx.counter.update({ where: { name }, data: { value: maxNo } });
      }
    },
    { timeout: 300_000, maxWait: 30_000 }
  );
  return summary;
}
