import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Building2, Plus, X } from 'lucide-react';
import { agenciesApi } from '../../api/services';
import { useToast } from '../../components/ToastContext';

const quotaSchema = z.object({
  jobCategory: z.string().min(2, 'Category required'),
  targetCountry: z.string().min(2, 'Country required'),
  openQuota: z.coerce.number().int().min(1, 'Minimum 1 slot').max(500),
  salaryBandUsd: z.string().min(3, 'Salary band required'),
  deadlineDate: z.string().min(8, 'Deadline required'),
});

type QuotaFormValues = z.infer<typeof quotaSchema>;

export function PartnerAgenciesPage() {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const [selectedAgencyId, setSelectedAgencyId] = useState<string | null>(null);

  const { data: agencies, isLoading, isError, refetch } = useQuery({
    queryKey: ['partner-agencies'],
    queryFn: agenciesApi.list,
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<QuotaFormValues>({
    resolver: zodResolver(quotaSchema) as never,
    defaultValues: {
      jobCategory: 'Industrial & Welding',
      targetCountry: 'Germany',
      openQuota: 10,
      salaryBandUsd: '$2,400 - $3,100',
      deadlineDate: '2027-03-30',
    },
  });

  const addQuotaMutation = useMutation({
    mutationFn: (values: QuotaFormValues) =>
      agenciesApi.createQuota(selectedAgencyId!, values),
    onSuccess: () => {
      pushToast({ variant: 'success', title: 'Demand quota added' });
      void queryClient.invalidateQueries({ queryKey: ['partner-agencies'] });
      setSelectedAgencyId(null);
      reset();
    },
    onError: () => {
      pushToast({ variant: 'error', title: 'Failed to create demand quota' });
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'ACTIVE' | 'SUSPENDED' }) =>
      agenciesApi.toggleAgencyStatus(id, status),
    onSuccess: () => {
      pushToast({ variant: 'info', title: 'Partner agency status updated' });
      void queryClient.invalidateQueries({ queryKey: ['partner-agencies'] });
    },
  });

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
          Partner Agencies &amp; Demand Quotas
        </h1>
        <p className="text-sm text-slate-500 mt-0.5">
          Manage accredited international recruitment partners, category access scopes, and open
          manpower quotas.
        </p>
      </div>

      {isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 2 }).map((_, idx) => (
            <div key={idx} className="h-44 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : isError || !agencies ? (
        <div className="bg-white border border-red-200 rounded-lg p-6 text-center">
          <p className="text-sm text-slate-800 mb-3">Could not load partner agencies.</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="px-4 py-2 text-xs font-medium text-white bg-sky-700 rounded-md"
          >
            Retry
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {agencies.map((agency) => (
            <div
              key={agency.id}
              className="bg-white border border-slate-200 rounded-lg overflow-hidden"
            >
              <div className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-200">
                <div className="space-y-1">
                  <div className="flex items-center gap-2.5">
                    <Building2 className="w-4 h-4 text-sky-700 shrink-0" />
                    <h2 className="text-base font-semibold text-slate-900">{agency.name}</h2>
                    <span
                      className={`px-2 py-0.5 rounded border text-xs font-medium ${
                        agency.status === 'ACTIVE'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-red-50 text-red-800 border-red-200'
                      }`}
                    >
                      {agency.status === 'ACTIVE' ? 'Active Partner' : 'Suspended'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span className="font-mono">{agency.registrationNumber}</span>
                    <span aria-hidden="true">·</span>
                    <span>{agency.country}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      Contact: {agency.contactPerson} ({agency.contactEmail})
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 pt-1">
                    Access Scope: {agency.allowedCountries.join(', ')} · Categories:{' '}
                    {agency.allowedCategories.join(', ')}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-6 shrink-0">
                  <div className="flex items-center gap-5 text-right">
                    <div>
                      <p className="text-[11px] text-slate-500">Active Holds</p>
                      <p className="font-mono tabular-nums text-lg font-semibold text-amber-700">
                        {agency.activeHoldsCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Confirmed Picks</p>
                      <p className="font-mono tabular-nums text-lg font-semibold text-emerald-700">
                        {agency.confirmedPicksCount}
                      </p>
                    </div>
                    <div>
                      <p className="text-[11px] text-slate-500">Deployed</p>
                      <p className="font-mono tabular-nums text-lg font-semibold text-slate-900">
                        {agency.deployedCount}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        toggleStatusMutation.mutate({
                          id: agency.id,
                          status: agency.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE',
                        })
                      }
                      className="px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                    >
                      {agency.status === 'ACTIVE' ? 'Suspend Access' : 'Restore Access'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedAgencyId(agency.id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-sky-700 rounded-md hover:bg-sky-800 whitespace-nowrap"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Quota
                    </button>
                  </div>
                </div>
              </div>

              {/* Quotas table */}
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-xs font-medium text-slate-600">
                      <th className="px-5 py-2">Job Category</th>
                      <th className="px-5 py-2">Target Country</th>
                      <th className="px-5 py-2">Salary Band</th>
                      <th className="px-5 py-2 text-right">Filled / Open Quota</th>
                      <th className="px-5 py-2 text-right">Target Deadline</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 text-xs">
                    {agency.quotas.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="px-5 py-4 text-slate-500 text-center">
                          No active job demand quotas assigned.
                        </td>
                      </tr>
                    ) : (
                      agency.quotas.map((q) => (
                        <tr key={q.id} className="h-10">
                          <td className="px-5 py-2 font-medium text-slate-800">{q.jobCategory}</td>
                          <td className="px-5 py-2 text-slate-600">{q.targetCountry}</td>
                          <td className="px-5 py-2 font-mono tabular-nums text-slate-700">
                            {q.salaryBandUsd}
                          </td>
                          <td className="px-5 py-2 text-right font-mono tabular-nums text-slate-900">
                            {q.filledCount} / {q.openQuota}
                          </td>
                          <td className="px-5 py-2 text-right font-mono tabular-nums text-slate-600">
                            {q.deadlineDate}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Add Quota Modal */}
      {selectedAgencyId && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">Add Partner Demand Quota</h3>
              <button
                type="button"
                onClick={() => setSelectedAgencyId(null)}
                className="p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit((vals) => addQuotaMutation.mutate(vals))}
              className="p-5 space-y-4"
            >
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">Job Category</label>
                <select
                  {...register('jobCategory')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                >
                  <option value="Industrial & Welding">Industrial &amp; Welding</option>
                  <option value="Healthcare">Healthcare</option>
                  <option value="Electrical & HVAC">Electrical &amp; HVAC</option>
                  <option value="Hospitality & Culinary">Hospitality &amp; Culinary</option>
                  <option value="Logistics & Transport">Logistics &amp; Transport</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Target Country
                  </label>
                  <input
                    {...register('targetCountry')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {errors.targetCountry && (
                    <p className="text-[11px] text-red-600 mt-1">{errors.targetCountry.message}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Open Quota</label>
                  <input
                    type="number"
                    {...register('openQuota')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Salary Band (USD)
                  </label>
                  <input
                    {...register('salaryBandUsd')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Deadline</label>
                  <input
                    type="date"
                    {...register('deadlineDate')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setSelectedAgencyId(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addQuotaMutation.isPending}
                  className="px-4 py-2 text-xs font-medium text-white bg-sky-700 rounded-md hover:bg-sky-800"
                >
                  {addQuotaMutation.isPending ? 'Saving...' : 'Save Quota'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
