import { Link, Navigate, useLocation, useParams } from "react-router-dom";
import { useAuth } from "../auth/AuthContext";
import { use } from "react";
import { useQuery } from "@tanstack/react-query";
import { applicantsApi } from "../api/services";
import e from "express";
import { CompanyLogo } from "../components/CompanyLogo";
import { ArrowRight, CheckCircle2, Globe2, Lock, User } from "lucide-react";
import { PlacementStatusTag } from "../components/StatusIndicator";

const EmployeeQrLandingPage = () => {
    const { id } = useParams<{ id: string }>();
    const { user, isAuthenticated, isInitializing } = useAuth();
    const location = useLocation();

    const shouldFetchPublic = !isInitializing && (!isAuthenticated || !user) && Boolean(id);

    const {
        data: employee,
        isLoading,
        isError,
    } = useQuery({
        queryKey: ['employee', id],

        queryFn: () => applicantsApi.getPublicSummary(id!),
        enabled: shouldFetchPublic,
        retry: false,

    });

  if (isInitializing) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-4">
        <div className="flex flex-col items-center gap-3">
          <CompanyLogo variant="light" size="md" />
          <div className="w-6 h-6 border-2 border-[#9f8e3e] border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    );
  }

    // Authenticated users scanning the QR redirect straight to their role's full employee profile
  if (isAuthenticated && user && id) {
    const target =
      user.role === 'PARTNER_AGENCY' ? `/partner/candidates/${id}` : `/agency/applicants/${id}`;
    return <Navigate to={target} replace />;
  }

return(
      <div className="min-h-screen bg-slate-50 flex flex-col">
      <header className="bg-white border-b border-slate-200">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <CompanyLogo variant="light" size="sm" />
          <Link
            to="/login"
            state={{ from: location }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-slate-900 hover:bg-slate-800 rounded-md whitespace-nowrap shrink-0 transition-colors"
          >
            <Lock className="w-3.5 h-3.5 text-[#9f8e3e]" />
            Sign In for Full Dossier
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8">
        {isLoading ? (
          <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-4">
            <div className="flex items-center gap-4">
              <div className="w-20 h-20 rounded-lg bg-slate-200 animate-pulse shrink-0" />
              <div className="space-y-2 flex-1">
                <div className="h-5 bg-slate-200 rounded w-48 animate-pulse" />
                <div className="h-4 bg-slate-200 rounded w-32 animate-pulse" />
              </div>
            </div>
            <div className="h-28 bg-slate-100 rounded animate-pulse" />
          </div>
        ) : isError || !employee ? (
          <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-3">
            <h1 className="font-display text-lg font-bold text-slate-900">
              Employee Record Not Found
            </h1>
            <p className="text-sm text-slate-600 max-w-md mx-auto">
              This QR code does not match an active Gesgar candidate file, or the record has been
              removed.
            </p>
            <div className="pt-2">
              <Link
                to="/login"
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-brand-700 hover:bg-brand-800 rounded-md"
              >
                Go to Gesgar Portal
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            {/* Branded Top Stripe */}
            <div className="bg-slate-900 px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b-2 border-[#9f8e3e]">
              <div className="flex items-center gap-2 text-xs font-medium text-[#d8c97e]">
                <CheckCircle2 className="w-4 h-4 text-[#9f8e3e] shrink-0" />
                <span>Verified Gesgar Employee Profile</span>
              </div>
              <span className="font-mono tabular-nums text-xs text-slate-300">
                Ref: {employee.referenceCode}
              </span>
            </div>

            <div className="p-6 space-y-6">
              {/* Primary Candidate Identity */}
              <div className="flex flex-col sm:flex-row sm:items-start gap-5">
                {
                // employee.photoUrl ? (
                //   <img
                //     src={employee.photoUrl}
                //     alt={employee.fullName}
                //     referrerPolicy="no-referrer"
                //     className="w-24 h-24 rounded-lg object-cover border border-slate-200 shrink-0"
                //   />
                // ) :
                 (
                  <div className="w-24 h-24 rounded-lg bg-slate-100 border border-slate-200 flex items-center justify-center text-slate-400 shrink-0">
                    <User className="w-8 h-8" />
                  </div>
                )}

                <div className="flex-1 min-w-0 space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
                      {employee.fullName}
                    </h1>
                    <PlacementStatusTag status={employee.placementStatus} />
                  </div>
                  <p className="text-sm font-medium text-slate-800">{employee.jobTitle}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{employee.nationality}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{employee.age} yrs</span>
                    <span aria-hidden="true">·</span>
                    <span>{employee.jobCategory}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">
                      {employee.experienceYears} yrs experience
                    </span>
                  </div>
                </div>
              </div>

              {/* Key Employment Metrics */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 py-4 border-y border-slate-200">
                <div>
                  <p className="text-xs text-slate-500">Monthly Salary</p>
                  <p className="font-mono tabular-nums text-sm font-semibold text-slate-900 mt-0.5">
                    {employee.monthlySalary}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Education</p>
                  <p className="text-sm font-medium text-slate-900 mt-0.5">
                    {employee.educationLevel}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Preferred Countries</p>
                  <p className="text-sm font-medium text-slate-900 mt-0.5">
                    {employee.preferredCountries.join(', ')}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Verified Documents</p>
                  <p className="font-mono tabular-nums text-sm font-semibold text-emerald-700 mt-0.5">
                    {employee.documentsVerifiedCount} / {employee.documentsTotalCount}
                  </p>
                </div>
              </div>

              {/* Bio & Qualifications */}
              {employee.bio && (
                <div>
                  <h2 className="text-xs font-semibold text-slate-700 mb-1.5">Candidate Summary</h2>
                  <p className="text-sm text-slate-700 leading-relaxed">{employee.bio}</p>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                <div>
                  <h2 className="text-xs font-semibold text-slate-700 mb-1.5">Languages</h2>
                  <p className="text-xs text-slate-600">
                    {employee.languages.length > 0
                      ? employee.languages
                          .map((l) => `${l.language} (${l.proficiency.toLowerCase()})`)
                          .join(' · ')
                      : 'Not specified'}
                  </p>
                </div>
                <div>
                  <h2 className="text-xs font-semibold text-slate-700 mb-1.5">Skills</h2>
                  <p className="text-xs text-slate-600">
                    {employee.skills.length > 0 ? employee.skills.join(' · ') : 'Not specified'}
                  </p>
                </div>
              </div>

              {/* Auth CTA for full vault */}
              <div className="pt-4 border-t border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <p className="text-xs text-slate-500 flex items-center gap-1.5">
                  <Globe2 className="w-3.5 h-3.5 text-[#9f8e3e] shrink-0" />
                  <span>
                    Authorized Gesgar staff and partner agencies can sign in to view passport, visa,
                    and medical documents.
                  </span>
                </p>
                <Link
                  to="/login"
                  state={{ from: location }}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-brand-700 hover:bg-brand-800 rounded-md whitespace-nowrap shrink-0 transition-colors"
                >
                  Open Full Employee File
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
)
}

export default EmployeeQrLandingPage;