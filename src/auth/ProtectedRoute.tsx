import React from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from './AuthContext';
import type { UserRole } from '../types';

interface ProtectedRouteProps {
  allowedRoles: UserRole[];
}

export function ProtectedRoute({ allowedRoles }: ProtectedRouteProps) {
  const { user, isAuthenticated, isInitializing } = useAuth();
  const location = useLocation();

  if (isInitializing) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="w-72 space-y-3">
          <div className="h-4 bg-slate-200 rounded animate-pulse w-2/3 mx-auto" />
          <div className="h-3 bg-slate-200 rounded animate-pulse w-1/2 mx-auto" />
        </div>
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login" state={{ from: location }} replace />;
  }

  if (!allowedRoles.includes(user.role)) {
    const fallbackRoute = user.role === 'PARTNER_AGENCY' ? '/partner/candidates' : '/agency/dashboard';
    return <Navigate to={fallbackRoute} replace />;
  }

  return <Outlet />;
}
