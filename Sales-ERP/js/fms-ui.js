// ============================================================
// fms-ui.js — shared UI pieces for the FMS pages
// (KPI card, status badge, side drawer, step timeline, modal)
// ============================================================
import { stepStatus, fmtTime, duration, H } from './fms-engine.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function kpi(label, value, sub = '', tone = '') {
  const tones = { late: 'var(--danger)', ok: 'var(--success)', warn: 'var(--warning)' };
  return `<div class="kpi-card"><div class="kpi-top"><span class="kpi-label">${label}</span></div>
    <div class="kpi-value" style="${tones[tone] ? `color:${tones[tone]}` : ''}">${value}</div>${sub ? `<div class="kpi-sub">${sub}</div>` : ''}</div>`;
}

export function statusBadge(st) {
  return `<span class="badge fms-${st.key}">${st.label}</span>`;
}

/** Status of the running step of a record. */
export function liveStatus(rec) {
  const cur = rec.log[rec.log.length - 1];
  return stepStatus(cur.start, cur.planned);
}

// ---------- drawer ----------
let drawerEl;
export function openDrawer(titleHtml, bodyHtml) {
  if (!drawerEl) {
    document.body.insertAdjacentHTML('beforeend', `<div class="fms-scrim" id="fmsScrim"></div>
      <aside class="fms-drawer" id="fmsDrawer"><div class="fms-drawer-head"><div id="fmsDTitle"></div><button class="btn-icon" id="fmsDClose" title="Close">✕</button></div><div class="fms-drawer-body" id="fmsDBody"></div></aside>`);
    drawerEl = document.getElementById('fmsDrawer');
    document.getElementById('fmsDClose').onclick = closeDrawer;
    document.getElementById('fmsScrim').onclick = closeDrawer;
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
  }
  document.getElementById('fmsDTitle').innerHTML = titleHtml;
  document.getElementById('fmsDBody').innerHTML = bodyHtml;
  drawerEl.classList.add('open');
  document.getElementById('fmsScrim').classList.add('open');
}
export function closeDrawer() {
  drawerEl?.classList.remove('open');
  document.getElementById('fmsScrim')?.classList.remove('open');
}
export function drawerIsOpen() { return !!drawerEl?.classList.contains('open'); }

/**
 * Step timeline. steps = [{name, owner, hrs, stageName?}], rec.log has the history.
 */
export function timeline(steps, rec, active) {
  return `<ul class="fms-tl">${steps.map((st, i) => {
    const l = rec.log.find((x) => x.step === i);
    let cls = 'future', meta = `Owner: ${esc(st.owner)} · Planned ${st.hrs}h`;
    if (l && l.done) {
      const late = l.result === 'Late';
      cls = late ? 'late' : 'done';
      meta = `Done ${fmtTime(l.done)} by ${esc(l.by)}` + (l.planned ? ` · Planned ${l.planned}h, actual ${duration(l.done - l.start)} <span class="badge fms-${late ? 'late' : 'ok'}">${late ? 'Late' : 'On time'}</span>` : '');
    } else if (l && active) {
      const s = stepStatus(l.start, l.planned);
      cls = 'current';
      meta = `Started ${fmtTime(l.start)} · Owner: ${esc(st.owner)} · Due ${fmtTime(s.due)} ${statusBadge(s)}`;
    }
    const head = st.stageName && (i === 0 || steps[i - 1].stageName !== st.stageName) ? `<div class="fms-tl-stage">${esc(st.stageName)}</div>` : '';
    return `<li class="${cls}"><span class="dot"></span>${head}<div class="fms-tl-name">${esc(st.name)}</div><div class="fms-tl-meta">${meta}</div></li>`;
  }).join('')}</ul>`;
}

// ---------- modal (uses the ERP's modal styles) ----------
export function openModal(title, bodyHtml, { submitLabel = 'Save', danger = false, onSubmit }) {
  const bd = document.createElement('div');
  bd.className = 'modal-backdrop';
  bd.innerHTML = `<form class="modal" style="max-width:520px;">
      <div class="modal-head"><h3>${title}</h3><button type="button" class="btn-icon" data-x>✕</button></div>
      <div class="modal-body">${bodyHtml}</div>
      <div class="modal-foot"><button type="button" class="btn btn-ghost" data-x>Cancel</button>
      <button type="submit" class="btn ${danger ? 'btn-danger-solid' : 'btn-accent'}">${submitLabel}</button></div></form>`;
  document.body.appendChild(bd);
  const close = () => bd.remove();
  bd.addEventListener('click', (e) => { if (e.target === bd || e.target.closest('[data-x]')) close(); });
  const form = bd.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    // onSubmit throws to keep the modal open (it shows its own error toast)
    try { await onSubmit(new FormData(form)); close(); }
    catch { btn.disabled = false; }
  });
  setTimeout(() => form.querySelector('input,select,textarea')?.focus(), 30);
  return bd;
}

export function bars(obj) {
  const e = Object.entries(obj).sort((a, b) => b[1] - a[1]);
  const mx = Math.max(1, ...e.map((x) => x[1]));
  return e.length ? e.map(([k, v]) => `<div class="fms-bar"><span>${esc(k)}</span><div class="track"><div class="fill" style="width:${(v / mx) * 100}%"></div></div><b>${v}</b></div>`).join('') : '<div class="text-mute" style="font-size:13px">No data yet</div>';
}

export { fmtTime, duration, H };
