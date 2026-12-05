// =============================================================================
// Lost Enquiry Register — every enquiry marked Lost at "Follow-up & decision",
// with the reason, plus win rate and breakdowns by reason and sales person.
// =============================================================================
import { useState } from 'react';
import { Download, Search } from 'lucide-react';
import { fmtDate, fmtNumber } from '../lib/format';
import { downloadCsv } from '../lib/csv';
import { Button, ErrorBox, KpiCard, PageHeader } from '../components/ui';
import HBarChart from '../components/HBarChart';
import { useFmsConfig, useLostRegister, useNow } from '../fms/hooks';
import OrderDrawer from '../fms/OrderDrawer';

export default function LostRegister() {
  const now = useNow();
  const cfg = useFmsConfig();
  const [f, setF] = useState({ reason: '', salesPerson: '', search: '', from: '', to: '' });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const lostQ = useLostRegister(f);
  const [drawerId, setDrawerId] = useState(null);

  if (cfg.isLoading || lostQ.isLoading)
    return <div className="h-96 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />;
  if (cfg.error || lostQ.error) return <ErrorBox>{(cfg.error || lostQ.error).message}</ErrorBox>;

  const config = cfg.data;
  const { lost, summary, byReason, bySalesPerson } = lostQ.data;

  const exportCsv = () =>
    downloadCsv(`lost-enquiries-${new Date().toISOString().slice(0, 10)}.csv`, lost, [
      ['No.', (o) => o.code],
      ['Enquiry date', (o) => fmtDate(o.createdAt)],
      ['Lost on', (o) => fmtDate(o.lostAt)],
      ['Party', (o) => o.party],
      ['Item', (o) => o.item],
      ['Packing', (o) => o.packing],
      ['Qty', (o) => o.qty],
      ['Unit', (o) => o.unit],
      ['Source', (o) => o.source],
      ['Sales person', (o) => o.salesPerson],
      ['Reason', (o) => o.lostReason],
      ['Remark', (o) => o.lostRemark],
    ]);

  return (
    <>
      <PageHeader
        title="Lost Enquiry Register"
        subtitle="Every enquiry marked Lost at the Follow-up & decision step, with its reason."
        actions={
          <Button variant="secondary" onClick={exportCsv} disabled={!lost.length}>
            <Download className="h-4 w-4" /> Export CSV
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <KpiCard label="Lost enquiries" value={summary.lost} sub="marked lost" tone="late" />
        <KpiCard label="Won" value={summary.won} sub="moved past the decision step" tone="ok" />
        <KpiCard label="Win rate" value={`${summary.winRate}%`} sub="won ÷ (won + lost)" />
        <KpiCard
          label="Top reason"
          value={<span className="text-lg">{summary.topReason ?? '—'}</span>}
          sub={summary.topReason ? `${summary.topReasonCount} enquiries` : 'no lost enquiries'}
        />
      </div>

      {/* Filters — date range and sales person also change the KPIs and charts */}
      <div className="card mt-5 flex flex-wrap items-end gap-3 p-4">
        <label className="w-[150px]">
          <span className="label">Enquiry from</span>
          <input
            type="date"
            className="input py-1.5"
            value={f.from}
            onChange={set('from')}
            max={f.to || undefined}
          />
        </label>
        <label className="w-[150px]">
          <span className="label">to</span>
          <input
            type="date"
            className="input py-1.5"
            value={f.to}
            onChange={set('to')}
            min={f.from || undefined}
          />
        </label>
        <label>
          <span className="label">Sales person</span>
          <select className="input py-1.5" value={f.salesPerson} onChange={set('salesPerson')}>
            <option value="">All</option>
            {config.salesPeople.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </label>
        {(f.from || f.to || f.salesPerson || f.reason || f.search) && (
          <Button
            variant="ghost"
            className="py-1.5"
            onClick={() => setF({ reason: '', salesPerson: '', search: '', from: '', to: '' })}
          >
            Clear filters
          </Button>
        )}
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-2">
        <div className="card p-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
            Lost by reason
          </h3>
          {byReason.length ? (
            <HBarChart
              data={byReason.map((r) => ({ label: r.reason, lost: r.count }))}
              series={[{ key: 'lost', name: 'Lost' }]}
            />
          ) : (
            <p className="py-10 text-center text-sm text-slate-500">No lost enquiries.</p>
          )}
        </div>
        <div className="card p-4">
          <h3 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
            Won vs lost by sales person
          </h3>
          {bySalesPerson.length ? (
            <HBarChart
              data={bySalesPerson.map((r) => ({ label: r.name, won: r.won, lost: r.lost }))}
              series={[
                { key: 'won', name: 'Won' },
                { key: 'lost', name: 'Lost' },
              ]}
            />
          ) : (
            <p className="py-10 text-center text-sm text-slate-500">No decisions yet.</p>
          )}
        </div>
      </div>

      <div className="card mt-5 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
          <h3 className="font-semibold text-slate-900 dark:text-white">
            Register <span className="text-sm font-normal text-slate-500">· {lost.length}</span>
          </h3>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <select
              className="input w-auto py-1.5"
              value={f.reason}
              onChange={set('reason')}
              aria-label="Reason"
            >
              <option value="">All reasons</option>
              {config.lostReasons.map((r) => (
                <option key={r}>{r}</option>
              ))}
            </select>
            <div className="relative min-w-[180px] flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className="input py-1.5 pl-8"
                placeholder="Party / item / remark"
                value={f.search}
                onChange={set('search')}
                aria-label="Search"
              />
            </div>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-2.5">No.</th>
                <th className="px-4 py-2.5">Lost on</th>
                <th className="px-4 py-2.5">Party</th>
                <th className="px-4 py-2.5">Item</th>
                <th className="px-4 py-2.5 text-right">Qty</th>
                <th className="px-4 py-2.5">Sales person</th>
                <th className="px-4 py-2.5">Reason</th>
                <th className="px-4 py-2.5">Remark</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {lost.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    Nothing matches these filters.
                  </td>
                </tr>
              )}
              {lost.map((o) => (
                <tr
                  key={o.id}
                  onClick={() => setDrawerId(o.id)}
                  className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <td className="whitespace-nowrap px-4 py-3 font-bold text-brand-600 dark:text-brand-400">
                    {o.code}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">{fmtDate(o.lostAt)}</td>
                  <td className="px-4 py-3">{o.party}</td>
                  <td className="px-4 py-3">{o.item}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-right">
                    {fmtNumber(o.qty)} {o.unit}
                  </td>
                  <td className="px-4 py-3">{o.salesPerson}</td>
                  <td className="px-4 py-3 font-medium">{o.lostReason}</td>
                  <td className="px-4 py-3 text-slate-500">{o.lostRemark || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <OrderDrawer
        orderId={drawerId}
        config={config}
        now={now}
        canAct={false}
        onAction={() => {}}
        onClose={() => setDrawerId(null)}
      />
    </>
  );
}
