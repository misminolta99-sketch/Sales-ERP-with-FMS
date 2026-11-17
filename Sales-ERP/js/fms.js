// ============================================================
// fms.js — Order FMS page (Enquiry -> Delivered)
// ============================================================
import { mountShell } from './app.js';
import { can } from './auth.js';
import { toast, debounce, $ } from './utils.js';
import { DEMO_MODE } from './api.js';
import { fmsLoad, fmsAddEnquiry, fmsDone, fmsDecide, fmsResetDemo } from './fms-api.js';
import { onTimeRate, fmtTime } from './fms-engine.js';
import { esc, kpi, statusBadge, liveStatus, openDrawer, drawerIsOpen, timeline, openModal } from './fms-ui.js';

const shell = mountShell('fms', 'Order FMS');
let D = null;            // loaded data
let selStage = null;     // selected stage index
const canAct = can('edit');

if (shell) init();

async function init() {
  shell.contentEl.innerHTML = `<div class="skeleton" style="height:120px;margin-bottom:16px"></div><div class="skeleton" style="height:400px"></div>`;
  await reload();
  setInterval(render, 60000); // refresh Late / Due timers every minute
}

async function reload() {
  try { D = await fmsLoad(); render(); }
  catch (e) { shell.contentEl.innerHTML = `<div class="card card-body">Could not load FMS data: ${esc(e.message)}</div>`; }
}

function active() { return D.orders.filter((o) => o.status === 'Active'); }
function stepOf(o) { return D.orderSteps[o.step]; }

function render() {
  const el = shell.contentEl;
  if (!el.querySelector('#fmsStages')) {
    el.innerHTML = `
      <div class="fms-head">
        <p class="text-mute mt-0">Every step has an owner and a planned time. <b>Done</b> stamps the date and time automatically, and anything past its planned time shows as <b>Late</b>.</p>
        <div class="flex gap-2">
          ${DEMO_MODE ? '<button class="btn btn-ghost btn-sm" id="fmsReset">Reset demo data</button>' : ''}
          ${can('insert') ? '<button class="btn btn-accent btn-sm" id="newEnq">+ New Enquiry</button>' : ''}
        </div>
      </div>
      <div class="kpi-grid" id="fmsKpis"></div>
      <div class="fms-stages" id="fmsStages"></div>
      <div class="card">
        <div class="card-head" style="flex-wrap:wrap;gap:10px">
          <h3 id="fmsListTitle">All active orders</h3>
          <div class="flex gap-2" style="flex-wrap:wrap">
            <select class="fms-select" id="fOwner"><option value="">All owners</option></select>
            <select class="fms-select" id="fStatus"><option value="">All statuses</option><option value="late">Late only</option><option value="soon">Due soon</option><option value="ok">On time</option></select>
            <select class="fms-select" id="fSales"><option value="">All sales persons</option></select>
            <div class="search-mini" style="width:220px">🔎<input id="fSearch" placeholder="Party / item / no." /></div>
          </div>
        </div>
        <div class="table-wrap" style="border:0;border-radius:0 0 var(--radius) var(--radius);box-shadow:none;max-height:none">
          <table class="data-table"><thead><tr><th>No.</th><th>Party</th><th>Item</th><th>Stage · Current step</th><th>Owner</th><th>Planned by</th><th>Status</th><th></th></tr></thead>
          <tbody id="fmsRows"></tbody></table>
        </div>
      </div>`;
    const owners = [...new Set(D.orderSteps.map((s) => s.owner))];
    $('#fOwner').innerHTML += owners.map((o) => `<option>${esc(o)}</option>`).join('');
    $('#fSales').innerHTML += D.config.salesPeople.map((o) => `<option>${esc(o)}</option>`).join('');
    ['#fOwner', '#fStatus', '#fSales'].forEach((s) => $(s).addEventListener('change', renderRows));
    $('#fSearch').addEventListener('input', debounce(renderRows, 150));
    $('#newEnq')?.addEventListener('click', newEnquiry);
    $('#fmsReset')?.addEventListener('click', () => { fmsResetDemo(); selStage = null; reload(); toast('Demo data reset', 'success'); });
    $('#fmsRows').addEventListener('click', onRowClick);
  }
  renderKpis(); renderStages(); renderRows();
}

function renderKpis() {
  const act = active();
  const late = act.filter((o) => liveStatus(o).key === 'late').length;
  const rate = onTimeRate(D.orders);
  const done = D.orders.filter((o) => o.status === 'Completed').length;
  const lost = D.orders.filter((o) => o.status === 'Lost').length;
  $('#fmsKpis').innerHTML = kpi('Active', act.length, 'enquiries & orders in flow')
    + kpi('Late right now', late, 'past planned time', 'late')
    + kpi('Steps on time', rate.pct + '%', `${rate.ok} of ${rate.done} steps`, 'ok')
    + kpi('Delivered', done, 'completed orders')
    + kpi('Lost enquiries', lost, '<a href="lost.html" style="color:var(--secondary)">View register →</a>');
}

function renderStages() {
  const act = active();
  $('#fmsStages').innerHTML = D.config.orderStages.map((s, si) => {
    const inS = act.filter((o) => stepOf(o).stage === si);
    const late = inS.filter((o) => liveStatus(o).key === 'late').length;
    const owners = [...new Set(s.steps.map((x) => x[1]))].join(', ');
    return `<button class="fms-stage ${selStage === si ? 'active' : ''}" data-s="${si}">${late ? `<span class="late-pill">${late} late</span>` : ''}
      <div class="no">Stage ${si + 1}</div><div class="nm">${esc(s.name)}</div><div class="ct">${inS.length}</div><div class="ow">${esc(owners)}</div></button>`;
  }).join('');
  $('#fmsStages').querySelectorAll('.fms-stage').forEach((b) => b.onclick = () => { const v = +b.dataset.s; selStage = selStage === v ? null : v; renderStages(); renderRows(); });
}

function renderRows() {
  const fo = $('#fOwner').value, fs = $('#fStatus').value, fsp = $('#fSales').value, q = $('#fSearch').value.trim().toLowerCase();
  let list = active().map((o) => ({ o, st: liveStatus(o), step: stepOf(o) }));
  if (selStage !== null) list = list.filter((x) => x.step.stage === selStage);
  if (fo) list = list.filter((x) => x.step.owner === fo);
  if (fs) list = list.filter((x) => x.st.key === fs);
  if (fsp) list = list.filter((x) => x.o.salesPerson === fsp);
  if (q) list = list.filter((x) => `${x.o.id} ${x.o.customer} ${x.o.product} ${x.o.invoice || ''}`.toLowerCase().includes(q));
  const rank = { late: 0, soon: 1, ok: 2 };
  list.sort((a, b) => rank[a.st.key] - rank[b.st.key] || a.st.due - b.st.due);
  $('#fmsListTitle').innerHTML = `${selStage === null ? 'All active orders' : esc(D.config.orderStages[selStage].name)} <span class="text-mute" style="font-weight:500;font-size:12.5px">· ${list.length}</span>`;
  $('#fmsRows').innerHTML = list.length ? list.map(({ o, st, step }) => `<tr>
      <td><button class="fms-link" data-a="view" data-id="${o.id}">${o.id}</button>${o.invoice ? `<div class="fms-sub">${esc(o.invoice)}</div>` : ''}</td>
      <td style="white-space:normal;min-width:180px">${esc(o.customer)}<div class="fms-sub">${esc(o.source)} · ${esc(o.salesPerson)}</div></td>
      <td>${esc(o.product)}<div class="fms-sub">${esc(o.packing || '')} ${o.qty ? `· ${o.qty} ${esc(o.unit || '')}` : ''}</div></td>
      <td><div class="fms-sub" style="margin:0">${esc(step.stageName)}</div><b style="font-weight:600">${esc(step.name)}</b></td>
      <td>${esc(step.owner)}</td>
      <td>${fmtTime(st.due)}<div class="fms-sub">${o.log[o.log.length - 1].planned}h planned</div></td>
      <td>${statusBadge(st)}</td>
      <td><div class="row-actions" style="justify-content:flex-end">${actions(o, step)}</div></td></tr>`).join('')
    : `<tr><td colspan="8" style="text-align:center;padding:36px;color:var(--text-mute)">No orders here.</td></tr>`;
}

function actions(o, step) {
  if (!canAct) return '';
  if (step.type === 'decision') return `<button class="btn btn-sm btn-success" data-a="won" data-id="${o.id}">Won</button><button class="btn btn-sm btn-danger" data-a="lost" data-id="${o.id}">Lost</button>`;
  return `<button class="btn btn-sm btn-accent" data-a="done" data-id="${o.id}">Done</button>`;
}

async function onRowClick(e) {
  const b = e.target.closest('[data-a]'); if (!b) return;
  act(b.dataset.a, b.dataset.id, b);
}

async function act(a, id, btn) {
  const o = D.orders.find((x) => x.id === id); if (!o) return;
  if (a === 'view') return showOrder(o);
  if (a === 'lost') return lostModal(o);
  const step = stepOf(o);
  if (a === 'done' && step.type === 'invoice') return invoiceModal(o);
  const by = shell.session.name;
  if (btn) btn.disabled = true;
  try {
    const rec = a === 'won' ? await fmsDecide('order', id, by, 'won') : await fmsDone('order', id, by);
    replace(rec);
    toast(a === 'won' ? `${id} won, moved to PO Received` : `${esc(step.name)} done for ${id} at ${fmtTime(Date.now())}`, 'success');
  } catch (err) { toast(err.message, 'error'); if (btn) btn.disabled = false; }
}

function replace(rec) {
  const i = D.orders.findIndex((x) => x.id === rec.id);
  if (i >= 0) D.orders[i] = rec; else D.orders.push(rec);
  render();
  if (drawerIsOpen()) showOrder(rec);
}

function showOrder(o) {
  const step = stepOf(o);
  const isActive = o.status === 'Active';
  const statusHtml = isActive ? statusBadge(liveStatus(o)) : o.status === 'Lost' ? '<span class="badge fms-late">Lost</span>' : '<span class="badge fms-ok">Delivered</span>';
  const prog = D.config.orderStages.map((s, si) => {
    let c = '';
    if (o.status === 'Completed' || si < step.stage) c = 'd';
    else if (si === step.stage) c = o.status === 'Lost' ? 'x' : 'c';
    return `<i class="${c}" title="${esc(s.name)}"></i>`;
  }).join('');
  let actHtml = '';
  if (isActive && canAct) {
    actHtml = step.type === 'decision'
      ? `<div class="flex gap-2" style="margin-bottom:16px"><button class="btn btn-success" data-da="won">Mark Won</button><button class="btn btn-danger" data-da="lost">Mark Lost</button></div>`
      : `<button class="btn btn-accent" style="margin-bottom:16px" data-da="done">Mark "${esc(step.name)}" Done</button>`;
  }
  const lostBox = o.status === 'Lost' ? `<div class="fms-lostbox"><b>Lost:</b> ${esc(o.lostReason)}${o.lostRemark ? ' · ' + esc(o.lostRemark) : ''}<div class="fms-sub">${fmtTime(o.lostAt)}</div></div>` : '';
  openDrawer(`<div class="fms-sub" style="margin:0">Order / Enquiry</div><h3>${o.id} · ${esc(o.customer)}</h3>`, `
    <div class="fms-facts">
      <div><span>Status</span>${statusHtml}</div><div><span>Item</span><b>${esc(o.product)}</b></div>
      <div><span>Packing / Qty</span><b>${esc(o.packing || '—')} · ${o.qty || '—'} ${esc(o.unit || '')}</b></div><div><span>Invoice No</span><b>${esc(o.invoice || '—')}</b></div>
      <div><span>Sales person</span><b>${esc(o.salesPerson)}</b></div><div><span>Source</span><b>${esc(o.source)}</b></div>
      <div><span>Enquiry date</span><b>${fmtTime(o.created)}</b></div>
    </div>
    <div class="fms-sub">Stage progress</div><div class="fms-progress">${prog}</div>
    ${lostBox}<div>${actHtml}</div>
    <h4 style="font-size:13.5px;margin-bottom:10px">Step timeline</h4>${timeline(D.orderSteps, o, isActive)}`);
  document.querySelectorAll('[data-da]').forEach((b) => b.onclick = () => act(b.dataset.da, o.id, b));
}

function newEnquiry() {
  const c = D.config;
  openModal('New enquiry', `
    <p class="text-mute mt-0" style="font-size:13px">Starts at Stage 1. "Log enquiry" is stamped Done with the current time.</p>
    <div class="form-grid">
      <div class="field full"><label>Party name *</label><input name="customer" required maxlength="120" list="partyList"></div>
      <div class="field full"><label>Item *</label><input name="product" required maxlength="120"></div>
      <div class="field"><label>Packing</label><input name="packing" placeholder="e.g. 4 X 180 KGS" maxlength="60"></div>
      <div class="field"><label>Quantity (kg) *</label><input name="qty" type="number" min="1" required></div>
      <div class="field"><label>Source</label><select name="source">${c.sources.map((s) => `<option>${esc(s)}</option>`).join('')}</select></div>
      <div class="field"><label>Sales person</label><select name="salesPerson">${c.salesPeople.map((s) => `<option>${esc(s)}</option>`).join('')}</select></div>
    </div>
    <datalist id="partyList">${[...new Set(D.orders.map((o) => o.customer))].map((p) => `<option value="${esc(p)}">`).join('')}</datalist>`, {
    submitLabel: 'Save enquiry',
    onSubmit: async (f) => {
      try {
        const rec = await fmsAddEnquiry({ customer: f.get('customer').trim(), product: f.get('product').trim(), packing: f.get('packing').trim(), qty: Number(f.get('qty')), unit: 'kg', source: f.get('source'), salesPerson: f.get('salesPerson') }, shell.session.name);
        selStage = 0; replace(rec); toast(`Enquiry ${rec.id} logged`, 'success');
      } catch (e) { toast(e.message, 'error'); throw e; }
    },
  });
}

function lostModal(o) {
  openModal(`Mark ${o.id} as lost`, `
    <p class="text-mute mt-0" style="font-size:13px">${esc(o.customer)} · ${esc(o.product)}. It will be saved in the Lost Enquiry Register.</p>
    <div class="field"><label>Reason *</label><select name="reason" required>${D.config.lostReasons.map((r) => `<option>${esc(r)}</option>`).join('')}</select></div>
    <div class="field"><label>Remark</label><input name="remark" maxlength="300" placeholder="e.g. Competitor quoted ₹3/kg less"></div>`, {
    submitLabel: 'Mark lost', danger: true,
    onSubmit: async (f) => {
      try {
        const rec = await fmsDecide('order', o.id, shell.session.name, 'lost', { reason: f.get('reason'), remark: f.get('remark').trim() });
        replace(rec); toast(`${o.id} recorded as lost: ${esc(rec.lostReason)}`, 'warning');
      } catch (e) { toast(e.message, 'error'); throw e; }
    },
  });
}

function invoiceModal(o) {
  openModal(`Invoice for ${o.id}`, `
    <p class="text-mute mt-0" style="font-size:13px">Enter the invoice number. Complaints raised with the invoice QR code are linked to this order by it.</p>
    <div class="field"><label>Invoice No *</label><input name="invoice" required maxlength="30" placeholder="e.g. MG0950" value="${esc(o.invoice || '')}"></div>`, {
    submitLabel: 'Save & mark Done',
    onSubmit: async (f) => {
      try {
        const rec = await fmsDone('order', o.id, shell.session.name, { invoice: f.get('invoice').trim().toUpperCase() });
        replace(rec); toast(`Invoice ${esc(rec.invoice)} saved for ${o.id}`, 'success');
      } catch (e) { toast(e.message, 'error'); throw e; }
    },
  });
}
