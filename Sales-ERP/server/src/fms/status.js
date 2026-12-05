// Live status of a running step: "On time", "Due in 3h" or "Late by 5h".
// The React app has an identical copy (client/src/fms/status.js) so the
// labels refresh every minute without asking the server.
export const HOUR = 3600 * 1000;

export function duration(ms) {
  const h = Math.abs(ms) / HOUR;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 24) return `${Math.round(h)}h`;
  const d = Math.floor(h / 24);
  const hh = Math.round(h % 24);
  return hh ? `${d}d ${hh}h` : `${d}d`;
}

/**
 * @param startedAt     when the step started (Date | string | ms)
 * @param plannedHours  planned time for the step
 * @param now           current time in ms
 * @returns {{key:'ok'|'soon'|'late', label:string, due:number}}
 */
export function stepStatus(startedAt, plannedHours, now = Date.now()) {
  const start = new Date(startedAt).getTime();
  const planned = Number(plannedHours) * HOUR;
  const due = start + planned;
  if (now > due) return { key: 'late', label: `Late by ${duration(now - due)}`, due };
  if (due - now < planned * 0.25)
    return { key: 'soon', label: `Due in ${duration(due - now)}`, due };
  return { key: 'ok', label: 'On time', due };
}

/** Result stored when a step is closed: ON_TIME if finished by the due time. */
export function resultFor(startedAt, plannedHours, doneAt) {
  const due = new Date(startedAt).getTime() + Number(plannedHours) * HOUR;
  return new Date(doneAt).getTime() <= due ? 'ON_TIME' : 'LATE';
}
