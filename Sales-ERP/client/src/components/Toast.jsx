// Small pop-up messages at the bottom of the screen.
//
//   const toast = useToast();
//   toast.success('Saved');   toast.error('Something failed');   toast.warning('Marked lost');
//   toast.success('Deleted', { label: 'Undo', onClick: () => ... });   ← with a button
import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, XCircle } from 'lucide-react';

const ToastContext = createContext(null);
let nextId = 1;

const STYLE = {
  success: { icon: CheckCircle2, cls: 'text-green-600' },
  error: { icon: XCircle, cls: 'text-red-600' },
  warning: { icon: AlertTriangle, cls: 'text-amber-600' },
};

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);

  const dismiss = useCallback((id) => setItems((list) => list.filter((t) => t.id !== id)), []);
  const push = useCallback(
    (type, message, action) => {
      const id = nextId++;
      setItems((list) => [...list.slice(-3), { id, type, message, action }]);
      // Messages with a button (e.g. Undo) stay longer so there is time to click.
      setTimeout(() => dismiss(id), action ? 9000 : type === 'error' ? 6000 : 3500);
    },
    [dismiss]
  );

  const api = useMemo(
    () => ({
      success: (m, action) => push('success', m, action),
      error: (m, action) => push('error', m, action),
      warning: (m, action) => push('warning', m, action),
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4">
        {items.map((t) => {
          const { icon: Icon, cls } = STYLE[t.type];
          return (
            <div
              key={t.id}
              role="status"
              className="pointer-events-auto flex max-w-md items-start gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm shadow-lg dark:border-slate-700 dark:bg-slate-800"
            >
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${cls}`} />
              <span>{t.message}</span>
              {t.action && (
                <button
                  onClick={() => {
                    dismiss(t.id);
                    t.action.onClick();
                  }}
                  className="ml-2 shrink-0 font-semibold text-brand-600 hover:underline dark:text-brand-400"
                >
                  {t.action.label}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

// eslint-disable-next-line react-refresh/only-export-components
export const useToast = () => useContext(ToastContext);
