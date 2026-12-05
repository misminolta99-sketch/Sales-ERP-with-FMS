// =============================================================================
// Transactions — the sales register.
//   Search, filters, sortable columns, pages of 50, add / edit, bulk actions,
//   CSV / Excel export. Delete (Admin only) has an Undo button for 9 seconds.
//   Viewer: read-only.  Sales: add, edit, bulk status.  Admin: everything.
// =============================================================================
import { useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Download,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import { canWrite, isAdmin } from '../lib/permissions';
import { fmtDate, fmtMoney, fmtNumber, STATUS_LABEL } from '../lib/format';
import {
  exportUrl,
  useDebounced,
  useTransactions,
  useTxActions,
  useTxOptions,
} from '../lib/salesHooks';
import { Badge, Button, ErrorBox, LinkButton, PageHeader } from '../components/ui';
import { useToast } from '../components/Toast';
import DateRange from '../components/DateRange';
import TxModal from '../components/TxModal';

const STATUS_TONE = { PENDING: 'soon', DISPATCHED: 'blue', DELIVERED: 'ok', CANCELLED: 'grey' };
const NO_FILTERS = {
  search: '',
  status: '',
  party: '',
  item: '',
  salesPerson: '',
  warehouse: '',
  from: '',
  to: '',
};

export default function Transactions() {
  const { user } = useAuth();
  const writer = canWrite(user);
  const admin = isAdmin(user);
  const toast = useToast();

  const [f, setF] = useState(NO_FILTERS);
  const [sort, setSort] = useState({ sort: 'date', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [selected, setSelected] = useState(() => new Set());
  const [editing, setEditing] = useState(null); // null | {} (new) | row

  const search = useDebounced(f.search);
  const params = { ...f, search, ...sort, page, pageSize };
  const q = useTransactions(params);
  const opts = useTxOptions();
  const act = useTxActions();
  const options = opts.data;

  const setFilter = (k) => (e) => {
    setF((x) => ({ ...x, [k]: e.target.value }));
    setPage(1);
    setSelected(new Set());
  };
  const hasFilters = Object.values(f).some(Boolean);
  const rows = useMemo(() => q.data?.rows ?? [], [q.data]);
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const toggleSort = (key) => {
    setSort((s) => ({ sort: key, dir: s.sort === key && s.dir === 'desc' ? 'asc' : 'desc' }));
    setPage(1);
  };
  const toggle = (id) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });

  /** Delete one or many, then offer Undo. */
  const deleteRows = (ids) => {
    const one = ids.length === 1;
    const run = one ? act.remove.mutateAsync(ids[0]) : act.bulkDelete.mutateAsync(ids);
    run
      .then((deleted) => {
        setSelected(new Set());
        toast.success(
          one
            ? `Deleted ${deleted[0].invoiceNo} · ${deleted[0].item}`
            : `Deleted ${deleted.length} entries`,
          {
            label: 'Undo',
            onClick: () =>
              act.restore
                .mutateAsync(deleted)
                .then(() => toast.success('Restored'))
                .catch((e) => toast.error(e.message)),
          }
        );
      })
      .catch((e) => toast.error(e.message));
  };

  const bulkSet = (field, value) => {
    if (!value) return;
    act.bulkUpdate
      .mutateAsync({ ids: [...selected], [field]: value })
      .then((r) => {
        toast.success(`Updated ${r.updated} entries`);
        setSelected(new Set());
      })
      .catch((e) => toast.error(e.message));
  };

  const exportParams = { ...f, search };
  const t = q.data?.totals;

  return (
    <>
      <PageHeader
        title="Transactions"
        subtitle="Sales register — every invoice line with party, item, warehouse and prices."
        actions={
          <>
            <LinkButton
              href={exportUrl('/transactions/export', { ...exportParams, format: 'csv' })}
              download
            >
              <Download className="h-4 w-4" /> CSV
            </LinkButton>
            <LinkButton
              href={exportUrl('/transactions/export', { ...exportParams, format: 'xlsx' })}
              download
            >
              <Download className="h-4 w-4" /> Excel
            </LinkButton>
            {writer && (
              <Button variant="accent" onClick={() => setEditing({})}>
                <Plus className="h-4 w-4" /> Add
              </Button>
            )}
          </>
        }
      />

      {/* ---------------- Filters ---------------- */}
      <div className="card flex flex-wrap items-end gap-3 p-4">
        <label className="min-w-[200px] flex-1">
          <span className="label">Search</span>
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="input py-1.5 pl-8"
              placeholder="Invoice, party, item, remarks…"
              value={f.search}
              onChange={setFilter('search')}
            />
          </div>
        </label>
        <DateRange
          value={{ from: f.from, to: f.to }}
          onChange={(r) => {
            setF((x) => ({ ...x, ...r }));
            setPage(1);
          }}
        />
        <FilterSelect
          label="Status"
          value={f.status}
          onChange={setFilter('status')}
          options={Object.entries(STATUS_LABEL)}
        />
        <FilterSelect
          label="Party"
          value={f.party}
          onChange={setFilter('party')}
          options={options?.parties}
          wide
        />
        <FilterSelect
          label="Item"
          value={f.item}
          onChange={setFilter('item')}
          options={options?.items}
        />
        <FilterSelect
          label="Sales person"
          value={f.salesPerson}
          onChange={setFilter('salesPerson')}
          options={options?.salesPeople}
        />
        <FilterSelect
          label="Warehouse"
          value={f.warehouse}
          onChange={setFilter('warehouse')}
          options={options?.warehouses}
        />
        {hasFilters && (
          <Button
            variant="ghost"
            className="py-1.5"
            onClick={() => {
              setF(NO_FILTERS);
              setPage(1);
            }}
          >
            <X className="h-4 w-4" /> Clear
          </Button>
        )}
      </div>

      {/* ---------------- Totals for everything matching ---------------- */}
      {t && (
        <div className="mt-3 flex flex-wrap gap-x-6 gap-y-1 px-1 text-sm text-slate-500">
          <span>
            <b className="text-slate-900 dark:text-white">{fmtNumber(q.data.total)}</b> entries
          </span>
          <span>
            Qty <b className="text-slate-900 dark:text-white">{fmtNumber(t.qty)}</b> kg
          </span>
          <span>
            Sales value <b className="text-slate-900 dark:text-white">{fmtMoney(t.value)}</b>
          </span>
          <span>
            Margin{' '}
            <b className={t.margin >= 0 ? 'text-green-700 dark:text-green-400' : 'text-red-600'}>
              {fmtMoney(t.margin)}
            </b>{' '}
            ({t.marginPct}%)
          </span>
          <span className="text-xs">
            Cancelled entries are not counted in qty / value / margin.
          </span>
        </div>
      )}

      {/* ---------------- Bulk actions ---------------- */}
      {writer && selected.size > 0 && (
        <div className="sticky top-16 z-20 mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-brand-200 bg-brand-50 px-4 py-2.5 text-sm dark:border-brand-900 dark:bg-brand-950/60">
          <b className="text-brand-900 dark:text-brand-100">{selected.size} selected</b>
          <select
            className="input w-auto py-1"
            value=""
            onChange={(e) => bulkSet('status', e.target.value)}
            aria-label="Set status"
          >
            <option value="">Set status…</option>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select
            className="input w-auto py-1"
            value=""
            onChange={(e) => bulkSet('salesPerson', e.target.value)}
            aria-label="Set sales person"
          >
            <option value="">Set sales person…</option>
            {options?.salesPeople?.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          {admin && (
            <Button
              variant="danger"
              className="px-3 py-1 text-xs"
              onClick={() => deleteRows([...selected])}
            >
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </Button>
          )}
          <Button
            variant="ghost"
            className="ml-auto px-3 py-1 text-xs"
            onClick={() => setSelected(new Set())}
          >
            Clear selection
          </Button>
        </div>
      )}

      {/* ---------------- Table ---------------- */}
      {q.error && (
        <div className="mt-3">
          <ErrorBox>{q.error.message}</ErrorBox>
        </div>
      )}
      <div className={`card mt-3 overflow-hidden ${q.isFetching ? 'opacity-80' : ''}`}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/50">
              <tr>
                {writer && (
                  <th className="w-10 px-3 py-2.5">
                    <input
                      type="checkbox"
                      aria-label="Select all on this page"
                      checked={allOnPage}
                      onChange={() =>
                        setSelected((s) => {
                          const n = new Set(s);
                          rows.forEach((r) => (allOnPage ? n.delete(r.id) : n.add(r.id)));
                          return n;
                        })
                      }
                    />
                  </th>
                )}
                {writer && <th className="w-16 px-1 py-2.5" aria-label="Actions" />}
                <Th k="date" sort={sort} onSort={toggleSort}>
                  Date
                </Th>
                <Th k="invoiceNo" sort={sort} onSort={toggleSort}>
                  Invoice
                </Th>
                <Th k="sellingParty" sort={sort} onSort={toggleSort}>
                  Party
                </Th>
                <Th k="item" sort={sort} onSort={toggleSort}>
                  Item
                </Th>
                <Th k="qty" sort={sort} onSort={toggleSort} right>
                  Qty (kg)
                </Th>
                <Th k="warehouse" sort={sort} onSort={toggleSort}>
                  Warehouse
                </Th>
                <Th k="sellingPrice" sort={sort} onSort={toggleSort} right>
                  Rate ₹
                </Th>
                <th className="px-3 py-2.5 text-right">Value</th>
                <th className="px-3 py-2.5 text-right">Margin</th>
                <Th k="salesPerson" sort={sort} onSort={toggleSort}>
                  Sales person
                </Th>
                <Th k="status" sort={sort} onSort={toggleSort}>
                  Status
                </Th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {q.isLoading &&
                Array.from({ length: 8 }, (_, i) => (
                  <tr key={i}>
                    <td colSpan={14} className="px-3 py-3">
                      <div className="h-4 animate-pulse rounded bg-slate-100 dark:bg-slate-800" />
                    </td>
                  </tr>
                ))}
              {!q.isLoading && rows.length === 0 && (
                <tr>
                  <td colSpan={14} className="px-4 py-12 text-center text-slate-500">
                    {hasFilters ? 'Nothing matches these filters.' : 'No transactions yet.'}
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr
                  key={r.id}
                  className={`align-top hover:bg-slate-50 dark:hover:bg-slate-800/40 ${selected.has(r.id) ? 'bg-brand-50/60 dark:bg-brand-950/30' : ''}`}
                >
                  {writer && (
                    <td className="px-3 py-2.5">
                      <input
                        type="checkbox"
                        checked={selected.has(r.id)}
                        onChange={() => toggle(r.id)}
                        aria-label={`Select ${r.invoiceNo}`}
                      />
                    </td>
                  )}
                  {writer && (
                    <td className="whitespace-nowrap px-1 py-1.5">
                      <button
                        onClick={() => setEditing(r)}
                        className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800"
                        aria-label={`Edit ${r.invoiceNo}`}
                        title="Edit"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      {admin && (
                        <button
                          onClick={() => deleteRows([r.id])}
                          className="rounded-lg p-1.5 text-slate-500 hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40"
                          aria-label={`Delete ${r.invoiceNo}`}
                          title="Delete"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </td>
                  )}
                  <td className="whitespace-nowrap px-3 py-2.5">{fmtDate(r.date)}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 font-semibold text-brand-700 dark:text-brand-300">
                    {r.invoiceNo}
                  </td>
                  <td className="min-w-[160px] px-3 py-2.5">
                    {r.sellingParty}
                    {r.transport && <div className="text-xs text-slate-500">{r.transport}</div>}
                  </td>
                  <td className="min-w-[140px] px-3 py-2.5">
                    {r.item}
                    {r.packing && (
                      <div className="whitespace-nowrap text-xs text-slate-500">{r.packing}</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                    {fmtNumber(r.qty, 3)}
                  </td>
                  <td className="px-3 py-2.5">{r.warehouse || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                    {r.sellingPrice ?? '—'}
                    {r.purchasePrice != null && (
                      <div className="text-xs text-slate-500">buy {r.purchasePrice}</div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5 text-right tabular-nums">
                    {r.value == null ? '—' : fmtMoney(r.value)}
                  </td>
                  <td
                    className={`whitespace-nowrap px-3 py-2.5 text-right tabular-nums ${
                      r.margin == null
                        ? ''
                        : r.margin >= 0
                          ? 'text-green-700 dark:text-green-400'
                          : 'text-red-600 dark:text-red-400'
                    }`}
                  >
                    {r.margin == null ? '—' : fmtMoney(r.margin)}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2.5">{r.salesPerson || '—'}</td>
                  <td className="px-3 py-2.5">
                    <Badge tone={STATUS_TONE[r.status]}>{STATUS_LABEL[r.status]}</Badge>
                    {r.remarks && (
                      <div
                        className="mt-0.5 max-w-[160px] truncate text-xs text-slate-500"
                        title={r.remarks}
                      >
                        {r.remarks}
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {q.data && q.data.total > 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3 text-sm dark:border-slate-800">
            <span className="text-slate-500">
              {(q.data.page - 1) * q.data.pageSize + 1}–
              {Math.min(q.data.page * q.data.pageSize, q.data.total)} of {fmtNumber(q.data.total)}
            </span>
            <div className="flex items-center gap-2">
              <select
                className="input w-auto py-1"
                value={pageSize}
                onChange={(e) => {
                  setPageSize(Number(e.target.value));
                  setPage(1);
                }}
                aria-label="Rows per page"
              >
                {[25, 50, 100, 200].map((n) => (
                  <option key={n} value={n}>
                    {n} / page
                  </option>
                ))}
              </select>
              <Button
                variant="secondary"
                className="px-2 py-1"
                disabled={page <= 1}
                onClick={() => setPage((p) => p - 1)}
                aria-label="Previous page"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-slate-600 dark:text-slate-300">
                Page {q.data.page} of {q.data.pages}
              </span>
              <Button
                variant="secondary"
                className="px-2 py-1"
                disabled={page >= q.data.pages}
                onClick={() => setPage((p) => p + 1)}
                aria-label="Next page"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </div>

      {editing && (
        <TxModal
          row={editing.id ? editing : null}
          options={options}
          mutation={editing.id ? act.update : act.create}
          onClose={() => setEditing(null)}
          onSaved={(r) =>
            toast.success(editing.id ? `Saved ${r.invoiceNo}` : `Added ${r.invoiceNo} · ${r.item}`)
          }
        />
      )}
    </>
  );
}

function Th({ k, sort, onSort, right, children }) {
  const active = sort.sort === k;
  const Icon = sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th
      className={`px-3 py-2.5 ${right ? 'text-right' : ''}`}
      aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
    >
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

function FilterSelect({ label, value, onChange, options, wide }) {
  return (
    <label className={wide ? 'min-w-[180px]' : ''}>
      <span className="label">{label}</span>
      <select className="input py-1.5" value={value} onChange={onChange}>
        <option value="">All</option>
        {options?.map((o) => {
          const [v, l] = Array.isArray(o) ? o : [o, o];
          return (
            <option key={v} value={v}>
              {l}
            </option>
          );
        })}
      </select>
    </label>
  );
}
