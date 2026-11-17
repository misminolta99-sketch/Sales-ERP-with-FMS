// ============================================================
// complaint-form.js — PUBLIC customer complaint form
// Opened by scanning the QR code on an invoice:
//   complaint-form.html?inv=MG0950
// No login needed. Submits to Code.gs action "fmsAddComplaint".
// ============================================================
import { fmsAddComplaint } from './fms-api.js';
import { ISSUES } from './fms-engine.js';
import { esc } from './fms-ui.js';

const root = document.getElementById('cf');
const inv = (new URLSearchParams(location.search).get('inv') || '').trim().toUpperCase().slice(0, 30);

function form() {
  root.innerHTML = `
    <div class="cf-brand"><span class="dot"></span><div><b>Minolta Chem</b><div class="cf-sub">Customer support</div></div></div>
    <h2>Raise a complaint</h2>
    <p class="cf-sub" style="margin-bottom:18px">Tell us what went wrong with your order. Our CRM team will contact you within 4 working hours.</p>
    <form id="f" novalidate>
      <div class="field"><label>Invoice No *</label><input name="invoice" required maxlength="30" value="${esc(inv)}" ${inv ? 'readonly' : ''} placeholder="e.g. MG0950"></div>
      <div class="field"><label>Company name *</label><input name="customer" required maxlength="120"></div>
      <div class="field"><label>Contact person & phone *</label><input name="contact" required maxlength="120" placeholder="Name, 98xxxxxxxx"></div>
      <div class="field"><label>Item (if known)</label><input name="product" maxlength="120"></div>
      <div class="field"><label>What is the issue? *</label><select name="issue">${ISSUES.map((i) => `<option>${esc(i)}</option>`).join('')}</select></div>
      <div class="field"><label>Describe the problem *</label><textarea name="description" required maxlength="1000" rows="4" placeholder="e.g. 2 drums leaking on arrival"></textarea></div>
      <div class="cf-err" id="err"></div>
      <button class="btn btn-primary" id="sub">Submit complaint</button>
    </form>`;
  document.getElementById('f').addEventListener('submit', submit);
}

async function submit(e) {
  e.preventDefault();
  const f = new FormData(e.target);
  const row = Object.fromEntries([...f.entries()].map(([k, v]) => [k, String(v).trim()]));
  const missing = ['invoice', 'customer', 'contact', 'description'].filter((k) => !row[k]);
  if (missing.length) { document.getElementById('err').textContent = 'Please fill all fields marked *'; return; }
  const btn = document.getElementById('sub'); btn.disabled = true; btn.textContent = 'Submitting…';
  try {
    const res = await fmsAddComplaint(row);
    root.innerHTML = `<div class="cf-done"><div class="tick">✓</div><h2>Complaint registered</h2>
      <p class="cf-sub">Your complaint number is</p><p class="cf-no">${esc(res.id)}</p>
      <p class="cf-sub">Please keep this number for reference. Our CRM team will contact you within 4 working hours.</p></div>`;
  } catch (err) {
    document.getElementById('err').textContent = 'Could not submit: ' + err.message + '. Please try again.';
    btn.disabled = false; btn.textContent = 'Submit complaint';
  }
}

form();
