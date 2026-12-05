// Pop-up form.
//
//   <Modal open={open} title="New enquiry" onClose={...} onSubmit={...}
//          submitLabel="Save" busy={mutation.isPending} error={mutation.error?.message}>
//     ...form fields...
//   </Modal>
//
// The fields are inside a real <form>, so pressing Enter submits it.
import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Button, ErrorBox } from './ui';

export default function Modal({
  open,
  title,
  children,
  onClose,
  onSubmit,
  submitLabel = 'Save',
  submitVariant = 'primary',
  busy = false,
  error,
}) {
  const formRef = useRef(null);

  // Keep the latest onClose / busy in refs, so the effects below do not re-run
  // every time the page re-renders (e.g. the once-a-minute refresh).
  const closeRef = useRef(onClose);
  const busyRef = useRef(busy);
  closeRef.current = onClose;
  busyRef.current = busy;

  // Focus the first field ONCE, when the pop-up opens. (Re-focusing on every
  // re-render would make text typed into another field jump to the first one.)
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(
      () => formRef.current?.querySelector('input,select,textarea')?.focus(),
      30
    );
    return () => clearTimeout(t);
  }, [open]);

  // Close with Escape.
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === 'Escape' && !busyRef.current && closeRef.current();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <form
        ref={formRef}
        onSubmit={(e) => {
          e.preventDefault();
          onSubmit(new FormData(e.currentTarget));
        }}
        className="flex max-h-[92vh] w-full flex-col rounded-t-2xl bg-white shadow-xl sm:max-w-lg sm:rounded-2xl dark:bg-slate-900"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <h3 className="font-semibold text-slate-900 dark:text-white">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          {children}
          <ErrorBox>{error}</ErrorBox>
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3 dark:border-slate-800">
          <Button type="button" variant="secondary" onClick={onClose} disabled={busy}>
            Cancel
          </Button>
          <Button type="submit" variant={submitVariant} loading={busy}>
            {submitLabel}
          </Button>
        </div>
      </form>
    </div>
  );
}

/** A labelled form field. */
export function Field({ label, required, children, className = '' }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">
        {label}
        {required && <span className="text-red-500"> *</span>}
      </span>
      {children}
    </label>
  );
}
