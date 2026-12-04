import { NavLink, Outlet } from 'react-router-dom';
import { LogOut } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import { CompanyLogo } from '../components/CompanyLogo';
import { NotificationBell } from '../components/NotificationBell';
import { PartnerAgencyLogo } from '../components/PartnerAgencyLogo';

export function PartnerPortalLayout() {
  const { user, logout } = useAuth();

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col">
      {/* Three-zone Top Bar */}
      <header className="bg-white border-b border-slate-200 sticky top-0 z-30">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand logo */}
          <NavLink to="/partner/candidates" className="shrink-0">
            <CompanyLogo variant="light" size="sm" label="Gesgar Partner" />
          </NavLink>

          {/* Zone 2: Clean single-line text nav links */}
          <nav className="flex items-center gap-6 text-sm font-medium" aria-label="Partner portal navigation">
            <NavLink
              to="/partner/candidates"
              className={({ isActive }) =>
                `whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  isActive
                    ? 'border-[#9f8e3e] text-slate-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`
              }
            >
              Available Pool
            </NavLink>
            <NavLink
              to="/partner/my-picks"
              className={({ isActive }) =>
                `whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors ${
                  isActive
                    ? 'border-[#9f8e3e] text-slate-900'
                    : 'border-transparent text-slate-600 hover:text-slate-900'
                }`
              }
            >
              My Picks &amp; Holds
            </NavLink>
          </nav>

          {/* Zone 3: Account action & notifications */}
          <div className="flex items-center gap-3 shrink-0">
            <NotificationBell />
            <div className="hidden md:inline-flex items-center gap-2 max-w-[240px]">
              <PartnerAgencyLogo
                agencyId={user?.agencyId}
                name={user?.agencyName || user?.fullName}
                logoUrl={user?.agencyLogoUrl}
                size="xs"
              />
              <span className="text-xs font-medium text-slate-700 whitespace-nowrap truncate">
                {user?.agencyName || user?.fullName}
              </span>
            </div>
            <button
              type="button"
              onClick={() => void logout()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 lg:py-8">
        <Outlet />
      </main>
    </div>
  );
}
