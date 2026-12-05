// Pieces shared by the Complaints page: priority badge, action buttons, drawer.
import { Link } from 'react-router-dom';
import { Phone } from 'lucide-react';
import Drawer from '../components/Drawer';
import { Badge, Button, Spinner } from '../components/ui';
import { fmtDateTime } from '../lib/format';
import { useComplaint } from './hooks';
import { liveStatus, stepsFor } from './status';
import StepTimeline from './StepTimeline';

export function PriorityBadge({ priority }) {
  if (priority === 'CRITICAL') return <Badge tone="late">Critical</Badge>;
  if (priority === 'NORMAL') return <Badge tone="blue">Normal</Badge>;
  return <Badge tone="grey">Awaiting MD</Badge>;
}

/**
 * MD step  → Critical / Normal buttons for Admin; "Awaiting MD" for everyone else.
 * Other steps → Done for Admin / Sales.
 */
export function ComplaintActions({
  complaint,
  step,
  isAdmin,
  canAct,
  onDone,
  onDecide,
  busy,
  size = 'sm',
}) {
  if (complaint.status !== 'OPEN' || !step) return null;
  const cls = size === 'sm' ? 'px-2.5 py-1 text-xs' : '';
  if (step.type === 'decision') {
    if (!isAdmin) return <span className="text-xs text-slate-500">Awaiting MD decision</span>;
    return (
      <div className="flex gap-1.5">
        <Button
          variant="danger"
          className={cls}
          disabled={busy}
          onClick={() => onDecide(complaint, 'critical')}
        >
          Critical
        </Button>
        <Button
          variant="secondary"
          className={cls}
          disabled={busy}
          onClick={() => onDecide(complaint, 'normal')}
        >
          Normal
        </Button>
      </div>
    );
  }
  if (!canAct) return null;
  return (
    <Button variant="accent" className={cls} disabled={busy} onClick={() => onDone(complaint)}>
      {size === 'sm' ? 'Done' : `Mark "${step.name}" Done`}
    </Button>
  );
}

function Fact({ label, children }) {
  return (
    <div>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="font-medium text-slate-900 dark:text-white">{children || '—'}</div>
    </div>
  );
}

export function ComplaintDrawer({
  id,
  initial,
  config,
  now,
  isAdmin,
  canAct,
  onDone,
  onDecide,
  busy,
  onClose,
  onQr,
}) {
  const { data: c, isLoading } = useComplaint(id, initial);
  const open = c?.status === 'OPEN';
  const steps = c ? stepsFor(config, c) : [];
  const st = c && open ? liveStatus(c, now) : null;

  return (
    <Drawer
      open={!!id}
      onClose={onClose}
      title={
        c && (
          <>
            <div className="text-xs text-slate-500">Complaint</div>
            <h3 className="truncate text-lg font-semibold text-slate-900 dark:text-white">
              {c.code} · {c.party}
            </h3>
          </>
        )
      }
    >
      {isLoading || !c ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <Fact label="Status">
              {open ? (
                st && <Badge tone={st.key}>{st.label}</Badge>
              ) : (
                <Badge tone="ok">Closed</Badge>
              )}
            </Fact>
            <Fact label="Priority">
              <PriorityBadge priority={c.priority} />
            </Fact>
            <Fact label="Invoice No">
              {c.invoiceNo}
              {c.relatedOrder && (
                <span className="ml-1 text-xs font-normal text-slate-500">
                  (order {c.relatedOrder.code})
                </span>
              )}
            </Fact>
            <Fact label="Contact">
              {c.contact && (
                <a
                  href={`tel:${c.contact.replace(/[^\d+]/g, '')}`}
                  className="inline-flex items-center gap-1 text-brand-600 hover:underline dark:text-brand-400"
                >
                  <Phone className="h-3.5 w-3.5" /> {c.contact}
                </a>
              )}
            </Fact>
            <Fact label="Item">{c.item}</Fact>
            <Fact label="Issue">{c.issue}</Fact>
            <Fact label="Logged on">{fmtDateTime(c.createdAt)}</Fact>
            {open && <Fact label="Current step">{steps[c.currentStep].name}</Fact>}
          </div>

          {c.description && (
            <div className="rounded-lg bg-slate-50 p-3 text-sm dark:bg-slate-800/60">
              <div className="mb-0.5 text-xs text-slate-500">Customer&apos;s description</div>
              {c.description}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <ComplaintActions
              complaint={c}
              step={steps[c.currentStep]}
              isAdmin={isAdmin}
              canAct={canAct}
              onDone={onDone}
              onDecide={onDecide}
              busy={busy}
              size="md"
            />
            <Button variant="secondary" onClick={() => onQr(c)}>
              Invoice QR
            </Button>
            {c.relatedOrder && (
              <Link
                to="/fms"
                className="text-sm text-brand-600 hover:underline dark:text-brand-400"
              >
                Go to Order FMS →
              </Link>
            )}
          </div>

          <div>
            <h4 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
              Step timeline
            </h4>
            <StepTimeline steps={steps} logs={c.log} active={open} now={now} showStages={false} />
          </div>
        </div>
      )}
    </Drawer>
  );
}
