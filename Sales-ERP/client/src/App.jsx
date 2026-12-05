// All routes in one place.
// Staff routes sit inside <StaffLayout> and are guarded by role; the customer
// portal and public complaint form have their own simple layouts.
import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { RequireAuth, RedirectIfLoggedIn } from './auth/guards';
import { useAuth } from './auth/useAuth';
import { homeFor } from './lib/permissions';
import { FullPageSpinner } from './components/ui';
import StaffLayout from './components/StaffLayout';
import Login from './pages/Login';
import NotFound from './pages/NotFound';

// Each page is downloaded only when it is first opened, so the login page and
// the customer's phone load fast (charts etc. are not downloaded until needed).
const Dashboard = lazy(() => import('./pages/Dashboard'));
const Portal = lazy(() => import('./pages/Portal'));
const PublicComplaint = lazy(() => import('./pages/PublicComplaint'));
const OrderFms = lazy(() => import('./pages/OrderFms'));
const LostRegister = lazy(() => import('./pages/LostRegister'));
const Complaints = lazy(() => import('./pages/Complaints'));
const Transactions = lazy(() => import('./pages/Transactions'));
const Warehouse = lazy(() => import('./pages/Warehouse'));
const Reports = lazy(() => import('./pages/Reports'));
const Scorecard = lazy(() => import('./pages/Scorecard'));
const Users = lazy(() => import('./pages/Users'));

const STAFF = ['ADMIN', 'SALES', 'VIEWER'];

function Home() {
  const { user, isLoading } = useAuth();
  if (isLoading) return <FullPageSpinner />;
  return <Navigate to={user ? homeFor(user) : '/login'} replace />;
}

export default function App() {
  return (
    <Suspense fallback={<FullPageSpinner />}>
      <Routes>
        {/* Public */}
        <Route path="/" element={<Home />} />
        <Route
          path="/login"
          element={
            <RedirectIfLoggedIn>
              <Login />
            </RedirectIfLoggedIn>
          }
        />
        <Route path="/complaint" element={<PublicComplaint />} />

        {/* Customer */}
        <Route
          path="/portal"
          element={
            <RequireAuth roles={['CUSTOMER']}>
              <Portal />
            </RequireAuth>
          }
        />

        {/* Staff (Admin, Sales, Viewer) */}
        <Route
          element={
            <RequireAuth roles={STAFF}>
              <StaffLayout />
            </RequireAuth>
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/warehouse" element={<Warehouse />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/fms" element={<OrderFms />} />
          <Route path="/lost" element={<LostRegister />} />
          <Route path="/complaints" element={<Complaints />} />
          <Route path="/scorecard" element={<Scorecard />} />
          <Route
            path="/settings/users"
            element={
              <RequireAuth roles={['ADMIN']}>
                <Users />
              </RequireAuth>
            }
          />
          <Route path="/settings" element={<Navigate to="/settings/users" replace />} />
        </Route>

        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
}
