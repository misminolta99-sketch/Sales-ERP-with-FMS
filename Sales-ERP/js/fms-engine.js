// ============================================================
// fms-engine.js — FMS step configuration + step logic
//
// Order FMS: Enquiry -> Quotation -> PO Received -> Stock/Procurement
//            -> Packing & QC -> Dispatch -> Delivered
// Complaint FMS: Logged -> Acknowledge -> MD review -> Investigation
//            -> Resolution -> Customer confirmation & close
//
// In LIVE mode the step list comes from Code.gs (FMS_ORDER_STAGES /
// FMS_COMPLAINT_STEPS) so the Sheet backend is the single source of
// truth. The lists below are used in DEMO mode and as a fallback —
// if you change step names/owners/hours, change them in Code.gs too.
// ============================================================

export const H = 3600e3;

// [step name, owner, planned hours, special type]
//   type 'decision' = Won / Lost buttons instead of Done
//   type 'invoice'  = asks for the invoice no. when marked Done
export const ORDER_STAGES = [
  { name: 'Enquiry', steps: [['Log enquiry', 'Sales', 2], ['Requirement & feasibility', 'Sales', 24]] },
  { name: 'Quotation', steps: [['Prepare quotation', 'Sales', 24], ['Send quotation', 'Sales', 4], ['Follow-up & decision', 'Sales', 72, 'decision']] },
  { name: 'PO Received', steps: [['Receive PO', 'Sales', 24], ['Create sales order', 'Accounts', 4], ['Credit / payment check', 'Accounts', 8]] },
  { name: 'Stock / Procurement', steps: [['Stock check', 'Stores', 4], ['Purchase if short', 'Purchase', 72], ['Material ready', 'Stores', 24]] },
  { name: 'Packing & QC', steps: [['Packing & labelling', 'Stores', 8], ['QC check & COA', 'QC', 8]] },
  { name: 'Dispatch', steps: [['Client confirmation', 'CRM', 4], ['Invoice', 'Accounts', 4, 'invoice'], ['Transport arranged', 'Dispatch', 8], ['Loading & gate pass', 'Dispatch', 4], ['Docket + invoice to client', 'CRM', 4]] },
  { name: 'Delivered', steps: [['Delivery confirmation', 'CRM', 48]] },
];

// critHrs = planned hours when the MD marks the complaint critical
export const COMPLAINT_STEPS_DEFAULT = [
  { name: 'Complaint logged', owner: 'System', hrs: 0 },
  { name: 'Acknowledge customer', owner: 'CRM', hrs: 4 },
  { name: 'MD review: critical?', owner: 'MD', hrs: 8, type: 'decision' },
  { name: 'Investigation & action', owner: 'QC', hrs: 48, critHrs: 24 },
  { name: 'Resolution shared', owner: 'CRM', hrs: 24 },
  { name: 'Customer confirmation & close', owner: 'CRM', hrs: 48 },
];

export const LOST_REASONS = ['Price too high', 'Delivery time too long', 'Product not available', 'Went to competitor', 'No response from customer', 'Spec / grade mismatch', 'Credit terms not agreed', 'Other'];
export const ISSUES = ['Quality / purity issue', 'Quantity short', 'Packing damaged / leakage', 'Wrong product delivered', 'Late delivery', 'Documents (COA / invoice)', 'Other'];
export const SOURCES = ['Phone', 'WhatsApp', 'Email', 'Online', 'Visit'];
export const SALES_PEOPLE = ['PREM SIR', 'SHARAD SIR'];

export function flattenStages(stages) {
  const out = [];
  stages.forEach((s, si) => s.steps.forEach((st) => out.push({ no: out.length, stage: si, stageName: s.name, name: st[0], owner: st[1], hrs: st[2], type: st[3] || '' })));
  return out;
}

export const DEFAULT_CONFIG = {
  orderStages: ORDER_STAGES,
  complaintSteps: COMPLAINT_STEPS_DEFAULT,
  lostReasons: LOST_REASONS,
  issues: ISSUES,
  sources: SOURCES,
  salesPeople: SALES_PEOPLE,
};

/** Planned hours for a step of a record (complaints depend on priority). */
export function plannedHrs(kind, steps, stepNo, rec) {
  const st = steps[stepNo];
  if (!st) return 0;
  if (kind === 'complaint' && rec && rec.priority === 'Critical' && st.critHrs) return st.critHrs;
  return st.hrs;
}

/** On time / due soon / late for a running step. */
export function stepStatus(start, hrs, now = Date.now()) {
  const due = start + hrs * H;
  if (now > due) return { key: 'late', label: 'Late by ' + duration(now - due), due };
  if (due - now < hrs * H * 0.25) return { key: 'soon', label: 'Due in ' + duration(due - now), due };
  return { key: 'ok', label: 'On time', due };
}

export function duration(ms) {
  const h = Math.abs(ms) / H;
  if (h < 1) return Math.max(1, Math.round(h * 60)) + 'm';
  if (h < 24) return Math.round(h) + 'h';
  const d = Math.floor(h / 24), hh = Math.round(h % 24);
  return d + 'd' + (hh ? ' ' + hh + 'h' : '');
}

export function fmtTime(t) {
  if (!t) return '—';
  const d = new Date(t);
  return d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' }) + ', ' + d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}

export function toMs(v) {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') return v;
  const t = Date.parse(v);
  return isNaN(t) ? null : t;
}

export function currentLog(rec) {
  return rec.log[rec.log.length - 1];
}

/**
 * Complete the current step and start the next one.
 * Mirrors fmsAdvance_() in Code.gs (used in demo mode only).
 */
export function advance(rec, kind, steps, by, now = Date.now()) {
  const cur = currentLog(rec);
  cur.done = now;
  cur.by = by;
  cur.result = now <= cur.start + cur.planned * H ? 'On time' : 'Late';
  const next = cur.step + 1;
  if (next < steps.length) {
    rec.step = next;
    rec.log.push({ step: next, start: now, done: null, by: '', planned: plannedHrs(kind, steps, next, rec), result: '' });
  } else {
    rec.status = kind === 'order' ? 'Completed' : 'Closed';
  }
  return rec;
}

/** Share of completed steps that were done within planned time. */
export function onTimeRate(records) {
  let done = 0, ok = 0;
  records.forEach((r) => r.log.forEach((l) => { if (l.done && l.planned) { done++; if (l.result === 'On time') ok++; } }));
  return { done, ok, pct: done ? Math.round((ok / done) * 100) : 0 };
}
