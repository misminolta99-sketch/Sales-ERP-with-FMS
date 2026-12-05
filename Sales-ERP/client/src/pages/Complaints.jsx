// =============================================================================
// Complaints — customer complaints moving through their steps.
// The MD decision (Critical / Normal) is for Admin users only; Critical makes
// the investigation step 24 h instead of 48 h. Steps come from /api/fms/config.
// =============================================================================
import { useMemo, useState } from 'react';
import { QrCode, Search } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import { canWrite, isAdmin as isAdminUser } from '../lib/permissions';
import { fmtDateTime } from '../lib/format';
import { Badge, Button, ErrorBox, KpiCard, PageHeader } from '../components/ui';
import { useToast } from '../components/Toast';
import { useComplaintActions, useComplaints, useFmsConfig, useNow } from '../fms/hooks';
import { liveStatus, stepsFor } from '../fms/status';
import { ComplaintActions, ComplaintDrawer, PriorityBadge } from '../fms/ComplaintParts';
import QrModal from '../fms/QrModal';

const RANK = { late: 0, soon: 1, ok: 2 };

export default function Complaints() {
  const { user } = useAuth();
  const isAdmin = isAdminUser(user);
  const canAct = canWrite(user);
  const toast = useToast();
  const now = useNow();
  const cfg = useFmsConfig();
  const [show, setShow] = useState('open'); // open | closed | all
  const list = useComplaints(show);
  const { done, decide } = useComplaintActions();

  const [stepFilter, setStepFilter] = useState(null);
  const [live, setLive] = useState('');
  const [search, setSearch] = useState('');
  const [drawerId, setDrawerId] = useState(null);
  const [qr, setQr] = useState(null); // {invoiceNo, party} or {} when open

  const config = cfg.data;
  const complaints = useMemo(() => list.data?.complaints ?? [], [list.data]);

  const rows = useMemo(() => {
    if (!config) return [];
    return complaints.map((c) => ({
      c,
      step: stepsFor(config, c)[c.currentStep],
      st: c.status === 'OPEN' ? liveStatus(c, now) : null,
    }));
  }, [complaints, config, now]);

  const visible = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter(({ c, st }) => {
        if (stepFilter !== null && (c.status !== 'OPEN' || c.currentStep !== stepFilter))
          return false;
        if (live && st?.key !== live) return false;
        if (
          q &&
          !`${c.code} ${c.party} ${c.invoiceNo} ${c.item ?? ''} ${c.issue}`
            .toLowerCase()
            .includes(q)
        )
          return false;
        return true;
      })
      .sort(
        (a, b) =>
          (RANK[a.st?.key] ?? 3) - (RANK[b.st?.key] ?? 3) ||
          new Date(b.c.createdAt) - new Date(a.c.createdAt)
      );
  }, [rows, stepFilter, live, search]);

  const busy = done.isPending || decide.isPending;
  const onDone = (c) => {
    const step = stepsFor(config, c)[c.currentStep];
    done.mutate(c, {
      onSuccess: (n) =>
        toast.success(
          n.status === 'CLOSED' ? `${n.code} closed` : `${step.name} done for ${n.code}`
        ),
    });
  };
  const onDecide = (c, decision) =>
    decide.mutate(
      { complaint: c, decision },
      {
        onSuccess: (n) =>
          decision === 'critical'
            ? toast.warning(`${n.code} marked CRITICAL — investigation due in 24h`)
            : toast.success(`${n.code} marked Normal`),
      }
    );

  if (cfg.isLoading || list.isLoading)
    return <div className="h-96 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />;
  if (cfg.error || list.error) return <ErrorBox>{(cfg.error || list.error).message}</ErrorBox>;

  const s = list.data.summary;
  const openRows = rows.filter((r) => r.c.status === 'OPEN');
  const lateNow = openRows.filter((r) => r.st?.key === 'late').length;

  return (
    <>
      <PageHeader
        title="Complaints"
        subtitle="Customer complaints from the invoice QR code. The MD decides whether each one is Critical."
        actions={
          <Button variant="secondary" onClick={() => setQr({})}>
            <QrCode className="h-4 w-4" /> Invoice QR code
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
        <KpiCard label="Open" value={s.open} sub="being handled" />
        <KpiCard label="Awaiting MD" value={s.awaitingMd} sub="no priority yet" />
        <KpiCard
          label="Critical"
          value={s.critical}
          sub="open & critical"
          tone={s.critical ? 'late' : undefined}
        />
        <KpiCard label="Late right now" value={lateNow} sub="past planned time" tone="late" />
        <KpiCard
          label="Steps on time"
          value={`${s.onTimePct}%`}
          sub={`${s.closed} closed`}
          tone="ok"
        />
      </div>

      {/* Step cards (from config). "Complaint logged" is automatic, so it has no card. */}
      {show !== 'closed' && (
        <div className="-mx-1 mt-5 flex gap-2.5 overflow-x-auto px-1 pb-3">
          {config.complaintSteps.slice(1).map((st) => {
            const here = openRows.filter((r) => r.c.currentStep === st.no);
            const late = here.filter((r) => r.st?.key === 'late').length;
            const selected = stepFilter === st.no;
            return (
              <button
                key={st.no}
                onClick={() => setStepFilter(selected ? null : st.no)}
                aria-pressed={selected}
                className={`relative min-w-[140px] flex-1 rounded-xl border bg-white p-3 text-left transition hover:border-brand-500 dark:bg-slate-900 ${
                  selected
                    ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600 dark:bg-brand-950/40'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                {late > 0 && (
                  <span className="absolute right-2.5 top-2.5 rounded-full bg-red-100 px-2 py-0.5 text-[10.5px] font-bold text-red-700 dark:bg-red-900/50 dark:text-red-300">
                    {late} late
                  </span>
                )}
                <div className="text-[10.5px] font-bold uppercase tracking-wider text-slate-400">
                  Step {st.no + 1}
                </div>
                <div className="mt-0.5 pr-10 text-[13px] font-bold leading-snug text-slate-900 dark:text-white">
                  {st.name}
                </div>
                <div className="mt-2 text-3xl font-extrabold leading-none text-slate-900 dark:text-white">
                  {here.length}
                </div>
                <div className="mt-2 text-[11.5px] text-slate-500">
                  {st.owner} ·{' '}
                  {st.critHours ? `${st.hours}h / ${st.critHours}h critical` : `${st.hours}h`}
                </div>
              </button>
            );
          })}
        </div>
      )}

      <div className="card mt-2 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4 dark:border-slate-800">
          <h3 className="font-semibold text-slate-900 dark:text-white">
            {stepFilter !== null
              ? config.complaintSteps[stepFilter].name
              : { open: 'Open complaints', closed: 'Closed complaints', all: 'All complaints' }[
                  show
                ]}{' '}
            <span className="text-sm font-normal text-slate-500">· {visible.length}</span>
          </h3>
          <div className="flex w-full flex-wrap gap-2 sm:w-auto">
            <select
              className="input w-auto py-1.5"
              value={show}
              onChange={(e) => {
                setShow(e.target.value);
                setStepFilter(null);
              }}
              aria-label="Show"
            >
              <option value="open">Open</option>
              <option value="closed">Closed</option>
              <option value="all">All</option>
            </select>
            <select
              className="input w-auto py-1.5"
              value={live}
              onChange={(e) => setLive(e.target.value)}
              aria-label="Status"
            >
              <option value="">All statuses</option>
              <option value="late">Late only</option>
              <option value="soon">Due soon</option>
              <option value="ok">On time</option>
            </select>
            <div className="relative min-w-[180px] flex-1 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                className="input py-1.5 pl-8"
                placeholder="Party / invoice / issue"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                aria-label="Search"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-sm">
            <thead className="bg-slate-50 text-left text-xs font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-2.5">No.</th>
                <th className="px-4 py-2.5">Party</th>
                <th className="px-4 py-2.5">Issue</th>
                <th className="px-4 py-2.5">Priority</th>
                <th className="px-4 py-2.5">Current step</th>
                <th className="px-4 py-2.5">Planned by</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visible.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-slate-500">
                    No complaints here.
                  </td>
                </tr>
              )}
              {visible.map(({ c, step, st }) => (
                <tr
                  key={c.id}
                  onClick={() => setDrawerId(c.id)}
                  className="cursor-pointer align-top hover:bg-slate-50 dark:hover:bg-slate-800/40"
                >
                  <td className="px-4 py-3">
                    <span className="whitespace-nowrap font-bold text-brand-600 dark:text-brand-400">
                      {c.code}
                    </span>
                    <div className="text-xs text-slate-500">{fmtDateTime(c.createdAt)}</div>
                  </td>
                  <td className="min-w-[170px] px-4 py-3">
                    {c.party}
                    <div className="text-xs text-slate-500">Invoice {c.invoiceNo}</div>
                  </td>
                  <td className="px-4 py-3">
                    {c.issue}
                    {c.item && <div className="text-xs text-slate-500">{c.item}</div>}
                  </td>
                  <td className="px-4 py-3">
                    <PriorityBadge priority={c.priority} />
                  </td>
                  <td className="px-4 py-3">
                    {c.status === 'OPEN' ? (
                      <>
                        <div className="font-semibold">{step.name}</div>
                        <div className="text-xs text-slate-500">{step.owner}</div>
                      </>
                    ) : (
                      <span className="text-slate-500">Closed</span>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-4 py-3">{st ? fmtDateTime(st.due) : '—'}</td>
                  <td className="px-4 py-3">
                    {st ? <Badge tone={st.key}>{st.label}</Badge> : <Badge tone="ok">Closed</Badge>}
                  </td>
                  <td className="px-4 py-3 text-right" onClick={(e) => e.stopPropagation()}>
                    <div className="flex justify-end">
                      <ComplaintActions
                        complaint={c}
                        step={step}
                        isAdmin={isAdmin}
                        canAct={canAct}
                        onDone={onDone}
                        onDecide={onDecide}
                        busy={busy}
                      />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ComplaintDrawer
        id={drawerId}
        initial={complaints.find((c) => c.id === drawerId)}
        config={config}
        now={now}
        isAdmin={isAdmin}
        canAct={canAct}
        onDone={onDone}
        onDecide={onDecide}
        busy={busy}
        onClose={() => setDrawerId(null)}
        onQr={(c) => setQr({ invoiceNo: c.invoiceNo, party: c.party })}
      />
      <QrModal
        open={!!qr}
        onClose={() => setQr(null)}
        initialInvoice={qr?.invoiceNo ?? ''}
        initialParty={qr?.party ?? ''}
      />
    </>
  );
}
