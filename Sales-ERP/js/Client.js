// ============================================================
// client.js — Customer portal (role "Customer")
// A customer sees only their own party's orders and complaints,
// stage by stage, like tracking a parcel. The server (Code.gs
// clientGetData_) decides what is sent; nothing internal is shown.
// ============================================================
import { getSession, logout } from './auth.js';
import { applyTheme, setSetting, toast } from './utils.js';
import { clientLoad } from './fms-api.js';
import { fmtTime } from './fms-engine.js';
import { esc } from './fms-ui.js';

const session = getSession();
let D, filter = 'active';
const open = new Set();
const $ = (s) => document.querySelector(s);

if (!session) location.href = 'index.html';
else if (session.role !== 'Customer') location.href = 'dashboard.html';
else init();

async function init() {
  applyTheme();
  $('#cpWho').textContent = session.name;
  $('#cpLogout').onclick = logout;
  $('#cpTheme').onclick = () => { const d = !document.documentElement.classList.contains('dark'); document.documentElement.classList.toggle('dark', d); setSetting('darkMode', d); };
  try { D = await clientLoad(session); }
  catch (e) { $('#cp').innerHTML = `<div class="card card-body">Could not load your orders: ${esc(e.message)}</div>`; return; }
  const first = D.orders.find((o) => o.status === 'In progress');
  if (first) open.add(first.id);
  if (!D.orders.some((o) => o.status === 'In progress')) filter = 'all';
  render();
}

function render() {
  const active = D.orders.filter((o) => o.status === 'In progress');
  const delivered = D.orders.filter((o) => o.status === 'Delivered');
  const dispatched = active.filter((o) => o.stage === 'Dispatched');
  const openC = D.complaints.filter((c) => c.status !== 'Resolved');
  let list = filter === 'active' ? active : filter === 'delivered' ? delivered : D.orders.slice();
  list.sort((a, b) => b.created - a.created);

  $('#cp').innerHTML = `
    <section class="cp-hello">
      <div><h1>Hello, ${esc(D.name || session.name)}</h1><p>${esc(D.party)} · track every order from enquiry to delivery.</p></div>
      <a class="btn btn-accent" href="${complaintLink()}">Raise a complaint</a>
    </section>
    <div class="cp-kpis">
      ${kpi('In progress', active.length)}${kpi('On the way', dispatched.length)}${kpi('Delivered', delivered.length)}${kpi('Open complaints', openC.length)}
    </div>
    <div class="cp-tabs">
      ${tab('active', `In progress (${active.length})`)}${tab('delivered', `Delivered (${delivered.length})`)}${tab('all', `All (${D.orders.length})`)}
    </div>
    <div id="cpOrders">${list.length ? list.map(card).join('') : `<div class="cp-empty">No orders here yet.</div>`}</div>
    <h2 class="cp-h2">My complaints</h2>
    <div class="card">${D.complaints.length ? `<div class="table-wrap" style="border:0;box-shadow:none;max-height:none"><table class="data-table"><thead><tr><th>Complaint</th><th>Invoice</th><th>Issue</th><th>Raised on</th><th>Status</th></tr></thead><tbody>
      ${D.complaints.sort((a, b) => b.created - a.created).map((c) => `<tr><td><b>${esc(c.id)}</b></td><td>${esc(c.invoice)}</td><td>${esc(c.issue)}</td><td>${fmtTime(c.created)}</td><td><span class="badge ${c.status === 'Resolved' ? 'fms-ok' : c.status === 'Received' ? 'fms-soon' : 'fms-grey'}">${esc(c.status)}</span></td></tr>`).join('')}
      </tbody></table></div>` : `<div class="cp-empty">No complaints. If anything is wrong with an order, use <b>Report an issue</b> on that order.</div>`}</div>
    <p class="cp-foot">Questions about an order? Call or WhatsApp your Minolta Chem sales contact and quote the order number.</p>`;

  document.querySelectorAll('[data-tab]').forEach((b) => b.onclick = () => { filter = b.dataset.tab; render(); });
  document.querySelectorAll('[data-track]').forEach((b) => b.onclick = () => { const id = b.dataset.track; open.has(id) ? open.delete(id) : open.add(id); render(); });
}

function kpi(l, v) { return `<div class="cp-kpi"><span>${l}</span><b>${v}</b></div>`; }
function tab(k, l) { return `<button class="cp-tab ${filter === k ? 'on' : ''}" data-tab="${k}">${l}</button>`; }
function complaintLink(inv = '') {
  const u = new URLSearchParams(); if (inv) u.set('inv', inv); u.set('party', D.party.split(';')[0].trim());
  return 'complaint-form.html?' + u.toString();
}

function card(o) {
  const isOpen = open.has(o.id);
  const doneCount = o.stages.filter((s) => s.state === 'done').length;
  const steps = o.stages.map((s) => `<div class="cp-step ${s.state}" title="${esc(s.name)}"><i></i><span>${esc(s.name)}</span></div>`).join('');
  const last = [...o.stages].reverse().find((s) => s.completed);
  return `<article class="cp-card">
    <div class="cp-card-head">
      <div><div class="cp-prod">${esc(o.product)}</div>
        <div class="cp-meta">${[o.packing, o.qty ? `${o.qty} ${o.unit || 'kg'}` : '', `Order ${o.id}`, o.invoice ? `Invoice ${o.invoice}` : ''].filter(Boolean).map(esc).join(' · ')}</div></div>
      <span class="badge ${o.status === 'Delivered' ? 'fms-ok' : 'fms-blue'}">${esc(o.stage)}</span>
    </div>
    <div class="cp-stepper" style="--p:${Math.max(0, doneCount - 0.5) / (o.stages.length - 1)}">${steps}</div>
    <div class="cp-card-foot">
      <span class="cp-meta">${last ? `Last update: ${esc(last.name)} · ${fmtTime(last.completed)}` : `Enquiry received ${fmtTime(o.created)}`}</span>
      <div class="flex gap-2">${o.invoice ? `<a class="btn btn-ghost btn-sm" href="${complaintLink(o.invoice)}">Report an issue</a>` : ''}
      <button class="btn btn-ghost btn-sm" data-track="${esc(o.id)}">${isOpen ? 'Hide tracking' : 'Track order'}</button></div>
    </div>
    ${isOpen ? `<ul class="fms-tl cp-tl">${o.stages.map((s) => `<li class="${s.state === 'done' ? 'done' : s.state === 'current' ? 'current' : 'future'}"><span class="dot"></span>
      <div class="fms-tl-name">${esc(s.name)}</div><div class="fms-tl-meta">${s.state === 'done' ? `Completed ${fmtTime(s.completed)}` : s.state === 'current' ? `In progress${s.started ? ' since ' + fmtTime(s.started) : ''}` : 'Upcoming'}</div></li>`).join('')}</ul>` : ''}
  </article>`;
}