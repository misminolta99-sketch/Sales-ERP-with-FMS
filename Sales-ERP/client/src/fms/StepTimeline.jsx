// Vertical step timeline: planned vs actual, who clicked Done, On time / Late.
// Works for orders and complaints — it is built from the config's step list.
import { Badge } from '../components/ui';
import { fmtDateTime } from '../lib/format';
import { duration, stepStatus } from './status';

const DOT = {
  done: 'border-green-600 bg-green-600',
  late: 'border-red-600 bg-red-600',
  current:
    'border-brand-600 bg-white ring-4 ring-brand-100 dark:bg-slate-900 dark:ring-brand-900/60',
  future: 'border-slate-300 bg-white dark:border-slate-600 dark:bg-slate-900',
};

export default function StepTimeline({ steps, logs, active, now, showStages = true }) {
  return (
    <ol className="relative">
      {steps.map((st, i) => {
        const l = [...logs].reverse().find((x) => x.stepNo === i);
        const newStage = showStages && (i === 0 || steps[i - 1].stage !== st.stage);
        let state = 'future';
        let meta = (
          <>
            Owner: {st.owner} · Planned {st.hours}h
          </>
        );

        if (l?.doneAt) {
          const late = l.result === 'LATE';
          state = late ? 'late' : 'done';
          meta = (
            <>
              Done {fmtDateTime(l.doneAt)} by <b className="font-medium">{l.doneByName}</b>
              {l.plannedHours > 0 && (
                <>
                  {' '}
                  · Planned {l.plannedHours}h, actual{' '}
                  {duration(new Date(l.doneAt) - new Date(l.startedAt))}{' '}
                  <Badge tone={late ? 'late' : 'ok'}>{late ? 'Late' : 'On time'}</Badge>
                </>
              )}
            </>
          );
        } else if (l && active) {
          const s = stepStatus(l.startedAt, l.plannedHours, now);
          state = 'current';
          meta = (
            <>
              Started {fmtDateTime(l.startedAt)} · Owner: {l.owner} · Due {fmtDateTime(s.due)}{' '}
              <Badge tone={s.key}>{s.label}</Badge>
            </>
          );
        }

        return (
          <li key={i} className="relative pb-4 pl-7 last:pb-0">
            {i < steps.length - 1 && (
              <span className="absolute left-[7px] top-5 bottom-0 w-0.5 bg-slate-200 dark:bg-slate-700" />
            )}
            <span className={`absolute left-0 top-1 h-4 w-4 rounded-full border-2 ${DOT[state]}`} />
            {newStage && (
              <div className="mb-0.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {st.stage}
              </div>
            )}
            <div
              className={`text-sm font-medium ${state === 'future' ? 'text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-white'}`}
            >
              {st.name}
            </div>
            <div className="mt-0.5 text-xs leading-relaxed text-slate-500">{meta}</div>
          </li>
        );
      })}
    </ol>
  );
}
