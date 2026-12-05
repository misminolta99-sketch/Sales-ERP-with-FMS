// Small shared UI pieces.
import { Loader2 } from 'lucide-react';

export function Spinner({ className = 'h-5 w-5' }) {
  return <Loader2 className={`animate-spin text-brand-600 ${className}`} aria-label="Loading" />;
}

export function FullPageSpinner() {
  return (
    <div className="flex h-full min-h-screen items-center justify-center">
      <Spinner className="h-8 w-8" />
    </div>
  );
}

const VARIANTS = {
  primary: 'bg-brand-700 text-white hover:bg-brand-800 disabled:bg-brand-700/60',
  secondary:
    'border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800',
  accent: 'bg-accent-600 text-white hover:bg-accent-700 disabled:bg-accent-600/60',
  success: 'bg-green-600 text-white hover:bg-green-700 disabled:bg-green-600/60',
  danger: 'bg-red-600 text-white hover:bg-red-700 disabled:bg-red-600/60',
  ghost: 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800',
};

export function Button({ variant = 'primary', loading, className = '', children, ...props }) {
  return (
    <button
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition
        focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 disabled:cursor-not-allowed ${VARIANTS[variant]} ${className}`}
      disabled={loading || props.disabled}
      {...props}
    >
      {loading && <Loader2 className="h-4 w-4 animate-spin" />}
      {children}
    </button>
  );
}

/** A download / navigation link that looks like a Button (a link must not contain a button). */
export function LinkButton({ variant = 'secondary', className = '', children, ...props }) {
  return (
    <a
      className={`inline-flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-medium transition
        focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500/40 ${VARIANTS[variant]} ${className}`}
      {...props}
    >
      {children}
    </a>
  );
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="text-xl font-semibold text-slate-900 dark:text-white">{title}</h1>
        {subtitle && (
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>
        )}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

const SIZES = { sm: 'px-2.5 py-1 text-xs', md: '' };
export function SmallButton({ size = 'sm', className = '', ...props }) {
  return <Button className={`${SIZES[size]} ${className}`} {...props} />;
}

/** KPI card: label, big value, small note underneath. */
export function KpiCard({ label, value, sub, tone }) {
  const tones = {
    late: 'text-red-600 dark:text-red-400',
    ok: 'text-green-600 dark:text-green-400',
  };
  return (
    <div className="card p-4">
      <div className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div
        className={`mt-1.5 text-2xl font-bold ${tones[tone] ?? 'text-slate-900 dark:text-white'}`}
      >
        {value}
      </div>
      {sub && <div className="mt-1 text-xs text-slate-500">{sub}</div>}
    </div>
  );
}

const BADGE = {
  ok: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300',
  soon: 'bg-amber-100 text-amber-700 dark:bg-amber-900/40 dark:text-amber-300',
  late: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300',
  grey: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300',
  blue: 'bg-brand-100 text-brand-800 dark:bg-brand-900/50 dark:text-brand-200',
};
export function Badge({ tone = 'grey', children }) {
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${BADGE[tone]}`}
    >
      {children}
    </span>
  );
}

export function ErrorBox({ children }) {
  if (!children) return null;
  return (
    <div
      role="alert"
      className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300"
    >
      {children}
    </div>
  );
}
