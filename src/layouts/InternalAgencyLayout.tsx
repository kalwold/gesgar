import { useState } from 'react';
import { NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  Building2,
  LayoutDashboard,
  LogOut,
  Menu,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { CompanyLogo } from '../components/CompanyLogo';
import { NotificationBell } from '../components/NotificationBell';

const BASE_NAV_ITEMS = [
  { to: '/agency/dashboard', label: 'Dashboard', icon: LayoutDashboard, adminOnly: false },
  { to: '/agency/applicants', label: 'Applicants Directory', icon: Users, adminOnly: false },
  { to: '/agency/partners', label: 'Partner Agencies', icon: Building2, adminOnly: false },
  { to: '/agency/users', label: 'User Management', icon: ShieldCheck, adminOnly: true },
];

export function InternalAgencyLayout() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems = BASE_NAV_ITEMS.filter((item) => !item.adminOnly || user?.role === 'ADMIN');

  const getBreadcrumb = () => {
    if (location.pathname.startsWith('/agency/applicants/')) {
      return 'Agency Operations / Applicants Directory / Applicant Profile';
    }
    if (location.pathname.startsWith('/agency/applicants')) {
      return 'Agency Operations / Applicants Directory';
    }
    if (location.pathname.startsWith('/agency/partners')) {
      return 'Agency Operations / Partner Agencies & Quotas';
    }
    if (location.pathname.startsWith('/agency/users')) {
      return 'Agency Operations / Users & Access Provisioning';
    }
    return 'Agency Operations / Executive Dashboard';
  };

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-slate-900 text-slate-100 border-r border-slate-800">
        <div className="h-14 flex items-center px-5 border-b border-slate-800">
          <CompanyLogo variant="dark" size="sm" />
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1" aria-label="Agency navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  `flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors whitespace-nowrap ${
                    isActive
                      ? 'bg-[#9f8e3e] text-slate-950 font-semibold'
                      : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                  }`
                }
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800 space-y-3">
          <div className="min-w-0">
            <p className="text-sm font-medium text-white truncate">{user?.fullName}</p>
            <p className="text-xs text-slate-400 truncate">
              {user?.role === 'ADMIN' ? 'Agency Administrator' : 'Operations Staff'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Sidebar Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/60"
            onClick={() => setMobileMenuOpen(false)}
          />
          <aside className="relative w-64 max-w-xs bg-slate-900 text-slate-100 flex flex-col z-50">
            <div className="h-14 flex items-center justify-between px-5 border-b border-slate-800">
              <CompanyLogo variant="dark" size="sm" />
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-300 hover:text-white"
                aria-label="Close menu"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                return (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    onClick={() => setMobileMenuOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2.5 rounded-md text-sm font-medium transition-colors ${
                        isActive
                          ? 'bg-[#9f8e3e] text-slate-950 font-semibold'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`
                    }
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span>{item.label}</span>
                  </NavLink>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={() => void logout()}
                className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 bg-slate-800 rounded-md"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-md border border-slate-200"
              aria-label="Open menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <p className="text-xs font-medium text-slate-500 truncate">{getBreadcrumb()}</p>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <NotificationBell />
            <span className="hidden sm:inline text-xs text-slate-600 whitespace-nowrap">
              {user?.email}
            </span>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
