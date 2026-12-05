// Layout for all staff pages: collapsible sidebar + top bar + page content.
// - Desktop (≥ 1024 px): sidebar can collapse to icons (remembered).
// - Mobile: sidebar slides in over the page from the ☰ button.
import { Suspense, useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Menu, Moon, PanelLeftClose, PanelLeftOpen, Sun, X } from 'lucide-react';
import { useAuth } from '../auth/useAuth';
import { useTheme } from '../lib/theme';
import { NAV_SECTIONS } from '../lib/nav';
import { ROLE_LABEL } from '../lib/permissions';

function Brand({ collapsed }) {
  return (
    <div className="flex h-14 items-center gap-2.5 px-4">
      <img src="/favicon.svg" alt="" className="h-8 w-8 shrink-0" />
      {!collapsed && (
        <div className="leading-tight">
          <div className="text-sm font-semibold text-slate-900 dark:text-white">Minolta Chem</div>
          <div className="text-[11px] text-slate-500">Sales ERP + FMS</div>
        </div>
      )}
    </div>
  );
}

function NavList({ user, collapsed, onNavigate }) {
  return (
    <nav className="flex-1 space-y-5 overflow-y-auto px-3 py-4">
      {NAV_SECTIONS.map((section) => {
        const items = section.items.filter((i) => i.roles.includes(user.role));
        if (!items.length) return null;
        return (
          <div key={section.title}>
            {!collapsed && (
              <div className="mb-1.5 px-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                {section.title}
              </div>
            )}
            <ul className="space-y-0.5">
              {items.map(({ to, label, icon: Icon }) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    onClick={onNavigate}
                    title={collapsed ? label : undefined}
                    className={({ isActive }) =>
                      `flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium transition ${
                        collapsed ? 'justify-center' : ''
                      } ${
                        isActive
                          ? 'bg-brand-50 text-brand-800 dark:bg-brand-900/40 dark:text-brand-200'
                          : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800'
                      }`
                    }
                  >
                    <Icon className="h-[18px] w-[18px] shrink-0" />
                    {!collapsed && <span>{label}</span>}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </nav>
  );
}

export default function StaffLayout() {
  const { user, logout } = useAuth();
  const { dark, toggle } = useTheme();
  const navigate = useNavigate();
  const location = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('mc-sidebar') === 'collapsed';
    } catch {
      return false;
    }
  });

  // Close the mobile menu whenever the page changes.
  useEffect(() => setMobileOpen(false), [location.pathname]);

  const toggleCollapsed = () => {
    setCollapsed((c) => {
      try {
        localStorage.setItem('mc-sidebar', c ? 'open' : 'collapsed');
      } catch {
        /* ignore */
      }
      return !c;
    });
  };

  const doLogout = () =>
    logout.mutate(undefined, { onSettled: () => navigate('/login', { replace: true }) });

  return (
    <div className="flex h-full min-h-screen">
      {/* ---------- Desktop sidebar ---------- */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-slate-200 bg-white transition-[width] duration-200 lg:flex
          dark:border-slate-800 dark:bg-slate-900 ${collapsed ? 'w-[68px]' : 'w-60'}`}
      >
        <Brand collapsed={collapsed} />
        <NavList user={user} collapsed={collapsed} />
        <button
          onClick={toggleCollapsed}
          className="m-3 flex items-center justify-center gap-2 rounded-lg py-2 text-xs text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
        >
          {collapsed ? (
            <PanelLeftOpen className="h-4 w-4" />
          ) : (
            <PanelLeftClose className="h-4 w-4" />
          )}
          {!collapsed && 'Collapse'}
        </button>
      </aside>

      {/* ---------- Mobile sidebar (slide-over) ---------- */}
      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div className="absolute inset-0 bg-slate-900/50" onClick={() => setMobileOpen(false)} />
          <aside className="absolute inset-y-0 left-0 flex w-64 flex-col bg-white shadow-xl dark:bg-slate-900">
            <div className="flex items-center justify-between pr-2">
              <Brand />
              <button
                onClick={() => setMobileOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <NavList user={user} onNavigate={() => setMobileOpen(false)} />
          </aside>
        </div>
      )}

      {/* ---------- Main column ---------- */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-2 border-b border-slate-200 bg-white/90 px-3 backdrop-blur sm:px-5 dark:border-slate-800 dark:bg-slate-900/90">
          <button
            onClick={() => setMobileOpen(true)}
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Open menu"
          >
            <Menu className="h-5 w-5" />
          </button>
          <div className="flex-1" />
          <button
            onClick={toggle}
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={dark ? 'Light mode' : 'Dark mode'}
          >
            {dark ? <Sun className="h-5 w-5" /> : <Moon className="h-5 w-5" />}
          </button>
          <div className="flex items-center gap-2.5 border-l border-slate-200 pl-3 dark:border-slate-800">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800 dark:bg-brand-900 dark:text-brand-200">
              {user.name?.[0]?.toUpperCase() ?? '?'}
            </div>
            <div className="hidden leading-tight sm:block">
              <div className="text-sm font-medium text-slate-900 dark:text-white">{user.name}</div>
              <div className="text-[11px] text-slate-500">{ROLE_LABEL[user.role]}</div>
            </div>
          </div>
          <button
            onClick={doLogout}
            className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Log out"
            title="Log out"
          >
            <LogOut className="h-5 w-5" />
          </button>
        </header>

        <main className="min-w-0 flex-1 p-4 sm:p-6">
          <Suspense
            fallback={
              <div className="h-64 animate-pulse rounded-xl bg-slate-200 dark:bg-slate-800" />
            }
          >
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
