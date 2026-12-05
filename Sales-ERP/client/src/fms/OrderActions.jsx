// The action buttons for an order's current step:
//   decision step → Won / Lost      invoice step → Done (asks invoice no.)      others → Done
import { Button } from '../components/ui';

export default function OrderActions({ order, step, onAction, busy, size = 'sm' }) {
  const cls = size === 'sm' ? 'px-2.5 py-1 text-xs' : '';
  if (order.status !== 'ACTIVE' || !step) return null;

  if (step.type === 'decision') {
    return (
      <div className="flex gap-1.5">
        <Button
          variant="success"
          className={cls}
          disabled={busy}
          onClick={() => onAction('won', order)}
        >
          {size === 'sm' ? 'Won' : 'Mark Won'}
        </Button>
        <Button
          variant="danger"
          className={cls}
          disabled={busy}
          onClick={() => onAction('lost', order)}
        >
          {size === 'sm' ? 'Lost' : 'Mark Lost'}
        </Button>
      </div>
    );
  }
  return (
    <Button
      variant="accent"
      className={cls}
      disabled={busy}
      onClick={() => onAction(step.type === 'invoice' ? 'invoice' : 'done', order)}
    >
      {size === 'sm' ? 'Done' : `Mark "${step.name}" Done`}
    </Button>
  );
}
