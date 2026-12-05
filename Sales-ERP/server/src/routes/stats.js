// =============================================================================
// GET /api/fms/stats — the Scorecard (staff only)
//
// Everything is worked out from the StepLog (the history of every step):
//   - a finished step counts as "on time" if it was done by its due time
//   - steps with 0 planned hours (e.g. "Complaint logged" by the System) are left out
//
//   ?kind=all|order|complaint   ?from=YYYY-MM-DD&to=YYYY-MM-DD  (date the step was DONE, IST)
// =============================================================================
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { asyncHandler } from '../lib/errors.js';
import { requireAuth, staffOnly } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { HOUR } from '../fms/status.js';

const router = Router();
const IST_MS = 5.5 * HOUR;

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .optional()
  .or(z.literal('').transform(() => undefined));
const query = z.object({
  kind: z.enum(['all', 'order', 'complaint']).default('all'),
  from: isoDate,
  to: isoDate,
});

const pct = (on, n) => (n ? Math.round((on / n) * 1000) / 10 : 0);
const r1 = (n) => Math.round(n * 10) / 10;

/** Monday (IST) of the week a moment falls in, as YYYY-MM-DD. */
function weekOf(date) {
  const ist = new Date(new Date(date).getTime() + IST_MS);
  const day = (ist.getUTCDay() + 6) % 7; // Monday = 0
  ist.setUTCDate(ist.getUTCDate() - day);
  return ist.toISOString().slice(0, 10);
}

/** Adds up a group of finished step logs. */
function summarise(logs) {
  const late = logs.filter((l) => l.result === 'LATE');
  const lateHours = late.map((l) => (l.doneAt - l.startedAt) / HOUR - l.plannedHours);
  const actual = logs.map((l) => (l.doneAt - l.startedAt) / HOUR);
  return {
    done: logs.length,
    onTime: logs.length - late.length,
    late: late.length,
    pct: pct(logs.length - late.length, logs.length),
    avgLateBy: late.length ? r1(lateHours.reduce((a, b) => a + b, 0) / late.length) : 0,
    avgActual: logs.length ? r1(actual.reduce((a, b) => a + b, 0) / logs.length) : 0,
  };
}

function groupBy(logs, keyOf) {
  const m = new Map();
  for (const l of logs) {
    const k = keyOf(l);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(l);
  }
  return m;
}

router.get(
  '/stats',
  requireAuth,
  staffOnly,
  validate(query, 'query'),
  asyncHandler(async (req, res) => {
    const q = req.validQuery;
    const kindWhere = q.kind === 'all' ? {} : { kind: q.kind.toUpperCase() };

    const doneWhere = {
      ...kindWhere,
      doneAt: { not: null },
      result: { not: null },
      plannedHours: { gt: 0 },
    };
    if (q.from) doneWhere.doneAt.gte = new Date(`${q.from}T00:00:00+05:30`);
    if (q.to) doneWhere.doneAt.lte = new Date(`${q.to}T23:59:59.999+05:30`);

    const [done, open] = await Promise.all([
      prisma.stepLog.findMany({
        where: doneWhere,
        select: {
          kind: true,
          stepNo: true,
          stage: true,
          stepName: true,
          owner: true,
          plannedHours: true,
          startedAt: true,
          doneAt: true,
          doneByName: true,
          result: true,
        },
      }),
      // Steps running right now (for "late now" per owner)
      prisma.stepLog.findMany({
        where: { ...kindWhere, doneAt: null, plannedHours: { gt: 0 } },
        select: { owner: true, startedAt: true, plannedHours: true },
      }),
    ]);

    const now = Date.now();
    const lateNow = open.filter((l) => now > l.startedAt.getTime() + l.plannedHours * HOUR);
    const lateNowBy = groupBy(lateNow, (l) => l.owner);
    const openBy = groupBy(open, (l) => l.owner);

    // ---- per owner (department) ----
    const owners = new Set([...done.map((l) => l.owner), ...open.map((l) => l.owner)]);
    const doneByOwner = groupBy(done, (l) => l.owner);
    const byOwner = [...owners]
      .map((owner) => ({
        owner,
        ...summarise(doneByOwner.get(owner) ?? []),
        openNow: openBy.get(owner)?.length ?? 0,
        lateNow: lateNowBy.get(owner)?.length ?? 0,
      }))
      .sort((a, b) => b.done - a.done);

    // ---- per step ----
    const byStep = [...groupBy(done, (l) => `${l.kind}|${l.stepNo}`).values()]
      .map((g) => ({
        kind: g[0].kind,
        stepNo: g[0].stepNo,
        stage: g[0].stage,
        stepName: g[0].stepName,
        owner: g[0].owner,
        planned: g[0].plannedHours,
        ...summarise(g),
      }))
      .sort((a, b) => a.kind.localeCompare(b.kind) * -1 || a.stepNo - b.stepNo);

    // ---- per person (who clicked Done) ----
    const byPerson = [
      ...groupBy(
        done.filter((l) => l.doneByName && l.doneByName !== 'System'),
        (l) => l.doneByName
      ).entries(),
    ]
      .map(([name, g]) => ({ name, ...summarise(g) }))
      .sort((a, b) => b.done - a.done);

    // ---- weekly trend: last 12 weeks (or the chosen period) ----
    const weeks = groupBy(done, (l) => weekOf(l.doneAt));
    let weekly = [...weeks.entries()]
      .map(([week, g]) => ({ week, ...summarise(g) }))
      .sort((a, b) => a.week.localeCompare(b.week));
    if (!q.from && !q.to) weekly = weekly.slice(-12);

    res.json({
      summary: { ...summarise(done), openNow: open.length, lateNow: lateNow.length },
      byOwner,
      byStep,
      byPerson,
      weekly,
    });
  })
);

export default router;
