// Formatting helpers. The server stores UTC; we always DISPLAY Indian Standard Time.
const IST = 'Asia/Kolkata';

export const fmtDate = (v) =>
  v
    ? new Date(v).toLocaleDateString('en-IN', {
        timeZone: IST,
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : '—';

export const fmtDateTime = (v) =>
  v
    ? new Date(v).toLocaleString('en-IN', {
        timeZone: IST,
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
      })
    : '—';

export const fmtNumber = (n, digits = 0) =>
  n == null || n === ''
    ? '—'
    : Number(n).toLocaleString('en-IN', { maximumFractionDigits: digits });

export const fmtMoney = (n) =>
  n == null || n === ''
    ? '—'
    : Number(n).toLocaleString('en-IN', {
        style: 'currency',
        currency: 'INR',
        maximumFractionDigits: 0,
      });

/** ₹ in Indian short form: ₹950, ₹12.4K, ₹3.2L (lakh), ₹1.25Cr (crore). */
export function fmtInrShort(n) {
  if (n == null || n === '') return '—';
  const v = Number(n);
  const a = Math.abs(v);
  const s = v < 0 ? '-' : '';
  if (a >= 1e7) return `${s}₹${(a / 1e7).toFixed(2).replace(/\.?0+$/, '')}Cr`;
  if (a >= 1e5) return `${s}₹${(a / 1e5).toFixed(1).replace(/\.0$/, '')}L`;
  if (a >= 1e3) return `${s}₹${(a / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return `${s}₹${Math.round(a)}`;
}

/** "2026-11" → "Nov 26" */
export const fmtMonth = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-IN', {
    month: 'short',
    year: '2-digit',
    timeZone: 'UTC',
  });
};

/** Transaction status names shown on screen. */
export const STATUS_LABEL = {
  PENDING: 'Pending',
  DISPATCHED: 'Dispatched',
  DELIVERED: 'Delivered',
  CANCELLED: 'Cancelled',
};
