import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { ProtectedRoute } from './auth/ProtectedRoute';
import { ToastProvider } from './components/ToastContext';
import { InternalAgencyLayout } from './layouts/InternalAgencyLayout';
import { PartnerPortalLayout } from './layouts/PartnerPortalLayout';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { ApplicantProfilePage } from './pages/agency/ApplicantProfilePage';
import { ApplicantsDirectoryPage } from './pages/agency/ApplicantsDirectoryPage';
import { DashboardPage } from './pages/agency/DashboardPage';
import { PartnerAgenciesPage } from './pages/agency/PartnerAgenciesPage';
import { UsersPage } from './pages/agency/UsersPage';
import { PartnerCandidateDetailPage } from './pages/partner/PartnerCandidateDetailPage';
import { PartnerCandidatesPage } from './pages/partner/PartnerCandidatesPage';
import { PartnerMyPicksPage } from './pages/partner/PartnerMyPicksPage';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

function RoleLandingRedirect() {
  const { user, isAuthenticated, isInitializing } = useAuth();
  if (isInitializing) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="w-6 h-6 border-2 border-brand-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!isAuthenticated || !user) {
    return <Navigate to="/login" replace />;
  }
  return (
    <Navigate
      to={user.role === 'PARTNER_AGENCY' ? '/partner/candidates' : '/agency/dashboard'}
      replace
    />
  );
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <ToastProvider>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/register" element={<RegisterPage />} />
              <Route path="/" element={<RoleLandingRedirect />} />

              {/* Internal Agency Portal (ADMIN & STAFF) */}
              <Route element={<ProtectedRoute allowedRoles={['ADMIN', 'STAFF']} />}>
                <Route element={<InternalAgencyLayout />}>
                  <Route path="/agency/dashboard" element={<DashboardPage />} />
                  <Route path="/agency/applicants" element={<ApplicantsDirectoryPage />} />
                  <Route path="/agency/applicants/:id" element={<ApplicantProfilePage />} />
                  <Route path="/agency/partners" element={<PartnerAgenciesPage />} />
                </Route>
              </Route>

              {/* Admin-Only System Routes */}
              <Route element={<ProtectedRoute allowedRoles={['ADMIN']} />}>
                <Route element={<InternalAgencyLayout />}>
                  <Route path="/agency/users" element={<UsersPage />} />
                </Route>
              </Route>

              {/* Partner Agency Portal (PARTNER_AGENCY) */}
              <Route element={<ProtectedRoute allowedRoles={['PARTNER_AGENCY']} />}>
                <Route element={<PartnerPortalLayout />}>
                  <Route path="/partner/candidates" element={<PartnerCandidatesPage />} />
                  <Route path="/partner/candidates/:id" element={<PartnerCandidateDetailPage />} />
                  <Route path="/partner/my-picks" element={<PartnerMyPicksPage />} />
                </Route>
              </Route>

              <Route path="*" element={<RoleLandingRedirect />} />
            </Routes>
          </AuthProvider>
        </ToastProvider>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
