// =============================================================================
// Public complaint form — opened by customers from the QR code on the invoice.
// No login. Designed for phones first.
//
//   /complaint?inv=MG0950&party=Sunrise%20Paints
//   - ?inv=   fills in the invoice number and locks it
//   - ?party= fills in the company name (customer can still edit it)
//
// The server only ever answers with the new complaint number.
// =============================================================================
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, Lock } from 'lucide-react';
import { api } from '../lib/api';
import { Button, ErrorBox } from '../components/ui';

export default function PublicComplaint() {
  const [params] = useSearchParams();
  const lockedInvoice = (params.get('inv') || '').trim().toUpperCase().slice(0, 30);
  const options = useQuery({
    queryKey: ['public', 'complaint-options'],
    queryFn: () => api.get('/public/complaint-options'),
    staleTime: Infinity,
  });
  const submit = useMutation({ mutationFn: (body) => api.post('/public/complaints', body) });
  const [formKey, setFormKey] = useState(0);
  const fromPortal = params.get('from') === 'portal'; // opened from the customer portal

  const onSubmit = (e) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    submit.mutate({
      invoiceNo: lockedInvoice || f.get('invoiceNo'),
      party: f.get('party'),
      contact: f.get('contact'),
      item: f.get('item') || undefined,
      issue: f.get('issue'),
      description: f.get('description') || undefined,
      website: f.get('website') || undefined, // honeypot — hidden from people
    });
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
      <header className="bg-brand-900 px-4 pb-14 pt-5 text-white">
        <div className="mx-auto flex max-w-lg items-center gap-2.5">
          <img src="/favicon.svg" alt="" className="h-9 w-9 rounded-lg ring-1 ring-white/20" />
          <div className="leading-tight">
            <div className="font-semibold">Minolta Chem</div>
            <div className="text-xs text-brand-200">Customer care</div>
          </div>
          {fromPortal && (
            <Link
              to="/portal"
              className="ml-auto inline-flex items-center gap-1 text-sm text-brand-100 hover:text-white"
            >
              <ArrowLeft className="h-4 w-4" /> My orders
            </Link>
          )}
        </div>
      </header>

      <main className="mx-auto -mt-10 max-w-lg px-4 pb-10">
        {submit.isSuccess ? (
          <div className="card px-6 py-10 text-center">
            <CheckCircle2 className="mx-auto h-14 w-14 text-green-600" />
            <h1 className="mt-3 text-xl font-semibold text-slate-900 dark:text-white">
              Thank you — we have received it
            </h1>
            <p className="mt-1 text-sm text-slate-500">Your complaint number is</p>
            <div className="mx-auto mt-3 inline-block rounded-xl bg-brand-50 px-6 py-3 text-3xl font-extrabold tracking-wide text-brand-800 dark:bg-brand-900/40 dark:text-brand-200">
              {submit.data.code}
            </div>
            <p className="mx-auto mt-4 max-w-xs text-sm text-slate-500">
              Please keep this number. Our team will contact you shortly on the number / email you
              gave.
            </p>
            <Button
              variant="secondary"
              className="mt-6"
              onClick={() => {
                submit.reset();
                setFormKey((k) => k + 1);
              }}
            >
              Report another issue
            </Button>
            {fromPortal && (
              <Link
                to="/portal"
                className="mt-3 block text-sm font-medium text-brand-600 hover:underline dark:text-brand-400"
              >
                Back to my orders
              </Link>
            )}
          </div>
        ) : (
          <form key={formKey} onSubmit={onSubmit} className="card space-y-4 p-5" noValidate={false}>
            <div>
              <h1 className="text-lg font-semibold text-slate-900 dark:text-white">
                Report an issue
              </h1>
              <p className="text-sm text-slate-500">
                Tell us what went wrong with your delivery. It takes a minute.
              </p>
            </div>

            <label className="block">
              <span className="label">
                Invoice number <span className="text-red-500">*</span>
              </span>
              {lockedInvoice ? (
                <div className="input flex items-center justify-between bg-slate-100 font-semibold dark:bg-slate-800">
                  {lockedInvoice}
                  <Lock className="h-4 w-4 text-slate-400" aria-label="Filled from QR code" />
                </div>
              ) : (
                <input
                  name="invoiceNo"
                  className="input uppercase"
                  required
                  maxLength={30}
                  placeholder="e.g. MG0950"
                  autoCapitalize="characters"
                />
              )}
            </label>

            <label className="block">
              <span className="label">
                Company name <span className="text-red-500">*</span>
              </span>
              <input
                name="party"
                className="input"
                required
                minLength={2}
                maxLength={120}
                defaultValue={params.get('party') || ''}
                autoComplete="organization"
              />
            </label>

            <label className="block">
              <span className="label">
                Your phone or email <span className="text-red-500">*</span>
              </span>
              <input
                name="contact"
                className="input"
                required
                minLength={5}
                maxLength={80}
                placeholder="So we can call you back"
                autoComplete="tel"
                inputMode="tel"
              />
            </label>

            <label className="block">
              <span className="label">Product</span>
              <input name="item" className="input" maxLength={120} placeholder="e.g. Toluene" />
            </label>

            <label className="block">
              <span className="label">
                What is the issue? <span className="text-red-500">*</span>
              </span>
              <select name="issue" className="input" required defaultValue="">
                <option value="" disabled>
                  Choose one…
                </option>
                {options.data?.issues.map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="label">Details</span>
              <textarea
                name="description"
                className="input min-h-[96px]"
                maxLength={2000}
                placeholder="Batch no., number of drums / bags affected, etc."
              />
            </label>

            {/* Honeypot: invisible to people, bots fill it in. */}
            <input
              name="website"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              className="absolute -left-[9999px] h-0 w-0 opacity-0"
            />

            <ErrorBox>{submit.error?.message || options.error?.message}</ErrorBox>

            <Button type="submit" className="w-full py-3 text-base" loading={submit.isPending}>
              Submit complaint
            </Button>
            <p className="text-center text-xs text-slate-400">
              No login needed. We only use your details to resolve this complaint.
            </p>
          </form>
        )}
      </main>
    </div>
  );
}
