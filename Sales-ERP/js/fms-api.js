// ============================================================
// fms-api.js — data layer for the FMS pages
//
// Same two modes as api.js:
//   LIVE — API_URL (in api.js) is set: every call goes to Code.gs,
//          which reads/writes the FMS_Orders, FMS_Complaints and
//          FMS_Log tabs and stamps the time on the server.
//   DEMO — API_URL is empty: a localStorage store seeded below.
//
// Records returned to the pages look like:
//   { id, created, status, step, ...fields, log: [{ step, start, done, by, planned, result }] }
// ============================================================

import { API_URL, DEMO_MODE, handleSessionError } from './api.js';
import { DEFAULT_CONFIG, flattenStages, plannedHrs, advance, toMs, H } from './fms-engine.js';

const STORE_KEY = 'erp_fms_v1';

async function callGAS(action, payload = {}) {
  const res = await fetch(API_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, token: sessionStorage.getItem('erp_token') || '', ...payload }),
  });
  if (!res.ok) throw new Error(`API error ${res.status}`);
  const json = await res.json();
  if (json.error) { if (action !== 'fmsAddComplaint') handleSessionError(json.error); throw new Error(json.error); }
  return json.data;
}

function delay(ms = 180) { return new Promise((r) => setTimeout(r, ms)); }

// ---------- normalise server data (dates arrive as ISO strings) ----------
function normalise(rec) {
  rec.created = toMs(rec.created);
  if (rec.lostAt) rec.lostAt = toMs(rec.lostAt);
  rec.log = (rec.log || []).map((l) => ({ ...l, step: Number(l.step), planned: Number(l.planned) || 0, start: toMs(l.start), done: toMs(l.done) }))
    .sort((a, b) => a.step - b.step);
  rec.step = Number(rec.step);
  return rec;
}

// ============================================================
// Public API
// ============================================================

/** Everything the FMS pages need: config + orders + complaints. */
export async function fmsLoad() {
  if (!DEMO_MODE) {
    const d = await callGAS('fmsGetAll');
    const config = { ...DEFAULT_CONFIG, ...(d.config || {}) };
    return withSteps({ config, orders: d.orders.map(normalise), complaints: d.complaints.map(normalise) });
  }
  await delay();
  const s = loadStore();
  return withSteps({ config: DEFAULT_CONFIG, orders: s.orders, complaints: s.complaints });
}

function withSteps(data) {
  data.orderSteps = flattenStages(data.config.orderStages);
  data.complaintSteps = data.config.complaintSteps;
  return data;
}

/** New enquiry — starts at step 0 ("Log enquiry"), which is closed immediately. */
export async function fmsAddEnquiry(row, by) {
  if (!DEMO_MODE) return normalise(await callGAS('fmsAddEnquiry', { row, by }));
  await delay(120);
  const s = loadStore();
  const steps = flattenStages(DEFAULT_CONFIG.orderStages);
  const now = Date.now();
  const rec = { id: 'ENQ-' + s.nextO++, created: now, status: 'Active', step: 0, invoice: '', ...row,
    log: [{ step: 0, start: now, done: null, by: '', planned: steps[0].hrs, result: '' }] };
  advance(rec, 'order', steps, by, now);
  s.orders.push(rec); saveStore(s);
  return rec;
}

/** Mark the current step Done. extra = { invoice } on the Invoice step. */
export async function fmsDone(kind, id, by, extra = {}) {
  if (!DEMO_MODE) return normalise(await callGAS('fmsDone', { kind, id, by, extra }));
  await delay(100);
  const s = loadStore();
  const rec = find(s, kind, id);
  if (extra.invoice) rec.invoice = extra.invoice;
  advance(rec, kind, stepsFor(kind), by);
  saveStore(s);
  return rec;
}

/**
 * Decision steps.
 *  order:     decision 'won' | 'lost' (extra = { reason, remark })
 *  complaint: decision 'critical' | 'normal'
 */
export async function fmsDecide(kind, id, by, decision, extra = {}) {
  if (!DEMO_MODE) return normalise(await callGAS('fmsDecide', { kind, id, by, decision, extra }));
  await delay(100);
  const s = loadStore();
  const rec = find(s, kind, id);
  const now = Date.now();
  if (kind === 'order' && decision === 'lost') {
    const cur = rec.log[rec.log.length - 1];
    cur.done = now; cur.by = by; cur.result = now <= cur.start + cur.planned * H ? 'On time' : 'Late';
    rec.status = 'Lost'; rec.lostReason = extra.reason || 'Other'; rec.lostRemark = extra.remark || ''; rec.lostAt = now;
  } else {
    if (kind === 'complaint') rec.priority = decision === 'critical' ? 'Critical' : 'Normal';
    advance(rec, kind, stepsFor(kind), by, now);
  }
  saveStore(s);
  return rec;
}

/** Public complaint form (QR on invoice). No login needed. */
export async function fmsAddComplaint(row) {
  if (!DEMO_MODE) return callGAS('fmsAddComplaint', { row });
  await delay(250);
  const s = loadStore();
  const now = Date.now();
  const steps = DEFAULT_CONFIG.complaintSteps;
  const rec = { id: 'CMP-' + s.nextC++, created: now, status: 'Open', step: 0, priority: 'Awaiting MD', ...row,
    log: [{ step: 0, start: now, done: null, by: '', planned: 0, result: '' }] };
  advance(rec, 'complaint', steps, 'Customer (QR form)', now);
  s.complaints.push(rec); saveStore(s);
  return { id: rec.id };
}

export function fmsResetDemo() { localStorage.removeItem(STORE_KEY); }

// ============================================================
// DEMO store
// ============================================================
function stepsFor(kind) { return kind === 'order' ? flattenStages(DEFAULT_CONFIG.orderStages) : DEFAULT_CONFIG.complaintSteps; }
function find(s, kind, id) {
  const rec = (kind === 'order' ? s.orders : s.complaints).find((r) => r.id === id);
  if (!rec) throw new Error('Record not found: ' + id);
  return rec;
}
function loadStore() {
  try { const raw = localStorage.getItem(STORE_KEY); if (raw) return JSON.parse(raw); } catch { /* fall through */ }
  const s = seed(); saveStore(s); return s;
}
function saveStore(s) { try { localStorage.setItem(STORE_KEY, JSON.stringify(s)); } catch { /* storage full / blocked */ } }

function seed() {
  const now = Date.now();
  let x = 42; const rnd = () => { x = (x * 16807) % 2147483647; return (x - 1) / 2147483646; };
  const steps = flattenStages(DEFAULT_CONFIG.orderStages);
  const parties = ['PRIME SURFACE COATINGS', 'MARK INK & PAINTS', 'PENGUIN PAINT', 'TEXSOL CHEMICAL(I) LLP', 'APPL INDUSTRIES LIMITED', 'KEDIA SILK MILLS (P) LTD', 'NAVIGOLD PAINTS CORPORATION', 'C4 INDIA', 'POLYBLEND COLOUR CONCENTRATE LLP', 'SUNSHINE PRINTING INKS', 'AMRUT COATINGS', 'CHEMPROOF CHEMICALS', 'NIPPON PAINTS(INDIA)PVT LTD', 'RSA INDUSTRIES PVT LTD', 'AUTOCAR COLOURS & COATIGS', 'SILVER LINE PAINTS PRIVATE LIMITED', 'PRAHARSH INFRA', 'EFFCO FINISHES & TCHNOLOGIES PVT. LTD', 'NIKKA RAM & SONS', 'DORF-KETAL CHEMICALS INDIA LIMITED', 'FUJIFILM SERICOL INDIA PRIVATE LIMITED', 'MAHARANI INNOVATIVE PAINTS PVT LTD', 'PRIME LAYER SOLUTION'];
  const items = ['TOLUENE', 'MIX-XYLENE', 'TITANIUM DI-OXIDE R2195', 'BUTYL CELLOSOLVE ACETATE', 'ETHYL ACETATE', 'ORTHO-XYLENE', 'HARDLEN CY 9122 P', 'LIGHT STABILIZER 292', 'PEG 400', 'UV 944', 'METHYL METHA ACRYLATE', 'NP 9.5', 'P.G.M.M.E ACETATE'];
  const packs = [['1 X 200 KGS', 200], ['2 X 180 KGS', 360], ['10 X 25 KGS', 250], ['4 X 172 KGS', 688], ['40 X 25 KGS', 1000], ['5 X 20 KGS', 100]];
  const mk = (n, party, item, created, log, status) => {
    const p = packs[Math.floor(rnd() * packs.length)];
    return { id: 'ENQ-' + n, created, customer: party, product: item, packing: p[0], qty: p[1], unit: 'kg',
      source: DEFAULT_CONFIG.sources[Math.floor(rnd() * 4)], salesPerson: SALES(rnd), invoice: '', status, step: log[log.length - 1].step, log };
  };
  const build = (lastStep, endTime, openFactor) => {
    const log = []; let t = endTime;
    if (openFactor !== null) { t = endTime - steps[lastStep].hrs * openFactor * H; log.unshift({ step: lastStep, start: t, done: null, by: '', planned: steps[lastStep].hrs, result: '' }); }
    for (let k = openFactor !== null ? lastStep - 1 : lastStep; k >= 0; k--) {
      const plan = steps[k].hrs; const dur = plan * (0.4 + rnd() * 1.1) * H; const done = t; t = done - dur;
      log.unshift({ step: k, start: t, done, by: steps[k].owner === 'Sales' ? 'Sales team' : steps[k].owner + ' team', planned: plan, result: dur <= plan * H ? 'On time' : 'Late' });
    }
    return { log, created: t };
  };
  const orders = [];
  const plan = [[1, 1.6], [1, .5], [2, .3], [3, .8], [4, 1.4], [4, .6], [5, .7], [6, 1.3], [7, .2], [8, 2.1], [9, .5], [10, .9], [11, 1.5], [12, .4], [13, .6], [14, 1.8], [15, .3], [16, .9], [17, .5], [18, .7]];
  plan.forEach(([st, f], i) => { const b = build(st, now, f); orders.push(mk(1001 + i, parties[i], items[i % items.length], b.created, b.log, 'Active')); });
  for (let i = 0; i < 3; i++) { const b = build(steps.length - 1, now - (20 + i * 30) * H, null); const o = mk(980 + i, parties[20 + i], items[(i + 3) % items.length], b.created, b.log, 'Completed'); orders.push(o); }
  // invoice numbers for anything past the Invoice step
  const invStep = steps.findIndex((s) => s.type === 'invoice');
  let inv = 1050; orders.forEach((o) => { if (o.status === 'Completed' || o.step > invStep) o.invoice = 'MG' + String(inv++).padStart(4, '0'); });
  // lost enquiries
  const lost = [['MARK INK & PAINTS', 'TOLUENE', 'Price too high', 'Competitor quoted ₹4/kg less'], ['PENGUIN PAINT', 'ETHYL ACETATE', 'Delivery time too long', 'Needed within 2 days'], ['C4 INDIA', 'MIX-XYLENE', 'Price too high', 'Asked for lower rate + 30 days credit'], ['KEDIA SILK MILLS (P) LTD', 'NITRO BENZENE', 'Product not available', 'Not in our range'], ['AMRUT COATINGS', 'PEG 400', 'No response from customer', '3 follow-ups, no reply'], ['CHEMPROOF CHEMICALS', 'ORTHO-XYLENE', 'Went to competitor', 'Existing supplier matched price'], ['PRAHARSH INFRA', 'TITANIUM DI-OXIDE R2195', 'Price too high', '']];
  const decisionStep = steps.findIndex((s) => s.type === 'decision');
  lost.forEach((l, i) => {
    const at = i === 3 ? 1 : decisionStep; const end = now - (30 + i * 40) * H; const b = build(at, end, null);
    const o = mk(950 + i, l[0], l[1], b.created, b.log, 'Lost'); o.lostReason = l[2]; o.lostRemark = l[3]; o.lostAt = end; orders.push(o);
  });
  // complaints
  const cs = DEFAULT_CONFIG.complaintSteps;
  const withInv = orders.filter((o) => o.invoice);
  const cplan = [[1, .5, 'Awaiting MD', 'Packing damaged / leakage', '2 drums leaking on arrival'], [2, 1.4, 'Awaiting MD', 'Quality / purity issue', 'Purity lower than COA'], [3, .6, 'Critical', 'Wrong product delivered', 'Received Toluene instead of Mix-Xylene'], [4, .3, 'Normal', 'Documents (COA / invoice)', 'COA not received with material'], [6, 0, 'Normal', 'Quantity short', '1 drum short']];
  const complaints = cplan.map(([st, f, pr, issue, desc], i) => {
    const o = withInv[i % withInv.length]; const closed = st >= cs.length; const rec = { priority: pr };
    const log = []; let t = closed ? now - 30 * H : now - plannedHrs('complaint', cs, st, rec) * f * H;
    if (!closed) log.unshift({ step: st, start: t, done: null, by: '', planned: plannedHrs('complaint', cs, st, rec), result: '' });
    for (let k = (closed ? cs.length - 1 : st - 1); k >= 0; k--) {
      const plan = plannedHrs('complaint', cs, k, rec); const dur = plan * (0.4 + rnd() * 0.9) * H; const done = t; t = done - dur;
      log.unshift({ step: k, start: t, done, by: k === 0 ? 'Customer (QR form)' : cs[k].owner === 'MD' ? 'Hemang Doshi' : cs[k].owner + ' team', planned: plan, result: !plan || dur <= plan * H ? 'On time' : 'Late' });
    }
    return { id: 'CMP-' + (201 + i), created: t, invoice: o.invoice, customer: o.customer, product: o.product, contact: '', issue, description: desc, priority: pr, status: closed ? 'Closed' : 'Open', step: closed ? cs.length - 1 : st, log };
  });
  return { orders, complaints, nextO: 1100, nextC: 301 };
}
function SALES(rnd) { return SALES_LIST[Math.floor(rnd() * SALES_LIST.length)]; }
const SALES_LIST = DEFAULT_CONFIG.salesPeople;
