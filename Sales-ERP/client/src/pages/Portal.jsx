// =============================================================================
// Customer portal (Customer users only) — designed for phones first.
//
// Shows ONLY this customer's own orders and complaints (the server filters by
// their party names). No prices, no internal owners, no "late" flags.
// Refreshes every 60 seconds.
// =============================================================================
import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  Check,
  ChevronDown,
  LogOut,
  MessageSquareWarning,
  Moon,
  PackageCheck,
  Sun,
  Truck,
} from 'lucide-react';
import { api } from '../lib/api';
import { useAuth } from '../auth/useAuth';
import { useTheme } from '../lib/theme';
import { fmtDate, fmtNumber } from '../lib/format';
import { ErrorBox, Spinner } from '../components/ui';

const REFRESH_MS = 60_000;

export default function Portal() {
  const { user, logout } = useAuth();
  const { dark, toggle } = useTheme();
  const navigate = useNavigate();
  const [tab, setTab] = useState('progress'); // progress | delivered | all
  const q = useQuery({
    queryKey: ['portal'],
    queryFn: () => api.get('/portal'),
    refetchInterval: REFRESH_MS,
    staleTime: 0,
  });

  const orders = useMemo(() => q.data?.orders ?? [], [q.data]);
  const inProgress = orders.filter((o) => o.status === 'IN_PROGRESS');
  const delivered = orders.filter((o) => o.status === 'DELIVERED');
  const shown = tab === 'progress' ? inProgress : tab === 'delivered' ? delivered : orders;
  const complaints = q.data?.complaints ?? [];
  const openComplaints = complaints.filter((c) => c.status === 'OPEN').length;
  const manyParties = (user.parties?.length ?? 0) > 1;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <header className="sticky top-0 z-10 bg-brand-900 text-white shadow">
        <div className="mx-auto flex h-14 max-w-3xl items-center gap-2.5 px-4">
          <img src="/favicon.svg" alt="" className="h-8 w-8 rounded-lg ring-1 ring-white/20" />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="text-sm font-semibold">Minolta Chem</div>
            <div className="truncate text-[11px] text-brand-200">
              {user.parties.join(' · ') || user.name}
            </div>
          </div>
          <button
            onClick={toggle}
            className="rounded-lg p-2 text-brand-100 hover:bg-white/10"
            aria-label="Toggle dark mode"
          >
            {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
          <button
            onClick={() =>
              logout.mutate(undefined, { onSettled: () => navigate('/login', { replace: true }) })
            }
            className="rounded-lg p-2 text-brand-100 hover:bg-white/10"
            aria-label="Log out"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-5 p-4 pb-12">
        <div>
          <h1 className="text-lg font-semibold text-slate-900 dark:text-white">Your orders</h1>
          <p className="text-sm text-slate-500">Track every order from enquiry to delivery.</p>
        </div>

        {q.isLoading ? (
          <div className="flex justify-center py-16">
            <Spinner className="h-7 w-7" />
          </div>
        ) : q.error ? (
          <ErrorBox>{q.error.message}</ErrorBox>
        ) : (
          <>
            {/* KPIs */}
            <div className="grid grid-cols-3 gap-2.5">
              <Kpi icon={Truck} label="In progress" value={inProgress.length} />
              <Kpi icon={PackageCheck} label="Delivered" value={delivered.length} />
              <Kpi icon={MessageSquareWarning} label="Open issues" value={openComplaints} />
            </div>

            {/* Tabs */}
            <div className="flex rounded-xl bg-slate-200/70 p-1 dark:bg-slate-800" role="tablist">
              {[
                ['progress', 'In progress', inProgress.length],
                ['delivered', 'Delivered', delivered.length],
                ['all', 'All', orders.length],
              ].map(([key, label, n]) => (
                <button
                  key={key}
                  role="tab"
                  aria-selected={tab === key}
                  onClick={() => setTab(key)}
                  className={`flex-1 rounded-lg px-2 py-2 text-sm font-medium transition ${
                    tab === key
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {label} <span className="text-xs text-slate-400">{n}</span>
                </button>
              ))}
            </div>

            {/* Orders */}
            <div className="space-y-3">
              {shown.length === 0 && (
                <div className="card px-6 py-10 text-center text-sm text-slate-500">
                  {tab === 'progress' ? 'No orders in progress right now.' : 'No orders here yet.'}
                </div>
              )}
              {shown.map((o) => (
                <OrderCard key={o.code} order={o} showParty={manyParties} />
              ))}
            </div>

            {/* Complaints */}
            <section className="pt-2">
              <div className="mb-2 flex items-end justify-between">
                <h2 className="font-semibold text-slate-900 dark:text-white">My complaints</h2>
                <Link
                  to="/complaint?from=portal"
                  className="text-sm font-medium text-brand-600 hover:underline dark:text-brand-400"
                >
                  Report an issue
                </Link>
              </div>
              {complaints.length === 0 ? (
                <div className="card px-6 py-6 text-center text-sm text-slate-500">
                  You have not reported any issues.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {complaints.map((c) => (
                    <ComplaintCard key={c.code} c={c} />
                  ))}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

function Kpi({ icon: Icon, label, value }) {
  return (
    <div className="card p-3">
      <Icon className="h-4 w-4 text-brand-600 dark:text-brand-400" />
      <div className="mt-1.5 text-2xl font-bold text-slate-900 dark:text-white">{value}</div>
      <div className="text-[11.5px] leading-tight text-slate-500">{label}</div>
    </div>
  );
}

/** Horizontal 7-step tracker: done = green tick, current = blue, upcoming = grey. */
function Tracker({ stages }) {
  return (
    <ol className="flex items-start" aria-label="Order progress">
      {stages.map((s, i) => (
        <li key={s.label} className="relative flex flex-1 flex-col items-center">
          {i > 0 && (
            <span
              className={`absolute right-1/2 top-[11px] h-0.5 w-full ${
                s.state === 'upcoming' ? 'bg-slate-200 dark:bg-slate-700' : 'bg-green-500'
              }`}
            />
          )}
          <span
            className={`relative z-[1] flex h-6 w-6 items-center justify-center rounded-full text-[11px] font-bold ${
              s.state === 'done'
                ? 'bg-green-500 text-white'
                : s.state === 'current'
                  ? 'bg-brand-600 text-white ring-4 ring-brand-100 dark:ring-brand-900/60'
                  : 'border-2 border-slate-300 bg-white text-slate-400 dark:border-slate-600 dark:bg-slate-900'
            }`}
            title={s.label}
          >
            {s.state === 'done' ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : i + 1}
          </span>
          {/* Labels under the dots only on wider screens; phones show the current stage below. */}
          <span
            className={`mt-1.5 hidden px-0.5 text-center text-[10.5px] leading-tight sm:block ${
              s.state === 'current'
                ? 'font-semibold text-brand-700 dark:text-brand-300'
                : 'text-slate-500'
            }`}
          >
            {s.label}
          </span>
        </li>
      ))}
    </ol>
  );
}

function OrderCard({ order: o, showParty }) {
  const [open, setOpen] = useState(false);
  const current = o.stages[o.currentStage];
  const deliveredOn = o.status === 'DELIVERED' ? o.stages.at(-1).date : null;
  const reportLink = `/complaint?inv=${encodeURIComponent(o.invoiceNo ?? '')}&party=${encodeURIComponent(o.party)}&from=portal`;

  return (
    <article className="card overflow-hidden">
      <div className="p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-slate-400">
              {o.code}
              {o.invoiceNo && <> · Invoice {o.invoiceNo}</>}
            </div>
            <h3 className="mt-0.5 truncate text-base font-semibold text-slate-900 dark:text-white">
              {o.item}
            </h3>
            <div className="text-sm text-slate-500">
              {[o.packing, o.qty != null && `${fmtNumber(o.qty)} ${o.unit}`]
                .filter(Boolean)
                .join(' · ')}
            </div>
            {showParty && <div className="text-xs text-slate-400">{o.party}</div>}
          </div>
          <span
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
              o.status === 'DELIVERED'
                ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
                : 'bg-brand-100 text-brand-800 dark:bg-brand-900/50 dark:text-brand-200'
            }`}
          >
            {o.status === 'DELIVERED' ? 'Delivered' : 'In progress'}
          </span>
        </div>

        <div className="mt-4">
          <Tracker stages={o.stages} />
        </div>
        <p className="mt-3 text-sm text-slate-600 sm:hidden dark:text-slate-300">
          {deliveredOn ? (
            <>
              Delivered on <b>{fmtDate(deliveredOn)}</b>
            </>
          ) : (
            <>
              Now: <b>{current.label}</b>
              {current.date && (
                <span className="text-slate-400"> · since {fmtDate(current.date)}</span>
              )}
            </>
          )}
        </p>
        <p className="mt-1 text-xs text-slate-400">Enquiry on {fmtDate(o.enquiryDate)}</p>
      </div>

      <div className="flex border-t border-slate-100 text-sm font-medium dark:border-slate-800">
        <button
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className="flex flex-1 items-center justify-center gap-1.5 py-2.5 text-brand-700 hover:bg-slate-50 dark:text-brand-300 dark:hover:bg-slate-800/50"
        >
          Track order <ChevronDown className={`h-4 w-4 transition ${open ? 'rotate-180' : ''}`} />
        </button>
        {o.invoiceNo && (
          <Link
            to={reportLink}
            className="flex flex-1 items-center justify-center gap-1.5 border-l border-slate-100 py-2.5 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800/50"
          >
            <MessageSquareWarning className="h-4 w-4" /> Report an issue
          </Link>
        )}
      </div>

      {open && (
        <ol className="border-t border-slate-100 bg-slate-50/60 px-4 py-4 dark:border-slate-800 dark:bg-slate-900/40">
          {o.stages.map((s, i) => (
            <li key={s.label} className="relative pb-4 pl-7 last:pb-0">
              {i < o.stages.length - 1 && (
                <span
                  className={`absolute bottom-0 left-[7px] top-5 w-0.5 ${s.state === 'done' ? 'bg-green-500' : 'bg-slate-200 dark:bg-slate-700'}`}
                />
              )}
              <span
                className={`absolute left-0 top-1 h-4 w-4 rounded-full border-2 ${
                  s.state === 'done'
                    ? 'border-green-500 bg-green-500'
                    : s.state === 'current'
                      ? 'border-brand-600 bg-white ring-4 ring-brand-100 dark:bg-slate-900 dark:ring-brand-900/60'
                      : 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900'
                }`}
              />
              <div
                className={`text-sm font-medium ${s.state === 'upcoming' ? 'text-slate-400' : 'text-slate-900 dark:text-white'}`}
              >
                {s.label}
              </div>
              <div className="text-xs text-slate-500">
                {s.state === 'done' && `Completed ${fmtDate(s.date)}`}
                {s.state === 'current' && `In progress${s.date ? ` since ${fmtDate(s.date)}` : ''}`}
                {s.state === 'upcoming' && 'Upcoming'}
              </div>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}

function ComplaintCard({ c }) {
  const closed = c.status === 'CLOSED';
  const pct = Math.round((c.step / c.totalSteps) * 100);
  return (
    <div className="card p-4">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="text-xs font-semibold text-slate-400">
            {c.code} · {fmtDate(c.date)} · Invoice {c.invoiceNo}
          </div>
          <div className="mt-0.5 font-medium text-slate-900 dark:text-white">{c.issue}</div>
          {c.item && <div className="text-sm text-slate-500">{c.item}</div>}
        </div>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-semibold ${
            closed
              ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'
              : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'
          }`}
        >
          {c.statusLabel}
        </span>
      </div>
      <div
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
        aria-label={`${pct}% done`}
      >
        <div
          className={`h-full rounded-full ${closed ? 'bg-green-500' : 'bg-brand-600'}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}
