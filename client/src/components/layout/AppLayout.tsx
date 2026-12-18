import React from 'react';
import { Briefcase, LogOut, ShieldCheck } from 'lucide-react';
import { Link, NavLink, Outlet, useLocation } from 'react-router-dom';
import type { UserRole } from '../../api/types';
import { useAuth } from '../../context/AuthContext';
import { NotificationBell } from '../notifications/NotificationBell';
import { Badge } from '../ui/Badge';

interface NavItem {
  to: string;
  label: string;
  roles: ReadonlyArray<UserRole>;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/dashboard', label: 'Dashboard', roles: ['client', 'freelancer', 'admin'] },
  { to: '/projects', label: 'Projects', roles: ['client', 'freelancer', 'admin'] },
  { to: '/gigs', label: 'Gigs', roles: ['client', 'freelancer', 'admin'] },
  { to: '/my-projects', label: 'My Projects', roles: ['client'] },
  { to: '/projects/new', label: 'Post Project', roles: ['client'] },
  { to: '/my-proposals', label: 'My Proposals', roles: ['freelancer'] },
  { to: '/contracts', label: 'Contracts', roles: ['client', 'freelancer'] },
  { to: '/payments', label: 'Payments', roles: ['client', 'freelancer'] },
  { to: '/profile', label: 'Profile', roles: ['freelancer'] },
  { to: '/admin', label: 'Admin', roles: ['admin'] },
];

const ROLE_TONE: Record<UserRole, 'indigo' | 'emerald' | 'amber'> = {
  client: 'indigo',
  freelancer: 'emerald',
  admin: 'amber',
};

export function AppLayout(): React.ReactElement {
  const { user, logout, logoutAll } = useAuth();
  const { pathname } = useLocation();
  const mobileNav = React.useRef<HTMLElement>(null);

  React.useLayoutEffect(() => {
    const nav = mobileNav.current;
    if (!nav) return;
    const revealActive = () => {
      const current = nav.querySelector<HTMLElement>('[aria-current="page"]');
      if (current) nav.scrollLeft = current.offsetLeft - (nav.clientWidth - current.offsetWidth) / 2;
    };
    const observer = new ResizeObserver(revealActive);
    observer.observe(nav);
    revealActive();
    return () => observer.disconnect();
  }, [pathname]);

  const visibleLinks = user ? NAV_ITEMS.filter((item) => item.roles.includes(user.role)) : [];

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-6">
            <Link
              to="/dashboard"
              className="flex items-center gap-2 text-lg font-bold tracking-tight text-slate-900"
            >
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
                <Briefcase className="h-4 w-4" aria-hidden="true" />
              </span>
              SkillBridge
            </Link>

            <nav aria-label="Primary navigation" className="hidden items-center gap-1 xl:flex">
              {visibleLinks.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.to === '/projects'}
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-2 text-sm font-medium transition ${
                      isActive
                        ? 'bg-indigo-50 text-indigo-700'
                        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
          </div>

          {user && (
            <div className="flex items-center gap-3">
              <NotificationBell />

              <div className="hidden items-center gap-2 sm:flex">
                <span className="max-w-28 truncate text-sm font-medium text-slate-700">{user.name}</span>
                <Badge tone={ROLE_TONE[user.role]}>{user.role}</Badge>
              </div>

              <button
                type="button"
                onClick={() => void logout()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition hover:bg-slate-50"
              >
                <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                Sign out
              </button>

              <button
                type="button"
                title="Revoke all active sessions"
                onClick={() => void logoutAll()}
                className="hidden items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-500 transition hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700 lg:inline-flex"
              >
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                All devices
              </button>
            </div>
          )}
        </div>
        <nav ref={mobileNav} aria-label="Mobile navigation" className="relative flex gap-1 overflow-x-auto px-3 pb-2 xl:hidden">
          {visibleLinks.map((item) => (
            <NavLink key={item.to} to={item.to} end className={({ isActive }) =>
              'whitespace-nowrap rounded-lg px-3 py-2 text-sm font-medium ' +
              (isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600')
            }>{item.label}</NavLink>
          ))}
        </nav>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-8 sm:px-6 lg:px-8">
        <Outlet />
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          <span>SkillBridge Marketplace</span>
          <span>Prices in INR</span>
        </div>
      </footer>
    </div>
  );
}
