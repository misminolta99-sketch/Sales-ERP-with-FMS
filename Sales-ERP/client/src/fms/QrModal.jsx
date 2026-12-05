// "Invoice QR code" — makes a QR code for the public complaint form with the
// invoice number already filled in. Print it on the invoice / delivery challan.
// The customer scans it, the form opens on their phone, no login needed.
import { useEffect, useRef, useState } from 'react';
import { QRCodeCanvas } from 'qrcode.react';
import { Copy, Download, X } from 'lucide-react';
import { Button } from '../components/ui';
import { useToast } from '../components/Toast';

function complaintLink(invoiceNo, party) {
  const u = new URL('/complaint', window.location.origin);
  if (invoiceNo) u.searchParams.set('inv', invoiceNo.trim().toUpperCase());
  if (party) u.searchParams.set('party', party.trim());
  return u.toString();
}

export default function QrModal({ open, onClose, initialInvoice = '', initialParty = '' }) {
  const toast = useToast();
  const [inv, setInv] = useState(initialInvoice);
  const [party, setParty] = useState(initialParty);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (open) {
      setInv(initialInvoice);
      setParty(initialParty);
    }
  }, [open, initialInvoice, initialParty]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const link = complaintLink(inv, party);
  const ready = inv.trim().length > 0;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast.success('Link copied');
    } catch {
      toast.error('Could not copy — select the link and copy it manually');
    }
  };

  const download = () => {
    const canvas = wrapRef.current?.querySelector('canvas');
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `complaint-qr-${inv
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '_')}.png`;
    a.click();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Invoice QR code"
        className="w-full rounded-t-2xl bg-white shadow-xl sm:max-w-md sm:rounded-2xl dark:bg-slate-900"
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h3 className="font-semibold text-slate-900 dark:text-white">Invoice QR code</h3>
          <button
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-4 px-5 py-4">
          <p className="text-sm text-slate-500">
            Print this on the invoice. When the customer scans it, the complaint form opens with the
            invoice number already filled in.
          </p>
          <div className="grid grid-cols-2 gap-3">
            <label>
              <span className="label">
                Invoice No <span className="text-red-500">*</span>
              </span>
              <input
                className="input uppercase"
                value={inv}
                onChange={(e) => setInv(e.target.value)}
                placeholder="MG0950"
                autoFocus
              />
            </label>
            <label>
              <span className="label">Party (optional)</span>
              <input
                className="input"
                value={party}
                onChange={(e) => setParty(e.target.value)}
                placeholder="Prefills the form"
              />
            </label>
          </div>

          <div
            ref={wrapRef}
            className="flex flex-col items-center gap-3 rounded-xl bg-slate-50 p-4 dark:bg-slate-800/50"
          >
            {ready ? (
              <>
                {/* White background + margin so it scans well when printed */}
                <div className="rounded-lg bg-white p-2">
                  <QRCodeCanvas value={link} size={200} marginSize={2} level="M" />
                </div>
                <div className="text-center text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Scan to report an issue · Invoice {inv.trim().toUpperCase()}
                </div>
              </>
            ) : (
              <div className="py-16 text-sm text-slate-500">Enter an invoice number</div>
            )}
          </div>

          {ready && (
            <input
              readOnly
              value={link}
              onFocus={(e) => e.target.select()}
              className="input text-xs text-slate-500"
              aria-label="Complaint link"
            />
          )}
        </div>
        <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <Button variant="secondary" onClick={copy} disabled={!ready}>
            <Copy className="h-4 w-4" /> Copy link
          </Button>
          <Button onClick={download} disabled={!ready}>
            <Download className="h-4 w-4" /> Download PNG
          </Button>
        </div>
      </div>
    </div>
  );
}
