// Login page. Customers go to /portal, staff to /dashboard (or back to the page
// they were trying to open, if their role allows it).
import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Eye, EyeOff, Moon, Sun } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import { useTheme } from '../lib/theme';
import { homeFor } from '../lib/permissions';
import { Button, ErrorBox } from '../components/ui';

export default function Login() {
  const { login } = useAuth();
  const { dark, toggle } = useTheme();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);

  const submit = (e) => {
    e.preventDefault();
    login.mutate(
      { username, password },
      {
        onSuccess: ({ user }) => {
          const next = params.get('next');
          const home = homeFor(user);
          // Only follow ?next= if it is a plain path inside this app that suits this kind of user.
          // Browsers treat "\" like "/", and ignore tabs/newlines, so "/\evil.com" would
          // leave the site — anything with a backslash, control character or "//" is refused.
          const ok =
            next &&
            /^\/[A-Za-z0-9\-._~!$&'()*+,;=:@%/?#]*$/.test(next) &&
            !next.startsWith('//') &&
            (user.role === 'CUSTOMER' ? next.startsWith('/portal') : !next.startsWith('/portal'));
          navigate(ok ? next : home, { replace: true });
        },
      }
    );
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-50 via-slate-50 to-slate-100 px-4 dark:from-slate-950 dark:via-slate-950 dark:to-brand-950/40">
      <button
        onClick={toggle}
        className="absolute right-4 top-4 rounded-lg p-2 text-slate-500 hover:bg-white/60 dark:hover:bg-slate-800"
        aria-label="Toggle dark mode"
      >
        {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
      </button>

      <div className="w-full max-w-sm">
        <div className="mb-6 flex flex-col items-center text-center">
          <img src="/favicon.svg" alt="" className="mb-3 h-12 w-12" />
          <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Minolta Chem</h1>
          <p className="text-sm text-slate-500">Sign in to continue</p>
        </div>

        <form onSubmit={submit} className="card space-y-4 p-6" noValidate>
          <div>
            <label htmlFor="username" className="label">
              Username
            </label>
            <input
              id="username"
              className="input"
              autoComplete="username"
              autoCapitalize="none"
              autoFocus
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>
          <div>
            <label htmlFor="password" className="label">
              Password
            </label>
            <div className="relative">
              <input
                id="password"
                className="input pr-10"
                type={show ? 'text' : 'password'}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                className="absolute inset-y-0 right-0 flex w-10 items-center justify-center text-slate-400 hover:text-slate-600"
                aria-label={show ? 'Hide password' : 'Show password'}
              >
                {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          <ErrorBox>{login.error?.message}</ErrorBox>

          <Button
            type="submit"
            className="w-full"
            loading={login.isPending}
            disabled={!username || !password}
          >
            Sign in
          </Button>
        </form>

        <p className="mt-6 text-center text-xs text-slate-400">
          Have a problem with a delivery?{' '}
          <a
            href="/complaint"
            className="font-medium text-brand-700 hover:underline dark:text-brand-400"
          >
            Report it here
          </a>
        </p>
      </div>
    </div>
  );
}
