// Live status of a running step: "On time", "Due in 3h" or "Late by 5h".
// Same rules as server/src/fms/status.js (keep the two in step).
// Recomputed every minute on screen, so labels change without reloading.
export const HOUR = 3600 * 1000;

export function duration(ms) {
  const h = Math.abs(ms) / HOUR;
  if (h < 1) return `${Math.max(1, Math.round(h * 60))}m`;
  if (h < 24) return `${Math.round(h)}h`;
  const d = Math.floor(h / 24);
  const hh = Math.round(h % 24);
  return hh ? `${d}d ${hh}h` : `${d}d`;
}

/** @returns {{key:'ok'|'soon'|'late', label:string, due:number}} */
export function stepStatus(startedAt, plannedHours, now = Date.now()) {
  const start = new Date(startedAt).getTime();
  const planned = Number(plannedHours) * HOUR;
  const due = start + planned;
  if (now > due) return { key: 'late', label: `Late by ${duration(now - due)}`, due };
  if (due - now < planned * 0.25)
    return { key: 'soon', label: `Due in ${duration(due - now)}`, due };
  return { key: 'ok', label: 'On time', due };
}

/** The open (running) step log of a record, or undefined. */
export const openLog = (rec) => rec.log.find((l) => !l.doneAt);

/** Live status of a record's running step (null if it is finished / lost). */
export function liveStatus(rec, now) {
  const l = openLog(rec);
  return l ? stepStatus(l.startedAt, l.plannedHours, now) : null;
}

/** Complaint steps with the Critical planned hours swapped in when relevant. */
export function stepsFor(config, complaint) {
  return config.complaintSteps.map((s) =>
    complaint?.priority === 'CRITICAL' && s.critHours ? { ...s, hours: s.critHours } : s
  );
}
