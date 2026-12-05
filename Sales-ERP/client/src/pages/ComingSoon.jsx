// Placeholder for pages built in later phases.
import { Hammer } from 'lucide-react';
import { PageHeader } from '../components/ui';

export default function ComingSoon({ title, phase }) {
  return (
    <>
      <PageHeader title={title} />
      <div className="card flex flex-col items-center justify-center gap-2 px-6 py-16 text-center">
        <Hammer className="h-8 w-8 text-slate-300 dark:text-slate-600" />
        <p className="font-medium text-slate-700 dark:text-slate-300">Coming in Phase {phase}</p>
        <p className="max-w-sm text-sm text-slate-500">
          The layout, login and permissions are ready. This page is built in a later phase.
        </p>
      </div>
    </>
  );
}
