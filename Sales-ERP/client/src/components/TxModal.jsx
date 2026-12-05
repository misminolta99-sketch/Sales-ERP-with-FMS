// Add / edit a transaction. Shows the sales value and margin live while typing.
import { useState } from 'react';
import Modal, { Field } from './Modal';
import { fmtMoney, STATUS_LABEL } from '../lib/format';
import { todayIST } from '../lib/dates';

const EMPTY = {
  date: '',
  invoiceNo: '',
  sellingParty: '',
  transport: '',
  item: '',
  packing: '',
  qty: '',
  purchasedParty: '',
  warehouse: '',
  purchasePrice: '',
  sellingPrice: '',
  salesPerson: '',
  status: 'PENDING',
  remarks: '',
};

export default function TxModal({ row, options, onClose, mutation, onSaved }) {
  const editing = !!row?.id;
  const [f, setF] = useState(() => {
    const start = { ...EMPTY, date: todayIST(), salesPerson: options?.salesPeople?.[0] ?? '' };
    if (!row) return start;
    return Object.fromEntries(Object.keys(EMPTY).map((k) => [k, row[k] ?? '']));
  });
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  const qty = Number(f.qty) || 0;
  const value = f.sellingPrice === '' ? null : qty * Number(f.sellingPrice);
  const margin =
    f.sellingPrice === '' || f.purchasePrice === ''
      ? null
      : qty * (Number(f.sellingPrice) - Number(f.purchasePrice));

  const submit = () => {
    const body = {
      ...f,
      qty: Number(f.qty),
      purchasePrice: f.purchasePrice === '' ? null : Number(f.purchasePrice),
      sellingPrice: f.sellingPrice === '' ? null : Number(f.sellingPrice),
    };
    mutation.mutate(editing ? { id: row.id, ...body } : body, {
      onSuccess: (saved) => {
        onSaved?.(saved);
        onClose();
      },
    });
  };

  const list = (id, values) => (
    <datalist id={id}>
      {values?.map((v) => (
        <option key={v} value={v} />
      ))}
    </datalist>
  );

  return (
    <Modal
      open
      title={editing ? `Edit ${row.invoiceNo} · ${row.item}` : 'Add transaction'}
      submitLabel={editing ? 'Save changes' : 'Add transaction'}
      busy={mutation.isPending}
      error={mutation.error?.message}
      onClose={() => {
        mutation.reset();
        onClose();
      }}
      onSubmit={submit}
    >
      <div className="grid grid-cols-2 gap-3">
        <Field label="Date" required>
          <input type="date" className="input" required value={f.date} onChange={set('date')} />
        </Field>
        <Field label="Invoice No" required>
          <input
            className="input uppercase"
            required
            maxLength={30}
            value={f.invoiceNo}
            onChange={set('invoiceNo')}
            placeholder="MG0950"
          />
        </Field>
        <Field label="Selling party" required className="col-span-2">
          <input
            className="input"
            required
            maxLength={120}
            list="tx-parties"
            autoComplete="off"
            value={f.sellingParty}
            onChange={set('sellingParty')}
          />
        </Field>
        <Field label="Item" required>
          <input
            className="input"
            required
            maxLength={120}
            list="tx-items"
            autoComplete="off"
            value={f.item}
            onChange={set('item')}
          />
        </Field>
        <Field label="Packing">
          <input
            className="input"
            maxLength={60}
            list="tx-packings"
            autoComplete="off"
            value={f.packing}
            onChange={set('packing')}
            placeholder="4 X 180 KGS"
          />
        </Field>
        <Field label="Quantity (kg)" required>
          <input
            type="number"
            className="input"
            required
            min="0.001"
            step="any"
            inputMode="decimal"
            value={f.qty}
            onChange={set('qty')}
          />
        </Field>
        <Field label="Warehouse">
          <input
            className="input"
            maxLength={60}
            list="tx-warehouses"
            autoComplete="off"
            value={f.warehouse}
            onChange={set('warehouse')}
          />
        </Field>
        <Field label="Purchase price (₹/kg)">
          <input
            type="number"
            className="input"
            min="0"
            step="any"
            inputMode="decimal"
            value={f.purchasePrice}
            onChange={set('purchasePrice')}
          />
        </Field>
        <Field label="Selling price (₹/kg)">
          <input
            type="number"
            className="input"
            min="0"
            step="any"
            inputMode="decimal"
            value={f.sellingPrice}
            onChange={set('sellingPrice')}
          />
        </Field>
        <div className="col-span-2 flex flex-wrap gap-x-6 gap-y-1 rounded-lg bg-slate-50 px-3 py-2 text-sm dark:bg-slate-800/60">
          <span className="text-slate-500">
            Sales value:{' '}
            <b className="text-slate-900 dark:text-white">
              {value == null ? '—' : fmtMoney(value)}
            </b>
          </span>
          <span className="text-slate-500">
            Margin:{' '}
            <b
              className={
                margin == null
                  ? ''
                  : margin >= 0
                    ? 'text-green-700 dark:text-green-400'
                    : 'text-red-600 dark:text-red-400'
              }
            >
              {margin == null ? '—' : fmtMoney(margin)}
            </b>
          </span>
        </div>
        <Field label="Purchased from">
          <input
            className="input"
            maxLength={120}
            list="tx-suppliers"
            autoComplete="off"
            value={f.purchasedParty}
            onChange={set('purchasedParty')}
          />
        </Field>
        <Field label="Transport">
          <input
            className="input"
            maxLength={60}
            list="tx-transporters"
            autoComplete="off"
            value={f.transport}
            onChange={set('transport')}
          />
        </Field>
        <Field label="Sales person">
          <select className="input" value={f.salesPerson} onChange={set('salesPerson')}>
            <option value="">—</option>
            {options?.salesPeople?.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </Field>
        <Field label="Status">
          <select className="input" value={f.status} onChange={set('status')}>
            {Object.entries(STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Remarks" className="col-span-2">
          <input className="input" maxLength={500} value={f.remarks} onChange={set('remarks')} />
        </Field>
      </div>
      {list('tx-parties', options?.parties)}
      {list('tx-items', options?.items)}
      {list('tx-packings', options?.packings)}
      {list('tx-warehouses', options?.warehouses)}
      {list('tx-suppliers', options?.suppliers)}
      {list('tx-transporters', options?.transporters)}
    </Modal>
  );
}
