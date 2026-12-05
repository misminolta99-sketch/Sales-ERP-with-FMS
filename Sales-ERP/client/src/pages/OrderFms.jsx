// =============================================================================
// Order FMS page (Enquiry → Delivered)
//
// Everything about steps (names, owners, planned hours, Won/Lost, invoice) comes
// from GET /api/fms/config — nothing about the flow is written in this file.
// Data reloads every 60 s and the Late / Due soon labels re-calculate every minute.
// =============================================================================
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import { canWrite } from '../lib/permissions';
import { fmtDateTime, fmtNumber } from '../lib/format';
import { Badge, Button, ErrorBox, KpiCard, PageHeader } from '../components/ui';
import { useToast } from '../components/Toast';
import { useActiveOrders, useFmsConfig, useNow, useOrderActions } from '../fms/hooks';
import { liveStatus, openLog } from '../fms/status';
import OrderActions from '../fms/OrderActions';
import OrderDrawer from '../fms/OrderDrawer';
import { InvoiceModal, LostModal, NewEnquiryModal } from '../fms/OrderModals';

const RANK = { late: 0, soon: 1, ok: 2 };

export default function OrderFms() {
  const { user } = useAuth();
  const canAct = canWrite(user);
  const toast = useToast();
  const now = useNow();
  const cfg = useFmsConfig();
  const list = useActiveOrders();
  const { create, done, decide } = useOrderActions();

  // UI state
  const [stage, setStage] = useState(null); // selected stage card (index) or null = all
  const [filters, setFilters] = useState({ owner: '', status: '', salesPerson: '', search: '' });
  const [drawerId, setDrawerId] = useState(null);
  const [showNew, setShowNew] = useState(false);
  const [lostOrder, setLostOrder] = useState(null);
  const [invoiceOrder, setInvoiceOrder] = useState(null);
  const setFilter = (k) => (e) => setFilters((f) => ({ ...f, [k]: e.target.value }));

  const config = cfg.data;
  const orders = useMemo(() => list.data?.orders ?? [], [list.data]);

  // Each active order + its current step + live status, computed once per minute.
  const rows = useMemo(() => {
    if (!config) return [];
    return orders.map((o) => ({
      o,
      step: config.orderSteps[o.currentStep],
      st: liveStatus(o, now),
    }));
  }, [orders, config, now]);

  const visible = useMemo(() => {
    const q = filters.search.trim().toLowerCase();
    return rows
      .filter(({ o, step, st }) => {
        if (stage !== null && step.stageIndex !== stage) return false;
        if (filters.owner && step.owner !== filters.owner) return false;
        if (filters.status && st?.key !== filters.status) return false;
        if (filters.salesPerson && o.salesPerson !== filters.salesPerson) return false;
        if (q && !`${o.code} ${o.party} ${o.item} ${o.invoiceNo ?? ''}`.toLowerCase().includes(q))
          return false;
        return true;
      })
      .sort((a, b) => RANK[a.st?.key] - RANK[b.st?.key] || a.st?.due - b.st?.due);
  }, [rows, stage, filters]);

  const busy = done.isPending || decide.isPending;

  /** Row / drawer buttons. */
  const onAction = (action, order) => {
    const step = config.orderSteps[order.currentStep];
    if (action === 'lost') return setLostOrder(order);
    if (action === 'invoice') return setInvoiceOrder(order);
    if (action === 'won') {
      return decide.mutate(
        { order, decision: 'won' },
        {
          onSuccess: (o) =>
            toast.success(`${o.code} won — moved to ${config.orderSteps[o.currentStep].stage}`),
        }
      );
    }
    done.mutate(
      { order },
      {
        onSuccess: (o) =>
          toast.success(`${step.name} done for ${o.code} at ${fmtDateTime(Date.now())}`),
      }
    );
  };

  if (cfg.isLoading || list.isLoading) return <LoadingSkeleton />;
  if (cfg.error || list.error)
    return <ErrorBox>Could not load the FMS: {(cfg.error || list.error).message}</ErrorBox>;

  const s = list.data.summary;
  const lateNow = rows.filter((r) => r.st?.key === 'late').length;
  const owners = [...new Set(config.orderSteps.map((x) => x.owner))];

  return (
    <>
      <PageHeader
        title="Order FMS"
        subtitle={
          <>
            Every step has an owner and a planned time. <b>Done</b> stamps the date and time
            automatically, and anything past its planned time shows as <b>Late</b>.
          </>
        }
        actions={
          canAct && (
            <Button variant="accent" onClick={() => setShowNew(true)}>
              <Plus className="h-4 w-4" /> New Enquiry
            </Button>
          )
        }
      />

      {/* ---------------- KPIs ---------------- */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <KpiCard label="Active" value={s.active} sub="enquiries & orders in flow" />
        <KpiCard label="Late right now" value={lateNow} sub="past planned time" tone="late" />
        <KpiCard
          label="Steps on time"
          value={`${s.onTimePct}%`}
          sub={`${s.stepsOnTime} of ${s.stepsDone} steps`}
          tone="ok"
        />
        <KpiCard label="Delivered" value={s.completed} sub="completed orders" />
        <KpiCard
          label="Lost enquiries"
          value={s.lost}
          sub={
            <Link
              to="/lost"
              className="font-medium text-brand-600 hover:underline dark:text-brand-400"
            >
              View register →
            </Link>
          }
        />
      </div>

      {/* ---------------- Stage cards ---------------- */}
      <div className="-mx-1 mt-5 flex gap-2.5 overflow-x-auto px-1 pb-3">
        {config.orderStages.map((stg, i) => {
          const inStage = rows.filter((r) => r.step.stageIndex === i);
          const late = inStage.filter((r) => r.st?.key === 'late').length;
          const selected = stage === i;
          return (
            <button
              key={stg.name}
              onClick={() => setStage(selected ? null : i)}
              className={`relative min-w-[128px] flex-1 rounded-xl border bg-white p-3 text-left transition hover:border-brand-500 dark:bg-slate-900 ${
                selected
                  ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600 dark:bg-brand-950/40'
                  : 'border-slate-200 dark:border-slate-800'
              }`}
              aria-pressed={selected}
            >
              {late > 0 && (
                <span className="absolute right-2.5 top-2.5 rounded-full bg-red-100 px-2 py-0.5 text-[10.5px] font-bold text-red-700 dark:bg-red-900/50 dark:text-red-300">
                  {late} late
                </span>
              )}
              <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                Stage {i + 1}
              </div>
              <div className="mt-0.5 text-[13.5px] font-bold text-slate-900 dark:text-white">
                {stg.name}
              </div>
              <div className="mt-2 text-3xl font-extrabold leading-none text-slate-900 dark:text-white">
                {inStage.length}
              </div>
              <div className="mt-2 truncate text-[11.5px] text-slate-500">
                {stg.owners.join(', ')}
              </div>
            </button>
          );
        })}
      </div>

      {/* ---------------- Table ---------------- */}
      <div className="card mt-2 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
          <h3 className="font-semibold text-slate-900 dark:text-white">
            {stage === null ? 'All active orders' : config.orderStages[stage].name}{' '}
            <span className="text-sm font-normal text-slate-500">· {visible.length}</span>
          </h3>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <select
              className="input w-auto py-1.5"
              value={filters.owner}
              onChange={setFilter('owner')}
              aria-label="Owner"
            >
              <option value="">All owners</option>
              {owners.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            <select
              className="input w-auto py-1.5"
              value={filters.status}
              onChange={setFilter('status')}
              aria-label="Status"
            >
              <option value="">All statuses</option>
              <option value="late">Late only</option>
              <option value="soon">Due soon</option>
              <option value="ok">On time</option>
            </select>
            <select
              className="input w-auto py-1.5"
              value={filters.salesPerson}
              onChange={setFilter('salesPerson')}
              aria-label="Sales person"
            >
              <option value="">All sales persons</option>
              {config.salesPeople.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <div className="relative min-w-[180px] flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className="input py-1.5 pl-8"
                placeholder="Party / item / no."
                value={filters.search}
                onChange={setFilter('search')}
                aria-label="Search"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-2.5">No.</th>
                <th className="px-4 py-2.5">Party</th>
                <th className="px-4 py-2.5">Item</th>
                <th className="px-4 py-2.5">Stage · Current step</th>
                <th className="px-4 py-2.5">Owner</th>
                <th className="px-4 py-2.5">Planned by</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visible.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    No orders here.
                  </td>
                </tr>
              )}
              {visible.map(({ o, step, st }) => (
                <tr
                  key={o.id}
                  onClick={() => setDrawerId(o.id)}
                  className="cursor-pointer align-top hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <td className="px-4 py-3">
                    <span className="whitespace-nowrap font-bold text-brand-600 dark:text-brand-400">
                      {o.code}
                    </span>
                    {o.invoiceNo && <div className="text-xs text-slate-500">{o.invoiceNo}</div>}
                  </td>
                  <td className="min-w-[180px] px-4 py-3">
                    {o.party}
                    <div className="text-xs text-slate-500">
                      {o.source} · {o.salesPerson}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    {o.item}
                    <div className="text-xs text-slate-500">
                      {o.packing} {o.qty != null && `· ${fmtNumber(o.qty)} ${o.unit}`}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="text-xs text-slate-500">{step.stage}</div>
                    <div className="font-semibold">{step.name}</div>
                  </td>
                  <td className="px-4 py-3">{step.owner}</td>
                  <td className="whitespace-nowrap px-4 py-3">
                    {fmtDateTime(st?.due)}
                    <div className="text-xs text-slate-500">
                      {openLog(o)?.plannedHours}h planned
                    </div>
                  </td>
                  <td className="px-4 py-3">{st && <Badge tone={st.key}>{st.label}</Badge>}</td>
                  <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                    {canAct && (
                      <div className="flex justify-end">
                        <OrderActions order={o} step={step} onAction={onAction} busy={busy} />
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <OrderDrawer
        orderId={drawerId}
        initial={orders.find((o) => o.id === drawerId)}
        config={config}
        now={now}
        canAct={canAct}
        onAction={onAction}
        busy={busy}
        onClose={() => setDrawerId(null)}
      />
      <NewEnquiryModal
        open={showNew}
        config={config}
        mutation={create}
        onClose={() => {
          setShowNew(false);
          setStage(null);
        }}
      />
      <LostModal
        order={lostOrder}
        config={config}
        mutation={decide}
        onClose={() => setLostOrder(null)}
      />
      <InvoiceModal order={invoiceOrder} mutation={done} onClose={() => setInvoiceOrder(null)} />
    </>
  );
}

function LoadingSkeleton() {
  return (
    <div className="space-y-4">
      <div className="h-8 w-48 animate-pulse rounded bg-slate-200 dark:bg-slate-800" />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="h-24 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
        ))}
      </div>
      <div className="h-96 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
    </div>
  );
}
