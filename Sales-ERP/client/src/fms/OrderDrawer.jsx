// Right-hand panel with an order's details, stage progress and full timeline.
import Drawer from '../components/Drawer';
import { Badge, Spinner } from '../components/ui';
import { fmtDateTime, fmtNumber } from '../lib/format';
import { useOrder } from './hooks';
import { liveStatus } from './status';
import StepTimeline from './StepTimeline';
import OrderActions from './OrderActions';

function Fact({ label, children }) {
  return (
    <div>
      <div className="text-xs text-slate-500">{label}</div>
      <div className="font-medium text-slate-900 dark:text-white">{children || '—'}</div>
    </div>
  );
}

/** 7 coloured bars: done = green, current = blue, lost = red. */
export function StageProgress({ stages, stageIndex, status }) {
  return (
    <div className="flex gap-1" aria-label="Stage progress">
      {stages.map((s, i) => {
        let cls = 'bg-slate-200 dark:bg-slate-700';
        if (status === 'COMPLETED' || i < stageIndex) cls = 'bg-green-500';
        else if (i === stageIndex) cls = status === 'LOST' ? 'bg-red-500' : 'bg-brand-600';
        return <span key={s.name} title={s.name} className={`h-1.5 flex-1 rounded-full ${cls}`} />;
      })}
    </div>
  );
}

export default function OrderDrawer({
  orderId,
  initial,
  config,
  now,
  canAct,
  onAction,
  busy,
  onClose,
}) {
  const { data: o, isLoading } = useOrder(orderId, initial);
  const step = o ? config.orderSteps[o.currentStep] : null;
  const active = o?.status === 'ACTIVE';

  let statusBadge = null;
  if (o) {
    if (active) {
      const s = liveStatus(o, now);
      statusBadge = s && <Badge tone={s.key}>{s.label}</Badge>;
    } else if (o.status === 'LOST') statusBadge = <Badge tone="late">Lost</Badge>;
    else statusBadge = <Badge tone="ok">Delivered</Badge>;
  }

  return (
    <Drawer
      open={!!orderId}
      onClose={onClose}
      title={
        o && (
          <>
            <div className="text-xs text-slate-500">Order / Enquiry</div>
            <h3 className="truncate text-lg font-semibold text-slate-900 dark:text-white">
              {o.code} · {o.party}
            </h3>
          </>
        )
      }
    >
      {isLoading || !o ? (
        <div className="flex justify-center py-10">
          <Spinner />
        </div>
      ) : (
        <div className="space-y-5">
          <div className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
            <Fact label="Status">{statusBadge}</Fact>
            <Fact label="Item">{o.item}</Fact>
            <Fact label="Packing / Qty">
              {o.packing || '—'} · {fmtNumber(o.qty)} {o.unit}
            </Fact>
            <Fact label="Invoice No">{o.invoiceNo}</Fact>
            <Fact label="Sales person">{o.salesPerson}</Fact>
            <Fact label="Source">{o.source}</Fact>
            <Fact label="Enquiry date">{fmtDateTime(o.createdAt)}</Fact>
            {active && <Fact label="Current step">{step.name}</Fact>}
          </div>

          <div>
            <div className="mb-1.5 flex justify-between text-xs text-slate-500">
              <span>Stage progress</span>
              <span>
                {o.status === 'COMPLETED'
                  ? 'Delivered'
                  : `Stage ${step.stageIndex + 1} of ${config.orderStages.length} · ${step.stage}`}
              </span>
            </div>
            <StageProgress
              stages={config.orderStages}
              stageIndex={step.stageIndex}
              status={o.status}
            />
          </div>

          {o.status === 'LOST' && (
            <div className="rounded-lg bg-red-50 p-3 text-sm dark:bg-red-950/40">
              <b>Lost:</b> {o.lostReason}
              {o.lostRemark && ` · ${o.lostRemark}`}
              <div className="mt-0.5 text-xs text-slate-500">{fmtDateTime(o.lostAt)}</div>
            </div>
          )}

          {canAct && active && (
            <OrderActions order={o} step={step} onAction={onAction} busy={busy} size="md" />
          )}

          <div>
            <h4 className="mb-3 text-sm font-semibold text-slate-900 dark:text-white">
              Step timeline
            </h4>
            <StepTimeline steps={config.orderSteps} logs={o.log} active={active} now={now} />
          </div>
        </div>
      )}
    </Drawer>
  );
}
