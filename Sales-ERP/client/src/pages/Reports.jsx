// =============================================================================
// Reports — totals grouped by party, item, sales person, warehouse, transport
// or month. Click a column to sort. Export as CSV or Excel (with a TOTAL row).
// =============================================================================
import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, Download } from 'lucide-react';
import { fmtMoney, fmtMonth, fmtNumber, fmtDate, STATUS_LABEL } from '../lib/format';
import { presetRange } from '../lib/dates';
import { exportUrl, useReport } from '../lib/salesHooks';
import { ErrorBox, LinkButton, PageHeader } from '../components/ui';
import DateRange from '../components/DateRange';

const TYPES = [
  ['party', 'Party wise'],
  ['item', 'Item wise'],
  ['salesperson', 'Sales person wise'],
  ['warehouse', 'Warehouse wise'],
  ['transport', 'Transport wise'],
  ['month', 'Monthly'],
];

const COLS = [
  ['invoices', 'Invoices'],
  ['qty', 'Qty (kg)'],
  ['value', 'Sales value'],
  ['cost', 'Purchase cost'],
  ['margin', 'Margin'],
  ['marginPct', 'Margin %'],
  ['pending', 'Pending'],
];

export default function Reports() {
  const [type, setType] = useState('party');
  const [range, setRange] = useState(() => presetRange('fy'));
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState(null); // {key, dir} or null = server order
  const params = { ...range, status };
  const q = useReport(type, params);
  const d = q.data;

  const rows = useMemo(() => {
    if (!d) return [];
    if (!sort) return d.rows;
    const dir = sort.dir === 'asc' ? 1 : -1;
    return [...d.rows].sort((a, b) =>
      sort.key === 'key'
        ? a.key.localeCompare(b.key) * dir
        : ((a[sort.key] ?? 0) - (b[sort.key] ?? 0)) * dir
    );
  }, [d, sort]);

  const label = (k) => (type === 'month' && k !== '—' ? fmtMonth(k) : k);
  const onSort = (key) =>
    setSort((s) => ({ key, dir: s?.key === key && s.dir === 'desc' ? 'asc' : 'desc' }));
  const t = d?.totals;

  return (
    <>
      <PageHeader
        title="Reports"
        subtitle="Totals grouped the way you need. Cancelled entries are not counted in quantity or money."
        actions={
          <>
            <LinkButton href={exportUrl(`/reports/${type}`, { ...params, format: 'csv' })} download>
              <Download className="h-4 w-4" /> CSV
            </LinkButton>
            <LinkButton
              href={exportUrl(`/reports/${type}`, { ...params, format: 'xlsx' })}
              download
            >
              <Download className="h-4 w-4" /> Excel
            </LinkButton>
          </>
        }
      />

      {/* Report type tabs */}
      <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist">
        {TYPES.map(([k, l]) => (
          <button
            key={k}
            role="tab"
            aria-selected={type === k}
            onClick={() => {
              setType(k);
              setSort(null);
            }}
            className={`whitespace-nowrap rounded-lg px-3.5 py-2 text-sm font-medium transition ${
              type === k
                ? 'bg-brand-700 text-white'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            {l}
          </button>
        ))}
      </div>

      <div className="card mt-3 flex flex-wrap items-end gap-3 p-4">
        <DateRange value={range} onChange={setRange} />
        <label>
          <span className="label">Status</span>
          <select
            className="input py-1.5"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="">All</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
      </div>

      {q.error && (
        <div className="mt-3">
          <ErrorBox>{q.error.message}</ErrorBox>
        </div>
      )}
      <div className={`card mt-3 overflow-hidden ${q.isFetching ? 'opacity-80' : ''}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/50">
              <tr>
                <SortTh k="key" sort={sort} onSort={onSort}>
                  {d?.label ?? 'Name'}
                </SortTh>
                {COLS.map(([k, l]) => (
                  <SortTh key={k} k={k} sort={sort} onSort={onSort} right>
                    {l}
                  </SortTh>
                ))}
                <th className="px-4 py-2.5">Last entry</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 tabular-nums dark:divide-slate-800">
              {!d &&
                Array.from({ length: 6 }, (_, i) => (
                  <tr key={i}>
                    <td colSpan={9} className="px-4 py-3">
                      <div className="h-4 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                    </td>
                  </tr>
                ))}
              {d && rows.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-slate-500">
                    No entries in this period.
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.key} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2.5 font-medium text-slate-900 dark:text-white">
                    {label(r.key)}
                  </td>
                  <td className="px-4 py-2.5 text-right">{r.invoices}</td>
                  <td className="px-4 py-2.5 text-right">{fmtNumber(r.qty)}</td>
                  <td className="px-4 py-2.5 text-right">{fmtMoney(r.value)}</td>
                  <td className="px-4 py-2.5 text-right">{fmtMoney(r.cost)}</td>
                  <td
                    className={`px-4 py-2.5 text-right ${r.margin >= 0 ? 'text-green-700 dark:text-green-400' : 'text-red-600 dark:text-red-400'}`}
                  >
                    {fmtMoney(r.margin)}
                  </td>
                  <td className="px-4 py-2.5 text-right">{r.marginPct}%</td>
                  <td
                    className={`px-4 py-2.5 text-right ${r.pending ? 'text-amber-700 dark:text-amber-400' : 'text-slate-400'}`}
                  >
                    {r.pending}
                  </td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">
                    {fmtDate(r.lastDate)}
                  </td>
                </tr>
              ))}
            </tbody>
            {t && rows.length > 0 && (
              <tfoot className="border-t-2 border-slate-200 bg-slate-50 font-semibold tabular-nums dark:border-slate-700 dark:bg-slate-800/50">
                <tr>
                  <td className="px-4 py-2.5">Total ({rows.length})</td>
                  <td className="px-4 py-2.5 text-right">
                    {rows.reduce((a, r) => a + r.invoices, 0)}
                  </td>
                  <td className="px-4 py-2.5 text-right">{fmtNumber(t.qty)}</td>
                  <td className="px-4 py-2.5 text-right">{fmtMoney(t.value)}</td>
                  <td className="px-4 py-2.5 text-right">{fmtMoney(t.cost)}</td>
                  <td className="px-4 py-2.5 text-right">{fmtMoney(t.margin)}</td>
                  <td className="px-4 py-2.5 text-right">{t.marginPct}%</td>
                  <td className="px-4 py-2.5 text-right">
                    {rows.reduce((a, r) => a + r.pending, 0)}
                  </td>
                  <td />
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </>
  );
}

function SortTh({ k, sort, onSort, right, children }) {
  const active = sort?.key === k;
  const Icon = sort?.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th className={`px-4 py-2.5 ${right ? 'text-right' : ''}`}>
      <button
        onClick={() => onSort(k)}
        className={`inline-flex items-center gap-1 uppercase hover:text-slate-900 dark:hover:text-white ${active ? 'text-slate-900 dark:text-white' : ''}`}
      >
        {children}
        {active && <Icon className="h-3 w-3" />}
      </button>
    </th>
  );
}
