// Route guards.
//
//   <RequireAuth roles={['ADMIN']}> ... </RequireAuth>
//
// - Not logged in        → /login (and come back afterwards)
// - Logged in, wrong role → the user's own home (/portal for customers, /dashboard for staff)
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from './useAuth';
import { homeFor } from '../lib/permissions';
import { FullPageSpinner } from '../components/ui';

export function RequireAuth({ roles, children }) {
  const { user, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) return <FullPageSpinner />;
  if (!user) {
    const next = encodeURIComponent(location.pathname + location.search);
    return <Navigate to={`/login?next=${next}`} replace />;
  }
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user)} replace />;
  return children;
}

/** For /login: if already logged in, skip straight to home. */
export function RedirectIfLoggedIn({ children }) {
  const { user, isLoading } = useAuth();
  if (isLoading) return <FullPageSpinner />;
  if (user) return <Navigate to={homeFor(user)} replace />;
  return children;
}
