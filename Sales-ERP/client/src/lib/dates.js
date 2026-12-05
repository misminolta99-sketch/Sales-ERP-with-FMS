// Date-range presets, using Indian dates (IST) and the Indian financial year (Apr–Mar).
// All values are 'YYYY-MM-DD' strings, which is what the API expects.

/** Today's date in India as YYYY-MM-DD. */
export function todayIST() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
}

const iso = (y, m, d) => new Date(Date.UTC(y, m, d)).toISOString().slice(0, 10);

export function presetRange(key) {
  const [y, m] = todayIST().split('-').map(Number); // m is 1-12
  const mi = m - 1;
  const fyStart = mi >= 3 ? y : y - 1; // FY starts 1 April
  switch (key) {
    case 'today':
      return { from: todayIST(), to: todayIST() };
    case 'month':
      return { from: iso(y, mi, 1), to: iso(y, mi + 1, 0) };
    case 'lastMonth':
      return { from: iso(y, mi - 1, 1), to: iso(y, mi, 0) };
    case '3m':
      return { from: iso(y, mi - 2, 1), to: iso(y, mi + 1, 0) };
    case 'fy':
      return { from: iso(fyStart, 3, 1), to: iso(fyStart + 1, 2, 31) };
    case 'lastFy':
      return { from: iso(fyStart - 1, 3, 1), to: iso(fyStart, 2, 31) };
    default:
      return { from: '', to: '' }; // all time
  }
}

export const PRESETS = [
  ['all', 'All time'],
  ['today', 'Today'],
  ['month', 'This month'],
  ['lastMonth', 'Last month'],
  ['3m', 'Last 3 months'],
  ['fy', 'This financial year'],
  ['lastFy', 'Last financial year'],
  ['custom', 'Custom dates…'],
];

/** Name of the preset that matches a range, or 'custom'. */
export function matchPreset({ from, to }) {
  for (const [key] of PRESETS) {
    if (key === 'custom') continue;
    const r = presetRange(key);
    if (r.from === (from || '') && r.to === (to || '')) return key;
  }
  return 'custom';
}
