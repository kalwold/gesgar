import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, CheckCircle2, Clock, PlaneTakeoff, Users } from 'lucide-react';
import { dashboardApi } from '../../api/services';
import { formatDateTime } from '../../utils/dateUtils';

export function DashboardPage() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['dashboard-summary'],
    queryFn: dashboardApi.getSummary,
  });


  console.log("data: ", data)
  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="h-7 w-64 bg-slate-200 rounded animate-pulse" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="h-28 bg-white border border-slate-200 rounded-lg p-4 animate-pulse" />
          ))}
        </div>
        <div className="h-80 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="bg-white border border-red-200 rounded-lg p-6 text-center space-y-3">
        <p className="text-sm font-medium text-slate-900">Unable to load dashboard summary.</p>
        <button
          type="button"
          onClick={() => void refetch()}
          className="px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800"
        >
          Retry
        </button>
      </div>
    );
  }

  const kpis = [
    {
      label: 'Total Applicants',
      value: data.totalApplicants,
      detail: 'Active registry profiles',
      icon: Users,
      tone: 'text-slate-900',
    },
    {
      label: 'Ready for Partner',
      value: data.readyForPartnerCount,
      detail: 'Available in partner pool',
      icon: CheckCircle2,
      tone: 'text-brand-700',
    },
    {
      label: 'Held / Picked',
      value: data.heldOrPickedCount,
      detail: 'Exclusive partner pipeline',
      icon: Clock,
      tone: 'text-emerald-700',
    },
    {
      label: 'Deployed',
      value: data.deployedCount,
      detail: 'Completed placements',
      icon: PlaneTakeoff,
      tone: 'text-teal-700',
    },
    {
      label: 'Expiring in 30 Days',
      value: data.expiringDocs30DaysCount,
      detail: `${data.expiringDocs60DaysCount} within 60 days`,
      icon: AlertTriangle,
      tone: data.expiringDocs30DaysCount > 0 ? 'text-amber-700' : 'text-slate-900',
    },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Agency Operations Overview
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Applicant readiness, compliance expiry monitoring, and partner selection activity.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <Link
            to="/agency/applicants?expiring=true"
            className="px-3.5 py-2 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-md hover:bg-amber-100 whitespace-nowrap"
          >
            Review Expiring Docs ({data.expiringDocs60DaysCount})
          </Link>
          <Link
            to="/agency/applicants"
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 whitespace-nowrap"
          >
            Applicants Directory
            <ArrowRight className="w-3.5 h-3.5" />
          </Link>
        </div>
      </div>

      {/* KPI Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <div
              key={kpi.label}
              className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col justify-between"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-600">{kpi.label}</span>
                <Icon className="w-4 h-4 text-slate-400 shrink-0" />
              </div>
              <div className="mt-3">
                <p className={`font-mono tabular-nums text-3xl font-semibold ${kpi.tone}`}>
                  {kpi.value}
                </p>
                <p className="text-xs text-slate-500 mt-1">{kpi.detail}</p>
              </div>
            </div>
          );
        })}
      </div>

      {/* Recent Partner Pick & Compliance Activity */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Recent Partner &amp; Compliance Activity</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Real-time log of partner reservations, document verifications, and stage transitions.
            </p>
          </div>
          <Link
            to="/agency/applicants"
            className="text-xs font-medium text-brand-700 hover:underline whitespace-nowrap"
          >
            View all applicants
          </Link>
        </div>

        {data.recentActivity.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No recent partner pick activity recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                  <th className="px-5 py-2.5">Timestamp</th>
                  <th className="px-5 py-2.5">Actor</th>
                  <th className="px-5 py-2.5">Action</th>
                  <th className="px-5 py-2.5">Details</th>
                  <th className="px-5 py-2.5 text-right">Applicant</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {data.recentActivity.map((evt) => (
                  <tr key={evt.id} className="hover:bg-slate-50/70 transition-colors h-11">
                    <td className="px-5 py-2.5 text-xs text-slate-500 font-mono tabular-nums whitespace-nowrap">
                      {formatDateTime(evt.timestamp)}
                    </td>
                    <td className="px-5 py-2.5 text-xs font-medium text-slate-800 whitespace-nowrap">
                      {evt.actorName}
                    </td>
                    <td className="px-5 py-2.5 text-xs font-medium text-slate-900 whitespace-nowrap">
                      {evt.action}
                    </td>
                    <td className="px-5 py-2.5 text-xs text-slate-600 max-w-md truncate">
                      {evt.details}
                    </td>
                    <td className="px-5 py-2.5 text-right whitespace-nowrap">
                      <Link
                        to={`/agency/applicants/${evt.applicantId}`}
                        className="text-xs font-medium text-brand-700 hover:underline"
                      >
                        Open Profile
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
