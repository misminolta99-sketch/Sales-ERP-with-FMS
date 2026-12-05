// =============================================================================
// Warehouse — how much moved out of each warehouse, and what is still pending
// dispatch, with an item-wise breakdown. Cancelled entries are left out.
// =============================================================================
import { useState } from 'react';
import { Download, Warehouse as WarehouseIcon } from 'lucide-react';
import { fmtInrShort, fmtNumber } from '../lib/format';
import { presetRange } from '../lib/dates';
import { downloadCsv } from '../lib/csv';
import { useWarehouse } from '../lib/salesHooks';
import { Button, ErrorBox, KpiCard, PageHeader } from '../components/ui';
import DateRange from '../components/DateRange';

export default function Warehouse() {
  const [range, setRange] = useState(() => presetRange('fy'));
  const [picked, setPicked] = useState(null); // warehouse name or null = all
  const q = useWarehouse(range);
  const d = q.data;
  const shown = d ? d.warehouses.filter((w) => !picked || w.warehouse === picked) : [];

  const exportCsv = () =>
    downloadCsv(
      `warehouse-items-${range.from || 'all'}-${range.to || 'all'}.csv`,
      d.warehouses.flatMap((w) => w.items.map((i) => ({ warehouse: w.warehouse, ...i }))),
      [
        ['Warehouse', (r) => r.warehouse],
        ['Item', (r) => r.item],
        ['Entries', (r) => r.entries],
        ['Total qty (kg)', (r) => r.qty],
        ['Pending (kg)', (r) => r.pendingQty],
        ['Dispatched (kg)', (r) => r.dispatchedQty],
        ['Delivered (kg)', (r) => r.deliveredQty],
      ]
    );

  return (
    <>
      <PageHeader
        title="Warehouse"
        subtitle="Quantity moved from each warehouse, and what is still waiting to be dispatched."
        actions={
          <>
            <DateRange value={range} onChange={setRange} />
            <Button variant="secondary" onClick={exportCsv} disabled={!d?.warehouses.length}>
              <Download className="h-4 w-4" /> Export CSV
            </Button>
          </>
        }
      />
      {q.error && <ErrorBox>{q.error.message}</ErrorBox>}
      {!d ? (
        <div className="h-64 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
      ) : (
        <div className={q.isFetching ? 'opacity-70' : ''}>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
            <KpiCard
              label="Total quantity"
              value={`${fmtNumber(d.totalQty)}`}
              sub="kg, all warehouses"
            />
            <KpiCard
              label="Pending dispatch"
              value={fmtNumber(d.pendingQty)}
              sub="kg not yet dispatched"
              tone={d.pendingQty ? 'late' : undefined}
            />
            <KpiCard
              label="Warehouses"
              value={d.warehouses.length}
              sub="with entries in this period"
            />
          </div>

          {/* One card per warehouse — click to show only its items */}
          <div className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {d.warehouses.map((w) => {
              const sel = picked === w.warehouse;
              return (
                <button
                  key={w.warehouse}
                  onClick={() => setPicked(sel ? null : w.warehouse)}
                  aria-pressed={sel}
                  className={`card p-4 text-left transition hover:border-brand-500 ${sel ? 'border-brand-600 ring-1 ring-brand-600' : ''}`}
                >
                  <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                    <WarehouseIcon className="h-4 w-4 text-brand-600 dark:text-brand-400" />{' '}
                    {w.warehouse}
                  </div>
                  <div className="mt-2 text-2xl font-bold text-slate-900 dark:text-white">
                    {fmtNumber(w.qty)}{' '}
                    <span className="text-sm font-normal text-slate-500">kg</span>
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    {w.invoices} invoices · {fmtInrShort(w.value)}
                  </div>
                  <dl className="mt-3 grid grid-cols-3 gap-1 text-xs">
                    <Mini label="Pending" value={w.pendingQty} warn />
                    <Mini label="Dispatched" value={w.dispatchedQty} />
                    <Mini label="Delivered" value={w.deliveredQty} />
                  </dl>
                </button>
              );
            })}
            {d.warehouses.length === 0 && (
              <div className="card col-span-full px-6 py-12 text-center text-sm text-slate-500">
                No entries in this period.
              </div>
            )}
          </div>

          {/* Item breakdown */}
          {shown.map((w) => (
            <div key={w.warehouse} className="card mt-5 overflow-hidden">
              <h3 className="border-b border-slate-200 px-4 py-3 font-semibold text-slate-900 dark:border-slate-800 dark:text-white">
                {w.warehouse}{' '}
                <span className="text-sm font-normal text-slate-500">· {w.items.length} items</span>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-sm">
                  <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/50">
                    <tr>
                      <th className="px-4 py-2">Item</th>
                      <th className="px-4 py-2 text-right">Entries</th>
                      <th className="px-4 py-2 text-right">Total kg</th>
                      <th className="px-4 py-2 text-right">Pending kg</th>
                      <th className="px-4 py-2 text-right">Dispatched kg</th>
                      <th className="px-4 py-2 text-right">Delivered kg</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
                    {w.items.map((i) => (
                      <tr key={i.item}>
                        <td className="px-4 py-2 font-medium">{i.item}</td>
                        <td className="px-4 py-2 text-right">{i.entries}</td>
                        <td className="px-4 py-2 text-right">{fmtNumber(i.qty)}</td>
                        <td
                          className={`px-4 py-2 text-right ${i.pendingQty ? 'font-semibold text-amber-700 dark:text-amber-400' : 'text-slate-400'}`}
                        >
                          {fmtNumber(i.pendingQty)}
                        </td>
                        <td className="px-4 py-2 text-right">{fmtNumber(i.dispatchedQty)}</td>
                        <td className="px-4 py-2 text-right">{fmtNumber(i.deliveredQty)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function Mini({ label, value, warn }) {
  return (
    <div>
      <dt className="text-slate-500">{label}</dt>
      <dd
        className={`font-semibold ${warn && value ? 'text-amber-700 dark:text-amber-400' : 'text-slate-800 dark:text-slate-200'}`}
      >
        {fmtNumber(value)}
      </dd>
    </div>
  );
}
