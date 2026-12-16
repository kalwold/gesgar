import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import axios from 'axios';
import {
  CheckCircle2,
  Copy,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Upload,
  X,
} from 'lucide-react';
import { agenciesApi } from '../../api/services';
import { useAuth } from '../../auth/AuthContext';
import { PartnerAgencyLogo } from '../../components/PartnerAgencyLogo';
import { useToast } from '../../components/ToastContext';
import type { PartnerAgency, PartnerAgencyStatus } from '../../types';

const HOUSEKEEPING_CATEGORIES = [
  'Live-In Housemaid',
  'General Housekeeping',
  'Housekeeper & Childcare',
  'Housekeeper & Elderly Care',
  'Villa & Estate Housekeeping',
] as const;

const quotaSchema = z.object({
  jobCategory: z.string().min(2, 'Category required'),
  targetCountry: z.string().min(2, 'Country required'),
  openQuota: z.coerce.number().int().min(1, 'Minimum 1 slot').max(500),
  salaryBand: z.string().min(3, 'Salary band required'),
  deadlineDate: z.string().min(8, 'Deadline required'),
});

type QuotaFormValues = z.infer<typeof quotaSchema>;

const partnerSchema = z
  .object({
    name: z.string().min(2, 'Agency name is required'),
    registrationNumber: z.string().min(3, 'Registration number is required'),
    country: z.string().min(2, 'Country is required'),
    contactPerson: z.string().min(2, 'Primary contact person is required'),
    contactEmail: z.string().email('Enter a valid contact email'),
    contactPhone: z.string().optional(),
    allowedCountriesText: z.string().min(2, 'Enter at least one allowed country'),
    allowedCategories: z.array(z.string()).min(1, 'Select at least one housekeeping category'),
    provisionLogin: z.boolean(),
    initialUserPassword: z.string().optional(),
  })
  .refine(
    (vals) => !vals.provisionLogin || (vals.initialUserPassword && vals.initialUserPassword.length >= 8),
    {
      message: 'Initial portal password must be at least 8 characters',
      path: ['initialUserPassword'],
    },
  );

type PartnerFormValues = z.infer<typeof partnerSchema>;

const editPartnerSchema = z.object({
  name: z.string().min(2, 'Agency name is required'),
  country: z.string().min(2, 'Country is required'),
  contactPerson: z.string().min(2, 'Contact person is required'),
  contactEmail: z.string().email('Enter a valid email'),
  contactPhone: z.string().optional(),
  allowedCountriesText: z.string().min(2, 'Enter at least one placement country'),
  allowedCategories: z.array(z.string()).min(1, 'Select at least one housekeeping category'),
});

type EditPartnerFormValues = z.infer<typeof editPartnerSchema>;

const AGENCY_STATUS_META: Record<PartnerAgencyStatus, { label: string; style: string }> = {
  ACTIVE: {
    label: 'Active Partner',
    style: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  PENDING_APPROVAL: {
    label: 'Pending Compliance Review',
    style: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  SUSPENDED: {
    label: 'Suspended',
    style: 'bg-red-50 text-red-800 border-red-200',
  },
};

export function PartnerAgenciesPage() {
  const { user } = useAuth();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | PartnerAgencyStatus>('ALL');
  const [selectedAgencyId, setSelectedAgencyId] = useState<string | null>(null);
  const [createPartnerOpen, setCreatePartnerOpen] = useState(false);
  const [editingAgency, setEditingAgency] = useState<PartnerAgency | null>(null);
  const [createLogoUrl, setCreateLogoUrl] = useState<string>('');
  const [editLogoUrl, setEditLogoUrl] = useState<string>('');

  const handleLogoFileSelect = (file: File | undefined, onLoaded: (dataUri: string) => void) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      pushToast({
        variant: 'error',
        title: 'Invalid logo file',
        description: 'Please upload a PNG, JPG, WebP, or SVG image.',
      });
      return;
    }
    if (file.size > 1.5 * 1024 * 1024) {
      pushToast({
        variant: 'error',
        title: 'Logo file too large',
        description: 'Partner agency logo must be 1.5 MB or smaller.',
      });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onLoaded(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const { data: agencies, isLoading, isError, refetch } = useQuery({
    queryKey: ['partner-agencies'],
    queryFn: agenciesApi.list,
  });

  const filteredAgencies = useMemo(() => {
    const list = agencies || [];
    const q = search.trim().toLowerCase();
    return list.filter((ag) => {
      if (statusFilter !== 'ALL' && ag.status !== statusFilter) return false;
      if (q) {
        const hit =
          ag.name.toLowerCase().includes(q) ||
          ag.registrationNumber.toLowerCase().includes(q) ||
          ag.country.toLowerCase().includes(q) ||
          ag.contactPerson.toLowerCase().includes(q);
        if (!hit) return false;
      }
      return true;
    });
  }, [agencies, search, statusFilter]);

  const kpis = useMemo(() => {
    const list = agencies || [];
    return {
      active: list.filter((a) => a.status === 'ACTIVE').length,
      pending: list.filter((a) => a.status === 'PENDING_APPROVAL').length,
      openQuotas: list.reduce(
        (sum, ag) => sum + ag.quotas.reduce((qs, q) => qs + Math.max(0, q.openQuota - q.filledCount), 0),
        0,
      ),
      activePicks: list.reduce((sum, ag) => sum + ag.activeHoldsCount + ag.confirmedPicksCount, 0),
    };
  }, [agencies]);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<QuotaFormValues>({
    resolver: zodResolver(quotaSchema) as never,
    defaultValues: {
      jobCategory: 'Live-In Housemaid',
      targetCountry: 'UAE',
      openQuota: 20,
      salaryBand: '2,000 - 2,800 AED',
      deadlineDate: '2027-03-30',
    },
  });

  const {
    register: registerPartner,
    handleSubmit: handleSubmitPartner,
    watch: watchPartner,
    setValue: setPartnerValue,
    reset: resetPartner,
    formState: { errors: partnerErrors },
  } = useForm<PartnerFormValues>({
    resolver: zodResolver(partnerSchema),
    defaultValues: {
      name: '',
      registrationNumber: '',
      country: 'UAE',
      contactPerson: '',
      contactEmail: '',
      contactPhone: '',
      allowedCountriesText: 'UAE, Saudi Arabia',
      allowedCategories: ['Live-In Housemaid', 'General Housekeeping'],
      provisionLogin: false,
      initialUserPassword: '',
    },
  });

  const {
    register: registerEdit,
    handleSubmit: handleSubmitEdit,
    watch: watchEdit,
    setValue: setEditValue,
    reset: resetEdit,
    formState: { errors: editErrors },
  } = useForm<EditPartnerFormValues>({
    resolver: zodResolver(editPartnerSchema),
  });

  const selectedPartnerCategories = watchPartner('allowedCategories');
  const createAgencyName = watchPartner('name');
  const provisionLoginEnabled = watchPartner('provisionLogin');
  const selectedEditCategories = watchEdit('allowedCategories') || [];
  const editAgencyName = watchEdit('name');

  const togglePartnerCategory = (category: string) => {
    const exists = selectedPartnerCategories.includes(category);
    const next = exists
      ? selectedPartnerCategories.filter((c) => c !== category)
      : [...selectedPartnerCategories, category];
    setPartnerValue('allowedCategories', next, { shouldValidate: true });
  };

  const toggleEditCategory = (category: string) => {
    const exists = selectedEditCategories.includes(category);
    const next = exists
      ? selectedEditCategories.filter((c) => c !== category)
      : [...selectedEditCategories, category];
    setEditValue('allowedCategories', next, { shouldValidate: true });
  };

  const openEditModal = (ag: PartnerAgency) => {
    setEditingAgency(ag);
    setEditLogoUrl(ag.logoUrl || '');
    resetEdit({
      name: ag.name,
      country: ag.country,
      contactPerson: ag.contactPerson,
      contactEmail: ag.contactEmail,
      contactPhone: ag.contactPhone || '',
      allowedCountriesText: ag.allowedCountries.join(', '),
      allowedCategories: ag.allowedCategories,
    });
  };

  const handleCopyRegistrationLink = () => {
    const url = `${window.location.origin}/register`;
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(url);
    }
    pushToast({
      variant: 'info',
      title: 'Partner registration link copied',
      description: url,
    });
  };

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

  const createPartnerMutation = useMutation({
    mutationFn: (values: PartnerFormValues) => {
      const allowedCountries = values.allowedCountriesText
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      return agenciesApi.create({
        name: values.name.trim(),
        registrationNumber: values.registrationNumber.trim(),
        country: values.country.trim(),
        contactPerson: values.contactPerson.trim(),
        contactEmail: values.contactEmail.trim(),
        contactPhone: values.contactPhone?.trim() || undefined,
        logoUrl: createLogoUrl || undefined,
        allowedCountries: allowedCountries.length > 0 ? allowedCountries : [values.country.trim()],
        allowedCategories: values.allowedCategories,
        initialUserPassword:
          values.provisionLogin && values.initialUserPassword
            ? values.initialUserPassword
            : undefined,
      });
    },
    onSuccess: (res) => {
      pushToast({
        variant: 'success',
        title: 'Partner agency registered',
        description: res.createdUser
          ? `${res.agency.name} and login for ${res.createdUser.email} created.`
          : `${res.agency.name} added to accredited partners.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['partner-agencies'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      if (res.createdUser) {
        void queryClient.invalidateQueries({ queryKey: ['system-users'] });
      }
      setCreatePartnerOpen(false);
      setCreateLogoUrl('');
      resetPartner();
    },
    onError: (err) => {
      const msg = axios.isAxiosError(err)
        ? (err.response?.data as { message?: string } | undefined)?.message
        : undefined;
      pushToast({
        variant: 'error',
        title: 'Failed to create partner agency',
        description: msg || 'Please check the agency details and try again.',
      });
    },
  });

  const editPartnerMutation = useMutation({
    mutationFn: ({ id, values }: { id: string; values: EditPartnerFormValues }) => {
      const allowedCountries = values.allowedCountriesText
        .split(',')
        .map((c) => c.trim())
        .filter(Boolean);
      return agenciesApi.update(id, {
        name: values.name.trim(),
        country: values.country.trim(),
        contactPerson: values.contactPerson.trim(),
        contactEmail: values.contactEmail.trim(),
        contactPhone: values.contactPhone?.trim() || '',
        logoUrl: editLogoUrl ? editLogoUrl : null,
        allowedCountries: allowedCountries.length > 0 ? allowedCountries : [values.country.trim()],
        allowedCategories: values.allowedCategories,
      });
    },
    onSuccess: (updated) => {
      pushToast({
        variant: 'success',
        title: 'Partner agency updated',
        description: `Updated access scopes for ${updated.name}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['partner-agencies'] });
      void queryClient.invalidateQueries({ queryKey: ['system-users'] });
      void queryClient.invalidateQueries({ queryKey: ['applicants'] });
      void queryClient.invalidateQueries({ queryKey: ['applicant'] });
      setEditingAgency(null);
      setEditLogoUrl('');
    },
    onError: () => {
      pushToast({ variant: 'error', title: 'Failed to update partner agency' });
    },
  });

  const toggleStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: PartnerAgencyStatus }) =>
      agenciesApi.toggleAgencyStatus(id, status),
    onSuccess: (updated) => {
      pushToast({
        variant: updated.status === 'ACTIVE' ? 'success' : 'info',
        title:
          updated.status === 'ACTIVE'
            ? 'Partner agency activated'
            : 'Partner agency status updated',
        description: `${updated.name} is now ${AGENCY_STATUS_META[updated.status].label.toLowerCase()}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['partner-agencies'] });
    },
  });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Partner Agencies &amp; Registration
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Onboard accredited international domestic placement partners, review pending
            registrations, and manage open housekeeping quotas.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* <button
            type="button"
            onClick={handleCopyRegistrationLink}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-50 rounded-md whitespace-nowrap"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy Self-Registration Link
          </button> */}
          <button
            type="button"
            onClick={() => setCreatePartnerOpen(true)}
            className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-brand-700 hover:bg-brand-800 rounded-md whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Register Partner Agency
          </button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Accredited Partners</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-emerald-700 mt-1">
            {kpis.active}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Pending Compliance Review</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-amber-700 mt-1">
            {kpis.pending}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Remaining Quota Slots</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-slate-900 mt-1">
            {kpis.openQuotas}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-lg p-4">
          <p className="text-xs font-medium text-slate-500">Active Holds &amp; Picks</p>
          <p className="font-mono tabular-nums text-2xl font-bold text-brand-700 mt-1">
            {kpis.activePicks}
          </p>
        </div>
      </div>

      {/* Filters */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by agency name, license number, country, or contact..."
            className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-brand-500"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'ALL' | PartnerAgencyStatus)}
          aria-label="Filter partner agencies by status"
          className="px-3 py-2 text-xs border border-slate-300 rounded-md bg-white text-slate-700"
        >
          <option value="ALL">All Partner Statuses</option>
          <option value="ACTIVE">Active Partners</option>
          <option value="PENDING_APPROVAL">Pending Approval</option>
          <option value="SUSPENDED">Suspended</option>
        </select>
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
            className="px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800"
          >
            Retry
          </button>
        </div>
      ) : filteredAgencies.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-8 text-center text-sm text-slate-500">
          No partner agencies match the current filter criteria.
        </div>
      ) : (
        <div className="space-y-5">
          {filteredAgencies.map((agency) => {
            const statusMeta = AGENCY_STATUS_META[agency.status];
            return (
              <div
                key={agency.id}
                className="bg-white border border-slate-200 rounded-lg overflow-hidden"
              >
                <div className="p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4 border-b border-slate-200">
                  <div className="flex items-start gap-3.5">
                    <PartnerAgencyLogo
                      agencyId={agency.id}
                      name={agency.name}
                      logoUrl={agency.logoUrl}
                      size="lg"
                      className="mt-0.5"
                    />
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <h2 className="text-base font-semibold text-slate-900">{agency.name}</h2>
                        <span
                          className={`px-2 py-0.5 rounded border text-xs font-medium ${statusMeta.style}`}
                        >
                          {statusMeta.label}
                        </span>
                      </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono">{agency.registrationNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{agency.country}</span>
                      <span aria-hidden="true">·</span>
                      <span>
                        Contact: {agency.contactPerson} ({agency.contactEmail})
                        {agency.contactPhone ? ` · ${agency.contactPhone}` : ''}
                      </span>
                    </div>
                      <p className="text-xs text-slate-600 pt-1">
                        Access Scope: {agency.allowedCountries.join(', ')} · Categories:{' '}
                        {agency.allowedCategories.join(', ')}
                      </p>
                    </div>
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

                    <div className="flex flex-wrap items-center gap-2">
                      {agency.status === 'PENDING_APPROVAL' && (
                        <button
                          type="button"
                          onClick={() =>
                            toggleStatusMutation.mutate({ id: agency.id, status: 'ACTIVE' })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 whitespace-nowrap"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve Registration
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => openEditModal(agency)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit Scope
                      </button>
                      {agency.status !== 'PENDING_APPROVAL' && (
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
                      )}
                      <button
                        type="button"
                        onClick={() => setSelectedAgencyId(agency.id)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 whitespace-nowrap"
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
                              {q.salaryBand}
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
            );
          })}
        </div>
      )}

      {/* Register Partner Agency Modal */}
      {createPartnerOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-lg overflow-hidden my-6">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">
                Register Accredited Partner Agency
              </h3>
              <button
                type="button"
                onClick={() => {
                  setCreatePartnerOpen(false);
                  setCreateLogoUrl('');
                }}
                className="p-1 text-slate-500 hover:text-slate-800"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitPartner((vals) => createPartnerMutation.mutate(vals))}
              className="p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-4 p-3 rounded-md border border-slate-200 bg-slate-50/70">
                <div className="flex items-center gap-3 min-w-0">
                  <PartnerAgencyLogo
                    name={createAgencyName || 'Partner Agency'}
                    logoUrl={createLogoUrl || undefined}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-800">Partner Agency Logo</p>
                    <p className="text-[11px] text-slate-500">
                      Optional PNG, JPG, SVG, or WebP (max 1.5 MB). Default crest used if omitted.
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" />
                    {createLogoUrl ? 'Replace' : 'Upload Logo'}
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,.svg,image/*"
                      className="hidden"
                      onChange={(e) => {
                        handleLogoFileSelect(e.target.files?.[0], setCreateLogoUrl);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {createLogoUrl && (
                    <button
                      type="button"
                      onClick={() => setCreateLogoUrl('')}
                      className="inline-flex items-center gap-1 px-2 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
                      title="Remove uploaded logo"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Partner Agency Name
                  </label>
                  <input
                    {...registerPartner('name')}
                    placeholder="Crescent Home Staffing LLC"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {partnerErrors.name && (
                    <p className="text-[11px] text-red-600 mt-1">{partnerErrors.name.message}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    License / Registration No.
                  </label>
                  <input
                    {...registerPartner('registrationNumber')}
                    placeholder="UAE-MOHRE-8821"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
                  />
                  {partnerErrors.registrationNumber && (
                    <p className="text-[11px] text-red-600 mt-1">
                      {partnerErrors.registrationNumber.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Primary Country
                  </label>
                  <input
                    {...registerPartner('country')}
                    placeholder="UAE"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {partnerErrors.country && (
                    <p className="text-[11px] text-red-600 mt-1">
                      {partnerErrors.country.message}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Office Phone
                  </label>
                  <input
                    {...registerPartner('contactPhone')}
                    placeholder="+971 4 555 0190"
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Allowed Countries
                  </label>
                  <input
                    {...registerPartner('allowedCountriesText')}
                    placeholder="UAE, Saudi Arabia"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {partnerErrors.allowedCountriesText && (
                    <p className="text-[11px] text-red-600 mt-1">
                      {partnerErrors.allowedCountriesText.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Contact Person
                  </label>
                  <input
                    {...registerPartner('contactPerson')}
                    placeholder="Nadia Al-Harbi"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {partnerErrors.contactPerson && (
                    <p className="text-[11px] text-red-600 mt-1">
                      {partnerErrors.contactPerson.message}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Contact Email
                  </label>
                  <input
                    type="email"
                    {...registerPartner('contactEmail')}
                    placeholder="nadia@crescenthome.ae"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {partnerErrors.contactEmail && (
                    <p className="text-[11px] text-red-600 mt-1">
                      {partnerErrors.contactEmail.message}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Authorized Housekeeping Categories
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {HOUSEKEEPING_CATEGORIES.map((category) => {
                    const checked = selectedPartnerCategories.includes(category);
                    return (
                      <label
                        key={category}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded border text-xs cursor-pointer ${
                          checked
                            ? 'border-brand-500 bg-brand-50 text-brand-900 font-medium'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePartnerCategory(category)}
                          className="rounded border-slate-300 text-brand-700"
                        />
                        <span>{category}</span>
                      </label>
                    );
                  })}
                </div>
                {partnerErrors.allowedCategories && (
                  <p className="text-[11px] text-red-600 mt-1">
                    {partnerErrors.allowedCategories.message}
                  </p>
                )}
              </div>

              {user?.role === 'ADMIN' && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-md space-y-2.5">
                  <label className="flex items-center gap-2 text-xs font-medium text-slate-800 cursor-pointer">
                    <input
                      type="checkbox"
                      {...registerPartner('provisionLogin')}
                      className="rounded border-slate-300 text-brand-700"
                    />
                    <span>Also provision Partner Portal login for the contact email</span>
                  </label>
                  {provisionLoginEnabled && (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-700 mb-1">
                        Initial Recruiter Password (min 8 chars)
                      </label>
                      <input
                        type="password"
                        {...registerPartner('initialUserPassword')}
                        placeholder="Enter initial portal password"
                        className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                      />
                      {partnerErrors.initialUserPassword && (
                        <p className="text-[11px] text-red-600 mt-1">
                          {partnerErrors.initialUserPassword.message}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCreatePartnerOpen(false);
                    setCreateLogoUrl('');
                  }}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createPartnerMutation.isPending}
                  className="px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 whitespace-nowrap"
                >
                  {createPartnerMutation.isPending ? 'Creating...' : 'Create Partner Agency'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Partner Agency Scope Modal */}
      {editingAgency && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-lg overflow-hidden my-6">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <div>
                <h3 className="text-sm font-semibold text-slate-900">Edit Partner Agency Scope</h3>
                <p className="text-[11px] font-mono text-slate-500">
                  {editingAgency.registrationNumber}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingAgency(null)}
                className="p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmitEdit((vals) =>
                editPartnerMutation.mutate({ id: editingAgency.id, values: vals }),
              )}
              className="p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-4 p-3 rounded-md border border-slate-200 bg-slate-50/70">
                <div className="flex items-center gap-3 min-w-0">
                  <PartnerAgencyLogo
                    agencyId={editingAgency.id}
                    name={editAgencyName || editingAgency.name}
                    logoUrl={editLogoUrl || undefined}
                    size="lg"
                  />
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-slate-800">Partner Agency Logo</p>
                    <p className="text-[11px] text-slate-500">
                      {editLogoUrl ? 'Custom logo active' : 'Using default accredited partner crest'}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 cursor-pointer whitespace-nowrap">
                    <Upload className="w-3.5 h-3.5" />
                    {editLogoUrl ? 'Replace' : 'Upload Logo'}
                    <input
                      type="file"
                      accept=".png,.jpg,.jpeg,.webp,.svg,image/*"
                      className="hidden"
                      onChange={(e) => {
                        handleLogoFileSelect(e.target.files?.[0], setEditLogoUrl);
                        e.target.value = '';
                      }}
                    />
                  </label>
                  {editLogoUrl && (
                    <button
                      type="button"
                      onClick={() => setEditLogoUrl('')}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 border border-slate-200 rounded-md bg-white whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Default Crest
                    </button>
                  )}
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Partner Agency Name
                  </label>
                  <input
                    {...registerEdit('name')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {editErrors.name && (
                    <p className="text-[11px] text-red-600 mt-1">{editErrors.name.message}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Primary Country
                  </label>
                  <input
                    {...registerEdit('country')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Contact Person
                  </label>
                  <input
                    {...registerEdit('contactPerson')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Contact Email
                  </label>
                  <input
                    type="email"
                    {...registerEdit('contactEmail')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Office Phone
                  </label>
                  <input
                    {...registerEdit('contactPhone')}
                    className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Allowed Placement Countries (comma-separated)
                </label>
                <input
                  {...registerEdit('allowedCountriesText')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 mb-1.5">
                  Authorized Housekeeping Categories
                </span>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {HOUSEKEEPING_CATEGORIES.map((category) => {
                    const checked = selectedEditCategories.includes(category);
                    return (
                      <label
                        key={category}
                        className={`flex items-center gap-2 px-2.5 py-1.5 rounded border text-xs cursor-pointer ${
                          checked
                            ? 'border-brand-500 bg-brand-50 text-brand-900 font-medium'
                            : 'border-slate-200 bg-white text-slate-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleEditCategory(category)}
                          className="rounded border-slate-300 text-brand-700"
                        />
                        <span>{category}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingAgency(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={editPartnerMutation.isPending}
                  className="px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 whitespace-nowrap"
                >
                  {editPartnerMutation.isPending ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </form>
          </div>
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
                  <option value="Live-In Housemaid">Live-In Housemaid</option>
                  <option value="General Housekeeping">General Housekeeping</option>
                  <option value="Housekeeper & Childcare">Housekeeper &amp; Childcare</option>
                  <option value="Housekeeper & Elderly Care">Housekeeper &amp; Elderly Care</option>
                  <option value="Villa & Estate Housekeeping">Villa &amp; Estate Housekeeping</option>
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
                    Monthly Salary Band
                  </label>
                  <input
                    {...register('salaryBand')}
                    placeholder="2,000 - 2,800 AED"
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
                  className="px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800"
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
