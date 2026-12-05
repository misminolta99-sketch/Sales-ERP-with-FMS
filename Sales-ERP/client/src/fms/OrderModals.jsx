// Pop-up forms for the Order FMS: New enquiry, Mark lost, Invoice number.
import Modal, { Field } from '../components/Modal';
import { useToast } from '../components/Toast';
import { useSuggestions } from './hooks';

export function NewEnquiryModal({ open, config, onClose, mutation }) {
  const { data: sugg } = useSuggestions(open);
  return (
    <Modal
      open={open}
      title="New enquiry"
      submitLabel="Save enquiry"
      busy={mutation.isPending}
      error={mutation.error?.message}
      onClose={() => {
        mutation.reset();
        onClose();
      }}
      onSubmit={(f) =>
        mutation.mutate(
          {
            party: f.get('party'),
            item: f.get('item'),
            packing: f.get('packing'),
            qty: Number(f.get('qty')),
            unit: f.get('unit'),
            source: f.get('source'),
            salesPerson: f.get('salesPerson'),
          },
          { onSuccess: onClose }
        )
      }
    >
      <p className="text-sm text-slate-500">
        Starts at Stage 1. “Log enquiry” is stamped Done with the current time.
      </p>
      <Field label="Party name" required>
        <input
          name="party"
          className="input"
          required
          maxLength={120}
          list="fms-parties"
          autoComplete="off"
        />
      </Field>
      <Field label="Item" required>
        <input
          name="item"
          className="input"
          required
          maxLength={120}
          list="fms-items"
          autoComplete="off"
        />
      </Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label="Packing" className="col-span-2 sm:col-span-1">
          <input name="packing" className="input" placeholder="e.g. 4 X 180 KGS" maxLength={60} />
        </Field>
        <Field label="Quantity" required className="col-span-2 sm:col-span-1">
          <div className="flex gap-2">
            <input
              name="qty"
              type="number"
              min="0.001"
              step="any"
              className="input"
              required
              inputMode="decimal"
            />
            <select name="unit" className="input w-24" defaultValue="kg">
              {config.units.map((u) => (
                <option key={u}>{u}</option>
              ))}
            </select>
          </div>
        </Field>
        <Field label="Source">
          <select name="source" className="input">
            {config.sources.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
        <Field label="Sales person">
          <select name="salesPerson" className="input">
            {config.salesPeople.map((s) => (
              <option key={s}>{s}</option>
            ))}
          </select>
        </Field>
      </div>
      <datalist id="fms-parties">
        {sugg?.parties.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
      <datalist id="fms-items">
        {sugg?.items.map((p) => (
          <option key={p} value={p} />
        ))}
      </datalist>
    </Modal>
  );
}

export function LostModal({ order, config, onClose, mutation }) {
  const toast = useToast();
  return (
    <Modal
      open={!!order}
      title={order ? `Mark ${order.code} as lost` : ''}
      submitLabel="Mark lost"
      submitVariant="danger"
      busy={mutation.isPending}
      onClose={onClose}
      onSubmit={(f) =>
        mutation.mutate(
          { order, decision: 'lost', reason: f.get('reason'), remark: f.get('remark') },
          {
            onSuccess: (o) => {
              toast.warning(`${o.code} recorded as lost: ${o.lostReason}`);
              onClose();
            },
          }
        )
      }
    >
      {order && (
        <p className="text-sm text-slate-500">
          {order.party} · {order.item}. It will be saved in the Lost Enquiry Register.
        </p>
      )}
      <Field label="Reason" required>
        <select name="reason" className="input" required>
          {config.lostReasons.map((r) => (
            <option key={r}>{r}</option>
          ))}
        </select>
      </Field>
      <Field label="Remark">
        <input
          name="remark"
          className="input"
          maxLength={300}
          placeholder="e.g. Competitor quoted ₹3/kg less"
        />
      </Field>
    </Modal>
  );
}

export function InvoiceModal({ order, onClose, mutation }) {
  const toast = useToast();
  return (
    <Modal
      open={!!order}
      title={order ? `Invoice for ${order.code}` : ''}
      submitLabel="Save & mark Done"
      submitVariant="accent"
      busy={mutation.isPending}
      onClose={onClose}
      onSubmit={(f) =>
        mutation.mutate(
          { order, invoiceNo: String(f.get('invoiceNo')).trim().toUpperCase() },
          {
            onSuccess: (o) => {
              toast.success(`Invoice ${o.invoiceNo} saved for ${o.code}`);
              onClose();
            },
          }
        )
      }
    >
      <p className="text-sm text-slate-500">
        Enter the invoice number. Complaints raised with the invoice QR code are linked to this
        order by it.
      </p>
      <Field label="Invoice No" required>
        <input
          name="invoiceNo"
          className="input uppercase"
          required
          maxLength={30}
          placeholder="e.g. MG0950"
          defaultValue={order?.invoiceNo ?? ''}
          autoComplete="off"
        />
      </Field>
    </Modal>
  );
}
