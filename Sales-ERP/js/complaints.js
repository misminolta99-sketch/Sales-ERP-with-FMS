// ============================================================
// complaints.js — Complaint FMS (CRM) + invoice QR generator
// ============================================================
import { mountShell } from './app.js';
import { can } from './auth.js';
import { toast, $ } from './utils.js';
import { fmsLoad, fmsDone, fmsDecide } from './fms-api.js';
import { onTimeRate, fmtTime } from './fms-engine.js';
import { esc, kpi, statusBadge, liveStatus, openDrawer, drawerIsOpen, timeline, openModal } from './fms-ui.js';

const shell = mountShell('complaints', 'Complaints (CRM)');
let D, sel = null;
const canAct = can('edit');
const isMD = () => shell.session.role === 'Admin'; // MD review step is Admin-only

if (shell) init();

async function init() {
  shell.contentEl.innerHTML = `<div class="skeleton" style="height:420px"></div>`;
  try { D = await fmsLoad(); } catch (e) { shell.contentEl.innerHTML = `<div class="card card-body">Could not load: ${esc(e.message)}</div>`; return; }
  shell.contentEl.innerHTML = `
    <div class="fms-head">
      <p class="text-mute mt-0">Customers raise complaints by scanning the QR code printed on the invoice. Each complaint moves through fixed steps, each with an owner and a planned time.</p>
      <div class="flex gap-2"><a class="btn btn-ghost btn-sm" href="complaint-form.html" target="_blank" rel="noopener">Open customer form ↗</a><button class="btn btn-accent btn-sm" id="qrBtn">Invoice QR code</button></div>
    </div>
    <div class="kpi-grid" id="cKpis"></div>
    <div class="fms-stages" id="cStages"></div>
    <div class="card">
      <div class="card-head"><h3 id="cTitle">Open complaints</h3><label class="text-mute" style="font-size:12.5px;display:flex;gap:6px;align-items:center"><input type="checkbox" id="showClosed"> Show closed</label></div>
      <div class="table-wrap" style="border:0;box-shadow:none;border-radius:0 0 var(--radius) var(--radius);max-height:none">
        <table class="data-table"><thead><tr><th>Complaint</th><th>Invoice</th><th>Party</th><th>Issue</th><th>Priority</th><th>Current step</th><th>Owner</th><th>Status</th><th></th></tr></thead>
        <tbody id="cRows"></tbody></table></div>
    </div>`;
  $('#showClosed').addEventListener('change', renderRows);
  $('#cRows').addEventListener('click', (e) => { const b = e.target.closest('[data-a]'); if (b) act(b.dataset.a, b.dataset.id, b); });
  $('#qrBtn').addEventListener('click', qrModal);
  render();
  setInterval(render, 60000);
}

const steps = () => D.complaintSteps;
const open = () => D.complaints.filter((c) => c.status === 'Open');

function render() {
  const o = open();
  const late = o.filter((c) => liveStatus(c).key === 'late').length;
  const rate = onTimeRate(D.complaints);
  $('#cKpis').innerHTML = kpi('Open complaints', o.length) + kpi('Late', late, 'past planned time', 'late')
    + kpi('Critical (MD)', o.filter((c) => c.priority === 'Critical').length, '', 'late')
    + kpi('Closed', D.complaints.filter((c) => c.status === 'Closed').length, '', 'ok')
    + kpi('Steps on time', rate.pct + '%', `${rate.ok} of ${rate.done} steps`);
  $('#cStages').innerHTML = steps().slice(1).map((s, j) => {
    const i = j + 1; const n = o.filter((c) => c.step === i); const l = n.filter((c) => liveStatus(c).key === 'late').length;
    return `<button class="fms-stage ${sel === i ? 'active' : ''}" data-s="${i}">${l ? `<span class="late-pill">${l} late</span>` : ''}<div class="no">Step ${i}</div><div class="nm">${esc(s.name)}</div><div class="ct">${n.length}</div><div class="ow">${esc(s.owner)} · ${s.critHrs ? `${s.critHrs}–${s.hrs}` : s.hrs}h</div></button>`;
  }).join('');
  $('#cStages').querySelectorAll('.fms-stage').forEach((b) => b.onclick = () => { const v = +b.dataset.s; sel = sel === v ? null : v; render(); });
  renderRows();
}

function prBadge(c) {
  return c.priority === 'Critical' ? '<span class="badge fms-late">Critical</span>' : c.priority === 'Normal' ? '<span class="badge fms-grey">Normal</span>' : '<span class="badge fms-soon">Awaiting MD</span>';
}

function renderRows() {
  let list = $('#showClosed').checked ? D.complaints.slice() : open();
  if (sel !== null) list = list.filter((c) => c.status === 'Open' && c.step === sel);
  list.sort((a, b) => (b.priority === 'Critical') - (a.priority === 'Critical') || a.created - b.created);
  $('#cTitle').innerHTML = `${sel === null ? ($('#showClosed').checked ? 'All complaints' : 'Open complaints') : esc(steps()[sel].name)} <span class="text-mute" style="font-weight:500;font-size:12.5px">· ${list.length}</span>`;
  $('#cRows').innerHTML = list.length ? list.map((c) => {
    const s = steps()[c.step]; const closed = c.status === 'Closed';
    return `<tr><td><button class="fms-link" data-a="view" data-id="${c.id}">${c.id}</button><div class="fms-sub">${fmtTime(c.created)}</div></td>
      <td>${esc(c.invoice)}</td><td style="white-space:normal;min-width:160px">${esc(c.customer)}</td>
      <td style="white-space:normal;min-width:180px">${esc(c.issue)}<div class="fms-sub">${esc(c.description)}</div></td>
      <td>${prBadge(c)}</td><td>${closed ? '—' : esc(s.name)}</td><td>${closed ? '—' : esc(s.owner)}</td>
      <td>${closed ? '<span class="badge fms-grey">Closed</span>' : statusBadge(liveStatus(c))}</td>
      <td><div class="row-actions" style="justify-content:flex-end">${closed ? '' : actions(c, s)}</div></td></tr>`;
  }).join('') : `<tr><td colspan="9" style="text-align:center;padding:36px;color:var(--text-mute)">No complaints here.</td></tr>`;
}

function actions(c, s) {
  if (!canAct) return '';
  if (s.type === 'decision') return isMD() ? `<button class="btn btn-sm btn-danger" data-a="critical" data-id="${c.id}">Critical</button><button class="btn btn-sm btn-ghost" data-a="normal" data-id="${c.id}">Not critical</button>` : '<span class="fms-sub">Waiting for MD</span>';
  return `<button class="btn btn-sm btn-accent" data-a="done" data-id="${c.id}">Done</button>`;
}

async function act(a, id, btn) {
  const c = D.complaints.find((x) => x.id === id); if (!c) return;
  if (a === 'view') return showComplaint(c);
  const s = steps()[c.step];
  if (btn) btn.disabled = true;
  try {
    const rec = a === 'done' ? await fmsDone('complaint', id, shell.session.name) : await fmsDecide('complaint', id, shell.session.name, a);
    const i = D.complaints.findIndex((x) => x.id === id); D.complaints[i] = rec;
    render(); if (drawerIsOpen()) showComplaint(rec);
    toast(a === 'critical' ? `${id} marked Critical. Investigation due in ${steps()[rec.step].critHrs || steps()[rec.step].hrs}h` : rec.status === 'Closed' ? `${id} closed` : `${esc(s.name)} done for ${id}`, a === 'critical' ? 'warning' : 'success');
  } catch (e) { toast(e.message, 'error'); if (btn) btn.disabled = false; }
}

function showComplaint(c) {
  const s = steps()[c.step]; const isOpen = c.status === 'Open';
  let actHtml = '';
  if (isOpen && canAct) {
    actHtml = s.type === 'decision'
      ? (isMD() ? `<div class="flex gap-2" style="margin-bottom:16px"><button class="btn btn-danger" data-da="critical">Critical</button><button class="btn btn-ghost" data-da="normal">Not critical</button></div>` : '<p class="fms-sub">Waiting for MD (Admin login) to decide priority.</p>')
      : `<button class="btn btn-accent" style="margin-bottom:16px" data-da="done">Mark "${esc(s.name)}" Done</button>`;
  }
  const tlSteps = steps().map((st) => ({ ...st, hrs: c.priority === 'Critical' && st.critHrs ? st.critHrs : st.hrs }));
  openDrawer(`<div class="fms-sub" style="margin:0">Complaint</div><h3>${c.id} · ${esc(c.customer)}</h3>`, `
    <div class="fms-facts">
      <div><span>Invoice No</span><b>${esc(c.invoice)}</b></div><div><span>Item</span><b>${esc(c.product || '—')}</b></div>
      <div><span>Issue</span><b>${esc(c.issue)}</b></div><div><span>Priority</span>${prBadge(c)}</div>
      <div style="grid-column:1/-1"><span>Customer's description</span>${esc(c.description) || '—'}</div>
      ${c.contact ? `<div style="grid-column:1/-1"><span>Contact</span>${esc(c.contact)}</div>` : ''}
    </div><div>${actHtml}</div>
    <h4 style="font-size:13.5px;margin-bottom:10px">Step timeline</h4>${timeline(tlSteps, c, isOpen)}`);
  document.querySelectorAll('[data-da]').forEach((b) => b.onclick = () => act(b.dataset.da, c.id, b));
}

function qrModal() {
  const bd = openModal('Invoice QR code', `
    <p class="text-mute mt-0" style="font-size:13px">Print this QR code on the invoice. When a customer scans it, the complaint form opens with the invoice number already filled in.</p>
    <div class="field"><label>Invoice No</label><input name="inv" placeholder="e.g. MG0950" maxlength="30"></div>
    <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap"><div id="qrOut" style="background:#fff;padding:10px;border-radius:8px;border:1px solid var(--border)"></div>
    <div style="flex:1;min-width:200px"><div class="fms-sub">Link in the QR code</div><div id="qrUrl" style="word-break:break-all;font-size:12.5px;font-family:var(--font-mono)"></div></div></div>`, {
    submitLabel: 'Copy link',
    onSubmit: async () => { try { await navigator.clipboard.writeText($('#qrUrl').textContent); toast('Link copied', 'success'); } catch { toast('Could not copy. Select the link and copy it.', 'warning'); } throw new Error('keep open'); },
  });
  const input = bd.querySelector('[name=inv]');
  const draw = () => {
    const url = new URL('complaint-form.html', location.href);
    if (input.value.trim()) url.searchParams.set('inv', input.value.trim().toUpperCase());
    $('#qrUrl').textContent = url.href;
    const out = $('#qrOut'); out.innerHTML = '';
    if (window.QRCode) new window.QRCode(out, { text: url.href, width: 150, height: 150 });
    else out.textContent = 'QR library not loaded';
  };
  input.addEventListener('input', draw); draw();
}
