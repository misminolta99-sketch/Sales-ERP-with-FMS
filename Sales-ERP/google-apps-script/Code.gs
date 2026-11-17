/**
 * Sales Dispatch Management ERP — Google Apps Script backend
 * ------------------------------------------------------------
 * Deploy: Extensions > Apps Script > paste this file > Deploy >
 * New deployment > type "Web app" > Execute as "Me" > Who has
 * access "Anyone" > Deploy. Copy the /exec URL into js/api.js
 * (API_URL constant).
 *
 * Sheet requirements: a sheet named "Data" with header row:
 * ID | Date | Invoice No | Selling Party | Transport | Item Name |
 * Packing | Quantity | Purchased Party | Warehouse | Purchase Price |
 * Selling Price | Sales Person | Status | Remarks
 *
 * (If your sheet has no ID column yet, add one — it's used as the
 * stable row identifier for edit/delete instead of row position.)
 *
 * LOGIN: before going live, open this file in the Apps Script editor,
 * edit setupUsers() (further down) and run it once to create users.
 */

const SHEET_NAME = 'Data';
const HEADERS = ['ID','Date','Invoice No','Selling Party','Transport','Item Name','Packing','Quantity','Purchased Party','Warehouse','Purchase Price','Selling Price','Sales Person','Status','Remarks'];

// Map friendly JS keys <-> sheet header labels
const FIELD_MAP = {
  id: 'ID', date: 'Date', invoice: 'Invoice No', sellingParty: 'Selling Party', transport: 'Transport',
  item: 'Item Name', packing: 'Packing', qty: 'Quantity', purchasedParty: 'Purchased Party', warehouse: 'Warehouse',
  purchase: 'Purchase Price', selling: 'Selling Price', salesPerson: 'Sales Person', status: 'Status', remarks: 'Remarks',
};

function getSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sheet = ss.getSheetByName(SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    sheet.appendRow(HEADERS);
  }
  return sheet;
}

function readAllRows_() {
  const sheet = getSheet_();
  const values = sheet.getDataRange().getValues();
  const headers = values[0];
  return values.slice(1).filter((row) => row.some((c) => c !== '')).map((row, i) => {
    const obj = { _rowIndex: i + 2 }; // +2: header row + 1-index
    headers.forEach((h, idx) => {
      const key = Object.keys(FIELD_MAP).find((k) => FIELD_MAP[k] === h) || h;
      obj[key] = row[idx];
    });
    if (!obj.id) obj.id = 'r' + obj._rowIndex; // fallback stable-ish id
    return obj;
  });
}

function writeRow_(sheet, rowIndex, data) {
  const headers = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  const rowValues = headers.map((h) => {
    const key = Object.keys(FIELD_MAP).find((k) => FIELD_MAP[k] === h);
    return data[key] ?? '';
  });
  sheet.getRange(rowIndex, 1, 1, rowValues.length).setValues([rowValues]);
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doGet(e) {
  // Data is only served through doPost with a valid login token.
  return jsonOut_({ ok: true, app: 'Sales Dispatch ERP API' });
}

/* ------------------------------------------------------------------
 * Who can call what. Actions not listed here need any logged-in user.
 * PUBLIC actions need no login (login itself + the QR complaint form).
 * ------------------------------------------------------------------ */
const PUBLIC_ACTIONS = ['login', 'fmsAddComplaint'];
const ROLE_PERMS = {
  Admin:  { insert: true,  edit: true,  delete: true,  md: true },
  Sales:  { insert: true,  edit: true,  delete: false, md: false },
  Viewer: { insert: false, edit: false, delete: false, md: false },
};
const ACTION_PERM = {
  insertData: 'insert', updateData: 'edit', bulkUpdate: 'edit', deleteData: 'delete', bulkDelete: 'delete',
  fmsAddEnquiry: 'insert', fmsDone: 'edit', fmsDecide: 'edit',
};

function doPost(e) {
  try {
    const body = JSON.parse(e.postData.contents);
    const action = body.action;
    let user = null;
    if (PUBLIC_ACTIONS.indexOf(action) < 0) {
      user = sessionUser_(body.token);
      const need = ACTION_PERM[action];
      if (need && !(ROLE_PERMS[user.role] || {})[need]) throw new Error('Your role (' + user.role + ') is not allowed to do this');
      // MD review on complaints is Admin-only
      if (action === 'fmsDecide' && body.kind === 'complaint' && !(ROLE_PERMS[user.role] || {}).md) throw new Error('Only the MD (Admin) can decide complaint priority');
    }
    const by = user ? user.name : '';
    let result;
    switch (action) {
      case 'login': result = login_(body.username, body.password); break;
      case 'logout': CacheService.getScriptCache().remove('tok_' + body.token); result = true; break;
      case 'getData': result = readAllRows_(); break;
      case 'insertData': result = insertData_(body.row); break;
      case 'updateData': result = updateData_(body.id, body.row); break;
      case 'deleteData': result = deleteData_(body.id); break;
      case 'bulkDelete': result = (body.ids || []).map(deleteData_); break;
      case 'bulkUpdate': result = (body.ids || []).map((id) => updateData_(id, body.row)); break;
      case 'searchData': result = searchData_(body.query); break;
      case 'filterData': result = filterData_(body.filters); break;
      case 'getDashboard': result = getDashboard_(); break;
      case 'exportData': result = readAllRows_(); break;
      // ---- FMS (Order FMS, Lost Enquiries, Complaints) ----
      // "by" always comes from the logged-in user, never from the browser
      case 'fmsGetAll': result = fmsGetAll_(); break;
      case 'fmsAddEnquiry': result = fmsWithLock_(() => fmsAddEnquiry_(body.row, by)); break;
      case 'fmsDone': result = fmsWithLock_(() => fmsDone_(body.kind, body.id, by, body.extra || {})); break;
      case 'fmsDecide': result = fmsWithLock_(() => fmsDecide_(body.kind, body.id, by, body.decision, body.extra || {})); break;
      case 'fmsAddComplaint': result = fmsWithLock_(() => fmsAddComplaint_(body.row)); break; // public QR form
      default: throw new Error('Unknown action: ' + action);
    }
    return jsonOut_({ data: result });
  } catch (err) {
    return jsonOut_({ error: err.message });
  }
}

/* ==================================================================
 * LOGIN — real password check against a "Users" tab
 * ------------------------------------------------------------------
 * Users tab columns: Username | Name | Role | Password Hash | Salt | Active
 * Never type passwords into the sheet. Add users from the Apps Script
 * editor instead: edit and run setupUsers() below once (then delete
 * the passwords from the code). Role must be Admin, Sales or Viewer.
 * Sessions last 6 hours, then the user has to log in again.
 * ================================================================== */
const USERS_SHEET = 'User_data';
const SESSION_SECONDS = 6 * 60 * 60;

function setupUsers() {
  addUser('hemang', 'Hemang Doshi', 'Admin',  'StrongPass#1');
  addUser('Avsar',   'Avsar Doshi',     'Sales',  'StrongPass#2');
  addUser('Ramesh', 'Ramesh Sir',   'Sales',  'StrongPass#3');
  addUser('accounts','Accounts',    'Viewer', 'StrongPass#4');
}

/** Adds a user, or resets the password/role if the username exists. */
function addUser(username, name, role, password) {
  if (!ROLE_PERMS[role]) throw new Error('Role must be Admin, Sales or Viewer');
  if (!password || String(password).length < 8) throw new Error('Password must be at least 8 characters');
  const sh = usersSheet_();
  const salt = Utilities.getUuid();
  const row = [String(username).trim().toLowerCase(), name, role, hash_(password, salt), salt, true];
  const vals = sh.getDataRange().getValues();
  for (let i = 1; i < vals.length; i++) {
    if (String(vals[i][0]).toLowerCase() === row[0]) { sh.getRange(i + 1, 1, 1, 6).setValues([row]); return 'updated ' + row[0]; }
  }
  sh.appendRow(row);
  return 'added ' + row[0];
}

function usersSheet_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(USERS_SHEET);
  if (!sh) { sh = ss.insertSheet(USERS_SHEET); sh.appendRow(['Username', 'Name', 'Role', 'Password Hash', 'Salt', 'Active']); sh.setFrozenRows(1); }
  return sh;
}

function hash_(password, salt) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, salt + '|' + password, Utilities.Charset.UTF_8);
  return bytes.map((b) => ('0' + (b & 0xff).toString(16)).slice(-2)).join('');
}

function login_(username, password) {
  const u = String(username || '').trim().toLowerCase();
  const cache = CacheService.getScriptCache();
  const failKey = 'fail_' + u;
  const fails = Number(cache.get(failKey) || 0);
  if (fails >= 5) throw new Error('Too many wrong attempts. Try again in 15 minutes.');
  const vals = usersSheet_().getDataRange().getValues().slice(1);
  const row = vals.find((r) => String(r[0]).toLowerCase() === u && r[5] !== false && String(r[5]).toUpperCase() !== 'FALSE');
  if (!row || hash_(String(password || ''), row[4]) !== row[3]) {
    cache.put(failKey, String(fails + 1), 900);
    throw new Error('Wrong username or password');
  }
  cache.remove(failKey);
  const user = { username: row[0], name: row[1], role: row[2] };
  const token = Utilities.getUuid();
  cache.put('tok_' + token, JSON.stringify(user), SESSION_SECONDS);
  return Object.assign({ token: token }, user);
}

function sessionUser_(token) {
  const raw = token ? CacheService.getScriptCache().get('tok_' + token) : null;
  if (!raw) throw new Error('SESSION_EXPIRED');
  return JSON.parse(raw);
}

function insertData_(row) {
  const sheet = getSheet_();
  const rows = readAllRows_();
  const dup = rows.find((r) => String(r.invoice).toLowerCase() === String(row.invoice).toLowerCase() && String(r.item).toLowerCase() === String(row.item).toLowerCase());
  if (dup) throw new Error('Duplicate invoice + item combination already exists');
  const id = Utilities.getUuid();
  const nextRow = sheet.getLastRow() + 1;
  writeRow_(sheet, nextRow, { ...row, id });
  return { ...row, id };
}

function updateData_(id, patch) {
  const rows = readAllRows_();
  const target = rows.find((r) => r.id === id);
  if (!target) throw new Error('Row not found: ' + id);
  const sheet = getSheet_();
  const merged = { ...target, ...patch };
  writeRow_(sheet, target._rowIndex, merged);
  return merged;
}

function deleteData_(id) {
  const rows = readAllRows_();
  const target = rows.find((r) => r.id === id);
  if (!target) throw new Error('Row not found: ' + id);
  getSheet_().deleteRow(target._rowIndex);
  return { id };
}

function searchData_(query) {
  const q = String(query || '').toLowerCase();
  return readAllRows_().filter((r) => Object.values(r).some((v) => String(v).toLowerCase().includes(q)));
}

function filterData_(filters) {
  let rows = readAllRows_();
  if (!filters) return rows;
  Object.keys(filters).forEach((key) => {
    const val = filters[key];
    if (val === undefined || val === '' || (Array.isArray(val) && !val.length)) return;
    rows = rows.filter((r) => Array.isArray(val) ? val.includes(r[key]) : String(r[key]) === String(val));
  });
  return rows;
}

function getDashboard_() {
  const rows = readAllRows_();
  const totalInvoices = new Set(rows.map((r) => r.invoice)).size;
  const totalQty = rows.reduce((s, r) => s + (Number(r.qty) || 0), 0);
  const pending = rows.filter((r) => r.status === 'Pending').length;
  const delivered = rows.filter((r) => r.status === 'Delivered').length;
  return { totalInvoices, totalQty, pending, delivered, count: rows.length };
}


/* ==================================================================
 * FMS — Order FMS (Enquiry -> Delivered), Lost Enquiries, Complaints
 * ------------------------------------------------------------------
 * Three tabs are created automatically on first use:
 *   FMS_Orders      one row per enquiry/order (current step, status)
 *   FMS_Complaints  one row per complaint
 *   FMS_Log         one row per step: owner, planned hrs, started,
 *                   done, done by, On time / Late  (the full history)
 * Time stamps are taken on the server, so nobody can back-date a step.
 *
 * To change steps, owners or planned hours, edit the lists below and
 * re-deploy (Deploy > Manage deployments > Edit > New version).
 * The web app reads them from here, so you only change them once.
 * ================================================================== */

// [step name, owner, planned hours, type]   type: 'decision' = Won/Lost, 'invoice' = asks invoice no.
const FMS_ORDER_STAGES = [
  { name: 'Enquiry', steps: [['Log enquiry', 'Sales', 2], ['Requirement & feasibility', 'Sales', 24]] },
  { name: 'Quotation', steps: [['Prepare quotation', 'Sales', 24], ['Send quotation', 'Sales', 4], ['Follow-up & decision', 'Sales', 72, 'decision']] },
  { name: 'PO Received', steps: [['Receive PO', 'Sales', 24], ['Create sales order', 'Accounts', 4], ['Credit / payment check', 'Accounts', 8]] },
  { name: 'Stock / Procurement', steps: [['Stock check', 'Stores', 4], ['Purchase if short', 'Purchase', 72], ['Material ready', 'Stores', 24]] },
  { name: 'Packing & QC', steps: [['Packing & labelling', 'Stores', 8], ['QC check & COA', 'QC', 8]] },
  { name: 'Dispatch', steps: [['Client confirmation', 'CRM', 4], ['Invoice', 'Accounts', 4, 'invoice'], ['Transport arranged', 'Dispatch', 8], ['Loading & gate pass', 'Dispatch', 4], ['Docket + invoice to client', 'CRM', 4]] },
  { name: 'Delivered', steps: [['Delivery confirmation', 'CRM', 48]] },
];
// critHrs = planned hours when MD marks the complaint Critical
const FMS_COMPLAINT_STEPS = [
  { name: 'Complaint logged', owner: 'System', hrs: 0 },
  { name: 'Acknowledge customer', owner: 'CRM', hrs: 4 },
  { name: 'MD review: critical?', owner: 'MD', hrs: 8, type: 'decision' },
  { name: 'Investigation & action', owner: 'QC', hrs: 48, critHrs: 24 },
  { name: 'Resolution shared', owner: 'CRM', hrs: 24 },
  { name: 'Customer confirmation & close', owner: 'CRM', hrs: 48 },
];
const FMS_LISTS = {
  lostReasons: ['Price too high', 'Delivery time too long', 'Product not available', 'Went to competitor', 'No response from customer', 'Spec / grade mismatch', 'Credit terms not agreed', 'Other'],
  issues: ['Quality / purity issue', 'Quantity short', 'Packing damaged / leakage', 'Wrong product delivered', 'Late delivery', 'Documents (COA / invoice)', 'Other'],
  sources: ['Phone', 'WhatsApp', 'Email', 'Online', 'Visit'],
  salesPeople: ['PREM SIR', 'SHARAD SIR'],
};

const FMS_T = {
  order: {
    sheet: 'FMS_Orders', prefix: 'ENQ-', start: 1001,
    headers: ['ID', 'Created', 'Party', 'Item', 'Packing', 'Quantity', 'Unit', 'Source', 'Sales Person', 'Invoice No', 'Status', 'Step No', 'Current Step', 'Owner', 'Step Started', 'Lost Reason', 'Lost Remark', 'Lost At'],
    keys: ['id', 'created', 'customer', 'product', 'packing', 'qty', 'unit', 'source', 'salesPerson', 'invoice', 'status', 'step', 'stepName', 'owner', 'stepStart', 'lostReason', 'lostRemark', 'lostAt'],
  },
  complaint: {
    sheet: 'FMS_Complaints', prefix: 'CMP-', start: 301,
    headers: ['ID', 'Created', 'Invoice No', 'Party', 'Contact', 'Item', 'Issue', 'Description', 'Priority', 'Status', 'Step No', 'Current Step', 'Owner', 'Step Started'],
    keys: ['id', 'created', 'invoice', 'customer', 'contact', 'product', 'issue', 'description', 'priority', 'status', 'step', 'stepName', 'owner', 'stepStart'],
  },
  log: {
    sheet: 'FMS_Log',
    headers: ['Type', 'Record ID', 'Step No', 'Stage', 'Step', 'Owner', 'Planned Hrs', 'Started', 'Done', 'Done By', 'Result'],
    keys: ['kind', 'recId', 'step', 'stage', 'stepName', 'owner', 'planned', 'start', 'done', 'by', 'result'],
  },
};
const FMS_DATE_KEYS = ['created', 'stepStart', 'lostAt', 'start', 'done'];

function fmsWithLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try { return fn(); } finally { lock.releaseLock(); }
}

function fmsSheet_(t) {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(t.sheet);
  if (!sh) {
    sh = ss.insertSheet(t.sheet);
    sh.appendRow(t.headers);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, t.headers.length).setFontWeight('bold').setBackground('#1E3A8A').setFontColor('#ffffff');
    t.keys.forEach((k, i) => { if (FMS_DATE_KEYS.indexOf(k) >= 0) sh.getRange(2, i + 1, sh.getMaxRows() - 1, 1).setNumberFormat('dd-mm-yyyy hh:mm'); });
  }
  return sh;
}

function fmsRead_(t) {
  const values = fmsSheet_(t).getDataRange().getValues();
  return values.slice(1).map((row, i) => {
    const o = { _row: i + 2 };
    t.keys.forEach((k, j) => { o[k] = row[j]; });
    return o;
  }).filter((o) => o[t.keys[0]] !== '');
}

function fmsWrite_(t, rec) {
  const sh = fmsSheet_(t);
  const vals = t.keys.map((k) => (rec[k] === undefined || rec[k] === null ? '' : rec[k]));
  if (rec._row) sh.getRange(rec._row, 1, 1, vals.length).setValues([vals]);
  else { sh.appendRow(vals); rec._row = sh.getLastRow(); }
}

function fmsSteps_(kind) {
  if (kind === 'complaint') return FMS_COMPLAINT_STEPS;
  const out = [];
  FMS_ORDER_STAGES.forEach((s) => s.steps.forEach((st) => out.push({ stage: s.name, name: st[0], owner: st[1], hrs: st[2], type: st[3] || '' })));
  return out;
}

function fmsPlanned_(kind, stepNo, rec) {
  const st = fmsSteps_(kind)[stepNo];
  if (kind === 'complaint' && rec.priority === 'Critical' && st.critHrs) return st.critHrs;
  return st.hrs;
}

function fmsNextId_(t) {
  let max = t.start - 1;
  fmsRead_(t).forEach((r) => { const m = String(r.id).match(/(\d+)$/); if (m) max = Math.max(max, Number(m[1])); });
  return t.prefix + (max + 1);
}

function fmsClean_(v, max) { return String(v === undefined || v === null ? '' : v).trim().slice(0, max || 200); }

function fmsStartStep_(kind, rec, stepNo, now) {
  const st = fmsSteps_(kind)[stepNo];
  rec.step = stepNo; rec.stepName = st.name; rec.owner = st.owner; rec.stepStart = now;
  fmsWrite_(FMS_T.log, { kind: kind, recId: rec.id, step: stepNo, stage: st.stage || '', stepName: st.name, owner: st.owner, planned: fmsPlanned_(kind, stepNo, rec), start: now, done: '', by: '', result: '' });
}

function fmsCloseStep_(kind, rec, by, now) {
  const log = fmsRead_(FMS_T.log).filter((l) => l.kind === kind && l.recId === rec.id && Number(l.step) === Number(rec.step) && !l.done).pop();
  if (!log) throw new Error('No open step found for ' + rec.id);
  const due = new Date(log.start).getTime() + Number(log.planned) * 3600e3;
  log.done = now; log.by = fmsClean_(by, 80) || 'Unknown'; log.result = now.getTime() <= due ? 'On time' : 'Late';
  fmsWrite_(FMS_T.log, log);
}

function fmsAdvance_(kind, rec, by, now) {
  fmsCloseStep_(kind, rec, by, now);
  const next = Number(rec.step) + 1;
  if (next < fmsSteps_(kind).length) fmsStartStep_(kind, rec, next, now);
  else { rec.status = kind === 'order' ? 'Completed' : 'Closed'; rec.stepName = ''; rec.owner = ''; }
}

function fmsFind_(kind, id) {
  const rec = fmsRead_(FMS_T[kind]).find((r) => r.id === id);
  if (!rec) throw new Error('Record not found: ' + id);
  const open = kind === 'order' ? 'Active' : 'Open';
  if (rec.status !== open) throw new Error(id + ' is already ' + rec.status);
  return rec;
}

function fmsWithLog_(kind, rec) {
  const out = Object.assign({}, rec);
  delete out._row;
  out.log = fmsRead_(FMS_T.log).filter((l) => l.kind === kind && l.recId === rec.id)
    .map((l) => ({ step: l.step, start: l.start, done: l.done, by: l.by, planned: l.planned, result: l.result }));
  return out;
}

function fmsGetAll_() {
  const logs = {};
  fmsRead_(FMS_T.log).forEach((l) => {
    const k = l.kind + '|' + l.recId;
    (logs[k] = logs[k] || []).push({ step: l.step, start: l.start, done: l.done, by: l.by, planned: l.planned, result: l.result });
  });
  const attach = (kind) => fmsRead_(FMS_T[kind]).map((r) => { delete r._row; r.log = logs[kind + '|' + r.id] || []; return r; });
  return {
    config: Object.assign({ orderStages: FMS_ORDER_STAGES, complaintSteps: FMS_COMPLAINT_STEPS }, FMS_LISTS),
    orders: attach('order'),
    complaints: attach('complaint'),
  };
}

function fmsAddEnquiry_(row, by) {
  row = row || {};
  if (!fmsClean_(row.customer) || !fmsClean_(row.product)) throw new Error('Party and item are required');
  const now = new Date();
  const rec = {
    id: fmsNextId_(FMS_T.order), created: now, customer: fmsClean_(row.customer, 120), product: fmsClean_(row.product, 120),
    packing: fmsClean_(row.packing, 60), qty: Number(row.qty) || '', unit: fmsClean_(row.unit, 10) || 'kg', source: fmsClean_(row.source, 30),
    salesPerson: fmsClean_(row.salesPerson, 60), invoice: '', status: 'Active',
  };
  fmsStartStep_('order', rec, 0, now);
  fmsAdvance_('order', rec, by, now); // "Log enquiry" is done the moment it is logged
  fmsWrite_(FMS_T.order, rec);
  return fmsWithLog_('order', rec);
}

function fmsDone_(kind, id, by, extra) {
  const rec = fmsFind_(kind, id);
  const st = fmsSteps_(kind)[rec.step];
  if (st.type === 'decision') throw new Error('This step needs a decision, not Done');
  if (st.type === 'invoice') {
    const inv = fmsClean_(extra.invoice, 30).toUpperCase();
    if (!inv) throw new Error('Invoice No is required');
    rec.invoice = inv;
  }
  fmsAdvance_(kind, rec, by, new Date());
  fmsWrite_(FMS_T[kind], rec);
  return fmsWithLog_(kind, rec);
}

function fmsDecide_(kind, id, by, decision, extra) {
  const rec = fmsFind_(kind, id);
  const now = new Date();
  if (fmsSteps_(kind)[rec.step].type !== 'decision') throw new Error('This step is not a decision step');
  if (kind === 'order' && decision === 'lost') {
    fmsCloseStep_(kind, rec, by, now);
    rec.status = 'Lost'; rec.lostReason = fmsClean_(extra.reason, 60) || 'Other'; rec.lostRemark = fmsClean_(extra.remark, 300); rec.lostAt = now;
  } else if (kind === 'order' && decision === 'won') {
    fmsAdvance_(kind, rec, by, now);
  } else if (kind === 'complaint' && (decision === 'critical' || decision === 'normal')) {
    rec.priority = decision === 'critical' ? 'Critical' : 'Normal';
    fmsAdvance_(kind, rec, by, now);
  } else throw new Error('Unknown decision: ' + decision);
  fmsWrite_(FMS_T[kind], rec);
  return fmsWithLog_(kind, rec);
}

// Public — called by complaint-form.html (QR on invoice). Keep validation strict.
function fmsAddComplaint_(row) {
  row = row || {};
  const req = ['invoice', 'customer', 'contact', 'description'];
  req.forEach((k) => { if (!fmsClean_(row[k])) throw new Error('Missing ' + k); });
  const issue = FMS_LISTS.issues.indexOf(row.issue) >= 0 ? row.issue : 'Other';
  const now = new Date();
  const rec = {
    id: fmsNextId_(FMS_T.complaint), created: now, invoice: fmsClean_(row.invoice, 30).toUpperCase(), customer: fmsClean_(row.customer, 120),
    contact: fmsClean_(row.contact, 120), product: fmsClean_(row.product, 120), issue: issue, description: fmsClean_(row.description, 1000),
    priority: 'Awaiting MD', status: 'Open',
  };
  fmsStartStep_('complaint', rec, 0, now);
  fmsAdvance_('complaint', rec, 'Customer (QR form)', now);
  fmsWrite_(FMS_T.complaint, rec);
  return { id: rec.id }; // only the number goes back to the public form
}
