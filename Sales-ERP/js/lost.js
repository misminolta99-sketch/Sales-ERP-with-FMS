// ============================================================
// lost.js — Lost Enquiry Register
// ============================================================
import { mountShell } from './app.js';
import { can } from './auth.js';
import { debounce, csvEscape, downloadBlob, todayFilename, $ } from './utils.js';
import { fmsLoad } from './fms-api.js';
import { fmtTime } from './fms-engine.js';
import { esc, kpi, bars } from './fms-ui.js';

const shell = mountShell('lost', 'Lost Enquiries');
let D, lost = [];
if (shell) init();

async function init() {
  const el = shell.contentEl;
  el.innerHTML = `<div class="skeleton" style="height:420px"></div>`;
  try { D = await fmsLoad(); } catch (e) { el.innerHTML = `<div class="card card-body">Could not load: ${esc(e.message)}</div>`; return; }
  lost = D.orders.filter((o) => o.status === 'Lost').sort((a, b) => b.lostAt - a.lostAt);
  const decisionStage = D.orderSteps.find((s) => s.type === 'decision')?.stage ?? 1;
  const won = D.orders.filter((o) => o.status === 'Completed' || (o.status === 'Active' && D.orderSteps[o.step].stage > decisionStage)).length;
  const reasons = count(lost, 'lostReason');
  const top = Object.entries(reasons).sort((a, b) => b[1] - a[1])[0];

  el.innerHTML = `
    <p class="text-mute mt-0">Every lost enquiry is saved with a reason, so we can see why orders were not won and fix it.</p>
    <div class="kpi-grid">
      ${kpi('Lost enquiries', lost.length, '', 'late')}
      ${kpi('Won (moved to PO)', won, '', 'ok')}
      ${kpi('Win rate', (won + lost.length ? Math.round((won / (won + lost.length)) * 100) : 0) + '%', 'of decided enquiries')}
      ${kpi('Top reason', `<span style="font-size:17px">${top ? esc(top[0]) : '—'}</span>`)}
    </div>
    <div class="fms-two">
      <div class="card">
        <div class="card-head" style="flex-wrap:wrap;gap:10px"><h3>Lost enquiries</h3>
          <div class="flex gap-2"><select class="fms-select" id="fReason"><option value="">All reasons</option>${Object.keys(reasons).map((r) => `<option>${esc(r)}</option>`).join('')}</select>
          <div class="search-mini" style="width:200px">🔎<input id="fSearch" placeholder="Party / item…" /></div>
          ${can('export') ? '<button class="btn btn-ghost btn-sm" id="expCsv">Export CSV</button>' : ''}</div></div>
        <div class="table-wrap" style="border:0;box-shadow:none;border-radius:0 0 var(--radius) var(--radius)">
          <table class="data-table"><thead><tr><th>Date</th><th>No.</th><th>Party</th><th>Item</th><th>Lost at step</th><th>Reason</th><th>Remark</th><th>Sales person</th></tr></thead>
          <tbody id="lostRows"></tbody></table></div>
      </div>
      <div class="card"><div class="card-head"><h3>Reasons</h3></div><div class="card-body">${bars(reasons)}</div>
        <div class="card-head" style="border-top:1px solid var(--border)"><h3>By sales person</h3></div><div class="card-body">${bars(count(lost, 'salesPerson'))}</div></div>
    </div>`;
  const draw = () => {
    const r = $('#fReason').value, q = $('#fSearch').value.trim().toLowerCase();
    const list = view();
    $('#lostRows').innerHTML = list.length ? list.map((o) => `<tr><td>${fmtTime(o.lostAt)}</td><td><b>${o.id}</b></td><td>${esc(o.customer)}</td><td>${esc(o.product)}<div class="fms-sub">${o.qty || ''} kg</div></td>
      <td>${esc(D.orderSteps[o.step]?.name || '')}</td><td><span class="badge fms-late">${esc(o.lostReason)}</span></td><td style="white-space:normal;min-width:160px">${esc(o.lostRemark) || '—'}</td><td>${esc(o.salesPerson)}</td></tr>`).join('')
      : `<tr><td colspan="8" style="text-align:center;padding:30px;color:var(--text-mute)">No lost enquiries.</td></tr>`;
    function view() { return lost.filter((o) => (!r || o.lostReason === r) && (!q || `${o.customer} ${o.product} ${o.id}`.toLowerCase().includes(q))); }
    draw.view = view;
  };
  draw();
  $('#fReason').addEventListener('change', draw);
  $('#fSearch').addEventListener('input', debounce(draw, 150));
  $('#expCsv')?.addEventListener('click', () => {
    const head = ['Lost On', 'No', 'Party', 'Item', 'Qty', 'Lost At Step', 'Reason', 'Remark', 'Sales Person'];
    const rows = draw.view().map((o) => [fmtTime(o.lostAt), o.id, o.customer, o.product, o.qty, D.orderSteps[o.step]?.name, o.lostReason, o.lostRemark, o.salesPerson]);
    downloadBlob(new Blob([[head, ...rows].map((r) => r.map(csvEscape).join(',')).join('\n')], { type: 'text/csv' }), todayFilename('Lost_Enquiries', 'csv'));
  });
}

function count(list, key) { const o = {}; list.forEach((x) => { const k = x[key] || '—'; o[k] = (o[k] || 0) + 1; }); return o; }
