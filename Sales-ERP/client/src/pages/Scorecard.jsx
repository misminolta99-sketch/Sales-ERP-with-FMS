// =============================================================================
// Scorecard — how often each step is finished on time, worked out from the
// step history (who clicked Done, when, and the planned hours).
//   By owner (department), by person, by step, and a weekly trend.
// =============================================================================
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../lib/api';
import { qs } from '../lib/salesHooks';
import { Badge, ErrorBox, KpiCard, PageHeader } from '../components/ui';
import DateRange from '../components/DateRange';
import HBarChart, { LineTrend } from '../components/HBarChart';

const KINDS = [
  ['all', 'Orders + complaints'],
  ['order', 'Orders'],
  ['complaint', 'Complaints'],
];

/** On-time % with a word, not just a colour: Good ≥ 90, Watch 70–90, Poor < 70. */
function PctBadge({ pct, done }) {
  if (!done) return <span className="text-slate-400">—</span>;
  const tone = pct >= 90 ? 'ok' : pct >= 70 ? 'soon' : 'late';
  const word = pct >= 90 ? 'Good' : pct >= 70 ? 'Watch' : 'Poor';
  return (
    <Badge tone={tone}>
      {pct}% · {word}
    </Badge>
  );
}

const fmtH = (h) => (h ? `${h}h` : '—');
const fmtWeek = (w) =>
  new Date(`${w}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    timeZone: 'UTC',
  });

export default function Scorecard() {
  const [kind, setKind] = useState('all');
  const [range, setRange] = useState({ from: '', to: '' });
  const params = qs({ kind, ...range });
  const q = useQuery({
    queryKey: ['fms', 'stats', params],
    queryFn: () => api.get(`/fms/stats?${params}`),
    refetchInterval: 60_000,
    placeholderData: (p) => p,
  });
  const d = q.data;

  return (
    <>
      <PageHeader
        title="Scorecard"
        subtitle="On-time performance from every step marked Done. A step is on time if it was done within its planned hours."
        actions={<DateRange value={range} onChange={setRange} />}
      />

      <div
        className="mb-4 flex rounded-xl bg-slate-200/70 p-1 sm:inline-flex dark:bg-slate-800"
        role="tablist"
      >
        {KINDS.map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={kind === k}
            onClick={() => setKind(k)}
            className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition sm:flex-none ${
              kind === k
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      {q.error && <ErrorBox>{q.error.message}</ErrorBox>}
      {!d ? (
        <div className="h-72 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
      ) : (
        <div className={`space-y-5 ${q.isFetching ? 'opacity-80' : ''}`}>
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            <KpiCard
              label="On time"
              value={d.summary.done ? `${d.summary.pct}%` : '—'}
              sub={`${d.summary.onTime} of ${d.summary.done} steps`}
              tone={
                d.summary.pct >= 90
                  ? 'ok'
                  : d.summary.pct < 70 && d.summary.done
                    ? 'late'
                    : undefined
              }
            />
            <KpiCard
              label="Steps done"
              value={d.summary.done}
              sub={`avg ${fmtH(d.summary.avgActual)} per step`}
            />
            <KpiCard
              label="Finished late"
              value={d.summary.late}
              sub={d.summary.late ? `late by ${fmtH(d.summary.avgLateBy)} on average` : 'none'}
              tone={d.summary.late ? 'late' : undefined}
            />
            <KpiCard
              label="Late right now"
              value={d.summary.lateNow}
              sub={`${d.summary.openNow} steps running`}
              tone={d.summary.lateNow ? 'late' : undefined}
            />
          </div>

          {d.summary.done === 0 ? (
            <div className="card px-6 py-14 text-center text-sm text-slate-500">
              No steps have been marked Done in this period yet. The scorecard fills in as your team
              clicks Done in Order FMS and Complaints.
            </div>
          ) : (
            <>
              <div className="grid gap-5 lg:grid-cols-2">
                <div className="card p-4">
                  <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">
                    Weekly on-time %
                  </h3>
                  <LineTrend
                    data={d.weekly.map((w) => ({ ...w, label: fmtWeek(w.week) }))}
                    dataKey="pct"
                    name="On time"
                    format={(v) => `${v}%`}
                    extra={(p) => `${p.done} steps`}
                    domain={[0, 100]}
                  />
                  <p className="mt-1 text-xs text-slate-500">
                    Each point is one week (Monday–Sunday).
                  </p>
                </div>
                <div className="card p-4">
                  <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">
                    On-time % by owner
                  </h3>
                  <HBarChart
                    data={d.byOwner
                      .filter((o) => o.done)
                      .map((o) => ({ label: o.owner, pct: o.pct }))}
                    series={[{ key: 'pct', name: 'On time %', color: 'primary' }]}
                    format={(v) => `${v}%`}
                    labelWidth={90}
                  />
                </div>
              </div>

              <Table
                title="By owner (department)"
                head={[
                  'Owner',
                  'Done',
                  'On time',
                  'Late',
                  'On-time %',
                  'Avg late by',
                  'Running now',
                  'Late now',
                ]}
                rows={d.byOwner.map((o) => [
                  <b key="o">{o.owner}</b>,
                  o.done,
                  o.onTime,
                  o.late,
                  <PctBadge key="p" pct={o.pct} done={o.done} />,
                  fmtH(o.avgLateBy),
                  o.openNow,
                  <span
                    key="l"
                    className={
                      o.lateNow ? 'font-semibold text-red-600 dark:text-red-400' : 'text-slate-400'
                    }
                  >
                    {o.lateNow}
                  </span>,
                ])}
              />

              <Table
                title="By person (who clicked Done)"
                head={['Person', 'Done', 'On time', 'Late', 'On-time %', 'Avg late by']}
                rows={d.byPerson.map((p) => [
                  <b key="n">{p.name}</b>,
                  p.done,
                  p.onTime,
                  p.late,
                  <PctBadge key="p" pct={p.pct} done={p.done} />,
                  fmtH(p.avgLateBy),
                ])}
                empty="Nobody has marked steps Done yet."
              />

              <Table
                title="By step"
                head={[
                  'Step',
                  'Owner',
                  'Planned',
                  'Avg actual',
                  'Done',
                  'On-time %',
                  'Avg late by',
                ]}
                rows={d.byStep.map((s) => [
                  <div key="s">
                    <div className="font-medium text-slate-900 dark:text-white">{s.stepName}</div>
                    <div className="text-xs text-slate-500">
                      {s.kind === 'ORDER' ? 'Order' : 'Complaint'} · {s.stage}
                    </div>
                  </div>,
                  s.owner,
                  fmtH(s.planned),
                  <span
                    key="a"
                    className={s.avgActual > s.planned ? 'text-red-600 dark:text-red-400' : ''}
                  >
                    {fmtH(s.avgActual)}
                  </span>,
                  s.done,
                  <PctBadge key="p" pct={s.pct} done={s.done} />,
                  fmtH(s.avgLateBy),
                ])}
              />
            </>
          )}
        </div>
      )}
    </>
  );
}

function Table({ title, head, rows, empty = 'No data.' }) {
  return (
    <div className="card overflow-hidden">
      <h3 className="border-b border-slate-200 px-4 py-3 font-semibold text-slate-900 dark:border-slate-800 dark:text-white">
        {title}
      </h3>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[640px] text-sm">
          <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/50">
            <tr>
              {head.map((h, i) => (
                <th key={h} className={`px-4 py-2.5 ${i > 0 ? 'text-right' : ''}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
            {rows.length === 0 && (
              <tr>
                <td colSpan={head.length} className="px-4 py-8 text-center text-slate-500">
                  {empty}
                </td>
              </tr>
            )}
            {rows.map((cells, r) => (
              <tr key={r} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                {cells.map((c, i) => (
                  <td key={i} className={`px-4 py-2.5 ${i > 0 ? 'text-right' : ''}`}>
                    {c}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
