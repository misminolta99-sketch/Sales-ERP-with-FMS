// =============================================================================
// Dashboard — sales KPIs and charts from the Transactions register.
// Sales value = qty × selling price; margin = qty × (selling − purchase).
// Cancelled invoices are not counted in money totals.
// =============================================================================
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../auth/useAuth';
import { fmtInrShort, fmtMonth, fmtNumber, fmtMoney } from '../lib/format';
import { presetRange } from '../lib/dates';
import { useDashboard } from '../lib/salesHooks';
import { ErrorBox, KpiCard, PageHeader } from '../components/ui';
import DateRange from '../components/DateRange';
import HBarChart, { VBarChart } from '../components/HBarChart';

// Status colours are reserved for status — each also has its label and count.
const STATUS = [
  ['PENDING', 'Pending', 'bg-amber-500'],
  ['DISPATCHED', 'Dispatched', 'bg-brand-600'],
  ['DELIVERED', 'Delivered', 'bg-green-600'],
  ['CANCELLED', 'Cancelled', 'bg-slate-400'],
];

export default function Dashboard() {
  const { user } = useAuth();
  const [range, setRange] = useState(() => presetRange('fy'));
  const q = useDashboard(range);
  const d = q.data;

  return (
    <>
      <PageHeader
        title="Dashboard"
        subtitle={`Welcome, ${user.name}. Figures from the Transactions register.`}
        actions={<DateRange value={range} onChange={setRange} />}
      />

      {q.error && <ErrorBox>{q.error.message}</ErrorBox>}
      {!d ? (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-6">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
          ))}
        </div>
      ) : (
        <div className={q.isFetching ? 'opacity-70 transition-opacity' : ''}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <KpiCard
              label="Invoices"
              value={fmtNumber(d.kpis.invoices)}
              sub={`${d.kpis.entries} entries`}
            />
            <KpiCard label="Quantity" value={fmtNumber(d.kpis.qty)} sub="kg (excl. cancelled)" />
            <KpiCard
              label="Sales value"
              value={fmtInrShort(d.kpis.value)}
              sub={fmtMoney(d.kpis.value)}
            />
            <KpiCard
              label="Margin"
              value={fmtInrShort(d.kpis.margin)}
              sub={`${d.kpis.marginPct}% of sales`}
              tone={d.kpis.margin >= 0 ? 'ok' : 'late'}
            />
            <KpiCard
              label="Pending"
              value={d.kpis.pending}
              sub={`${d.kpis.dispatched} dispatched`}
            />
            <KpiCard
              label="Delivered"
              value={d.kpis.delivered}
              sub={`${d.kpis.cancelled} cancelled`}
            />
          </div>

          {d.kpis.entries === 0 ? (
            <div className="card mt-5 px-6 py-14 text-center text-sm text-slate-500">
              No transactions in this period.{' '}
              <Link
                to="/transactions"
                className="font-medium text-brand-600 hover:underline dark:text-brand-400"
              >
                Go to Transactions →
              </Link>
            </div>
          ) : (
            <div className="mt-5 grid gap-5 lg:grid-cols-2">
              <div className="card p-4 lg:col-span-2">
                <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">
                  Sales value by month
                </h3>
                <VBarChart
                  data={d.byMonth.map((m) => ({ ...m, label: fmtMonth(m.month) }))}
                  dataKey="value"
                  name="Sales value"
                  format={fmtInrShort}
                  extra={(p) => `${fmtNumber(p.qty)} kg`}
                />
              </div>
              <div className="card p-4">
                <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">
                  Top parties by sales value
                </h3>
                <HBarChart
                  data={d.topParties.map((p) => ({ label: p.name, value: p.value }))}
                  series={[{ key: 'value', name: 'Sales value', color: 'primary' }]}
                  format={fmtInrShort}
                  labelWidth={170}
                />
              </div>
              <div className="card p-4">
                <h3 className="mb-2 text-sm font-semibold text-slate-900 dark:text-white">
                  Top items by quantity (kg)
                </h3>
                <HBarChart
                  data={d.topItems.map((p) => ({ label: p.name, qty: p.qty }))}
                  series={[{ key: 'qty', name: 'Quantity (kg)', color: 'primary' }]}
                  format={(v) => fmtNumber(v)}
                  labelWidth={120}
                />
              </div>
              <div className="card p-4 lg:col-span-2">
                <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
                  Status of entries
                </h3>
                <StatusSplit split={d.statusSplit} />
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
}

function StatusSplit({ split }) {
  const total = split.reduce((a, s) => a + s.count, 0) || 1;
  return (
    <>
      <div className="flex h-3 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
        {STATUS.map(([key, , color]) => {
          const n = split.find((s) => s.status === key)?.count ?? 0;
          return n ? (
            <div key={key} className={color} style={{ width: `${(n / total) * 100}%` }} />
          ) : null;
        })}
      </div>
      <ul className="mt-3 grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {STATUS.map(([key, label, color]) => {
          const n = split.find((s) => s.status === key)?.count ?? 0;
          return (
            <li key={key} className="flex items-center gap-2">
              <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${color}`} />
              <span className="text-slate-600 dark:text-slate-300">{label}</span>
              <b className="ml-auto text-slate-900 dark:text-white">{n}</b>
              <span className="w-10 text-right text-xs text-slate-500">
                {Math.round((n / total) * 100)}%
              </span>
            </li>
          );
        })}
      </ul>
    </>
  );
}
