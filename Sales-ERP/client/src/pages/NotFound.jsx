import { Link } from 'react-router-dom';

export default function NotFound() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-2 p-6 text-center">
      <div className="text-5xl font-bold text-slate-300 dark:text-slate-700">404</div>
      <p className="text-slate-600 dark:text-slate-400">This page does not exist.</p>
      <Link
        to="/"
        className="text-sm font-medium text-brand-700 hover:underline dark:text-brand-400"
      >
        Go home
      </Link>
    </div>
  );
}
