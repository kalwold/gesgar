import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Plus, Search, X } from 'lucide-react';
import { applicantsApi } from '../../api/services';
import { ExpiryAlertInline, PlacementStatusTag } from '../../components/StatusIndicator';
import { TableRowSkeleton } from '../../components/Skeletons';
import { useToast } from '../../components/ToastContext';
import type { PlacementStatus } from '../../types';

const STATUS_OPTIONS: Array<{ value: PlacementStatus | ''; label: string }> = [
  { value: '', label: 'All Statuses' },
  { value: 'REGISTERED', label: 'Registered' },
  { value: 'DOCS_PENDING', label: 'Docs Pending' },
  { value: 'READY_FOR_PARTNER', label: 'Ready for Partner' },
  { value: 'HELD', label: 'Held' },
  { value: 'PICKED', label: 'Picked' },
  { value: 'VISA_PROCESSING', label: 'Visa Processing' },
  { value: 'DEPLOYED', label: 'Deployed' },
  { value: 'REJECTED', label: 'Rejected' },
];

const createApplicantSchema = z.object({
  fullName: z.string().min(2, 'Full name is required'),
  age: z.coerce.number().int().min(18, 'Minimum age is 18').max(65, 'Maximum age is 65'),
  gender: z.enum(['MALE', 'FEMALE', 'OTHER']),
  nationality: z.string().min(2, 'Nationality is required'),
  email: z.string().email('Valid email required'),
  phone: z.string().min(6, 'Phone number is required'),
  jobCategory: z.string().min(2, 'Job category is required'),
  jobTitle: z.string().min(2, 'Job title is required'),
  experienceYears: z.coerce.number().min(0).max(45),
  educationLevel: z.string().min(2, 'Education level required'),
  skillsText: z.string().min(2, 'Enter comma-separated skills'),
  countriesText: z.string().min(2, 'Enter comma-separated target countries'),
  expectedSalaryUsd: z.coerce.number().min(300),
  passportNumber: z.string().min(5, 'Passport number required'),
  passportExpiryDate: z.string().min(8, 'Passport expiry date required'),
  bio: z.string().min(10, 'Brief professional summary required'),
});

type CreateApplicantValues = z.infer<typeof createApplicantSchema>;

export function ApplicantsDirectoryPage() {
  const [searchParams] = useSearchParams();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<PlacementStatus | ''>('');
  const [jobCategory, setJobCategory] = useState('');
  const [country, setCountry] = useState('');
  const [language, setLanguage] = useState('');
  const [verificationState, setVerificationState] = useState<
    'ALL' | 'FULLY_VERIFIED' | 'PENDING_DOCS' | 'HAS_REJECTED'
  >('ALL');
  const [expiringOnly, setExpiringOnly] = useState(searchParams.get('expiring') === 'true');
  const [isModalOpen, setIsModalOpen] = useState(false);

  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: [
      'applicants',
      { search, status, jobCategory, country, language, verificationState, expiringOnly },
    ],
    queryFn: () =>
      applicantsApi.list({
        search: search || undefined,
        status: status || undefined,
        jobCategory: jobCategory || undefined,
        country: country || undefined,
        language: language || undefined,
        verificationState,
        expiringOnly,
        page: 1,
        pageSize: 50,
      }),
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<CreateApplicantValues>({
    resolver: zodResolver(createApplicantSchema) as never,
    defaultValues: {
      gender: 'FEMALE',
      nationality: 'Philippines',
      jobCategory: 'Live-In Housemaid',
      educationLevel: 'Secondary Certificate',
      experienceYears: 4,
      expectedSalaryUsd: 750,
    },
  });

  const createMutation = useMutation({
    mutationFn: (values: CreateApplicantValues) =>
      applicantsApi.create({
        fullName: values.fullName,
        age: values.age,
        gender: values.gender,
        nationality: values.nationality,
        email: values.email,
        phone: values.phone,
        jobCategory: values.jobCategory,
        jobTitle: values.jobTitle,
        experienceYears: values.experienceYears,
        educationLevel: values.educationLevel,
        skills: values.skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        preferredCountries: values.countriesText
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
        expectedSalaryUsd: values.expectedSalaryUsd,
        passportNumber: values.passportNumber,
        passportExpiryDate: values.passportExpiryDate,
        bio: values.bio,
      }),
    onSuccess: (created) => {
      pushToast({
        variant: 'success',
        title: 'Applicant registered',
        description: `${created.fullName} (${created.referenceCode}) added to registry.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['applicants'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
      reset();
      setIsModalOpen(false);
    },
    onError: () => {
      pushToast({
        variant: 'error',
        title: 'Registration failed',
        description: 'Could not register applicant. Verify all fields and try again.',
      });
    },
  });

  const clearFilters = () => {
    setSearch('');
    setStatus('');
    setJobCategory('');
    setCountry('');
    setLanguage('');
    setVerificationState('ALL');
    setExpiringOnly(false);
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            Applicants Directory
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Search, filter, and audit candidate verification readiness and document expiry dates.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-700 rounded-md hover:bg-sky-800 whitespace-nowrap shrink-0 self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          Register Applicant
        </button>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-lg p-4 space-y-3">
        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4 relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, ref code, passport, or skill..."
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
          </div>

          <div className="md:col-span-2">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as PlacementStatus | '')}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
              aria-label="Filter by status"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={jobCategory}
              onChange={(e) => setJobCategory(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
              aria-label="Filter by job category"
            >
              <option value="">All Categories</option>
              <option value="Live-In Housemaid">Live-In Housemaid</option>
              <option value="General Housekeeping">General Housekeeping</option>
              <option value="Housekeeper & Childcare">Housekeeper &amp; Childcare</option>
              <option value="Housekeeper & Elderly Care">Housekeeper &amp; Elderly Care</option>
              <option value="Villa & Estate Housekeeping">Villa &amp; Estate Housekeeping</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
              aria-label="Filter by target country"
            >
              <option value="">All Countries</option>
              <option value="UAE">UAE</option>
              <option value="Saudi Arabia">Saudi Arabia</option>
              <option value="Qatar">Qatar</option>
              <option value="Kuwait">Kuwait</option>
              <option value="Singapore">Singapore</option>
              <option value="Cyprus">Cyprus</option>
            </select>
          </div>

          <div className="md:col-span-2">
            <select
              value={verificationState}
              onChange={(e) =>
                setVerificationState(
                  e.target.value as 'ALL' | 'FULLY_VERIFIED' | 'PENDING_DOCS' | 'HAS_REJECTED',
                )
              }
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
              aria-label="Filter by verification status"
            >
              <option value="ALL">All Verification</option>
              <option value="FULLY_VERIFIED">Fully Verified</option>
              <option value="PENDING_DOCS">Pending Docs</option>
              <option value="HAS_REJECTED">Has Rejected Docs</option>
            </select>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <label htmlFor="lang-filter" className="text-xs text-slate-600">
                Language:
              </label>
              <select
                id="lang-filter"
                value={language}
                onChange={(e) => setLanguage(e.target.value)}
                className="px-2.5 py-1 text-xs border border-slate-300 rounded bg-white"
              >
                <option value="">Any</option>
                <option value="English">English</option>
                <option value="Arabic">Arabic</option>
                <option value="Tagalog">Tagalog</option>
                <option value="Mandarin">Mandarin</option>
              </select>
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={expiringOnly}
                onChange={(e) => setExpiringOnly(e.target.checked)}
                className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
              />
              Expiring / Expired Passports &amp; Visas (≤60 days)
            </label>
          </div>

          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {data ? `${data.total} applicants` : '—'}
            </span>
            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-slate-600 hover:text-slate-900 underline"
            >
              Reset filters
            </button>
          </div>
        </div>
      </div>

      {/* High-density table */}
      <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                <th className="px-4 py-2.5">Applicant</th>
                <th className="px-4 py-2.5">Role &amp; Experience</th>
                <th className="px-4 py-2.5">Target &amp; Languages</th>
                <th className="px-4 py-2.5">Passport Expiry</th>
                <th className="px-4 py-2.5 text-right">Docs Verified</th>
                <th className="px-4 py-2.5">Status</th>
                <th className="px-4 py-2.5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-sm">
              {isLoading ? (
                <TableRowSkeleton rows={6} cols={7} />
              ) : isError ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center">
                    <p className="text-sm text-slate-700 mb-2">Failed to load applicants directory.</p>
                    <button
                      type="button"
                      onClick={() => void refetch()}
                      className="px-3 py-1.5 text-xs font-medium text-white bg-sky-700 rounded-md"
                    >
                      Retry
                    </button>
                  </td>
                </tr>
              ) : !data || data.items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-12 text-center space-y-2">
                    <p className="text-sm font-medium text-slate-800">No applicants match your filters</p>
                    <p className="text-xs text-slate-500">
                      Adjust search criteria or register a new candidate profile.
                    </p>
                    <button
                      type="button"
                      onClick={clearFilters}
                      className="mt-2 px-3 py-1.5 text-xs font-medium text-sky-700 border border-sky-200 bg-sky-50 rounded-md"
                    >
                      Clear Filters
                    </button>
                  </td>
                </tr>
              ) : (
                data.items.map((app) => (
                  <tr key={app.id} className="hover:bg-slate-50/80 transition-colors h-11">
                    <td className="px-4 py-2.5">
                      <Link
                        to={`/agency/applicants/${app.id}`}
                        className="font-medium text-slate-900 hover:text-sky-700 block"
                      >
                        {app.fullName}
                      </Link>
                      <span className="text-xs text-slate-500 font-mono tabular-nums">
                        {app.referenceCode} · {app.nationality}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      <p className="text-xs font-medium text-slate-800">{app.jobTitle}</p>
                      <p className="text-xs text-slate-500">
                        {app.jobCategory} ·{' '}
                        <span className="font-mono tabular-nums">{app.experienceYears} yrs</span>
                      </p>
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-600">
                      <p className="truncate max-w-[180px]">{app.preferredCountries.join(', ')}</p>
                      <p className="text-slate-500 truncate max-w-[180px]">
                        {app.languages.map((l) => l.language).join(' · ')}
                      </p>
                    </td>
                    <td className="px-4 py-2.5">
                      <ExpiryAlertInline dateStr={app.passportExpiryDate} />
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono tabular-nums text-xs text-slate-700">
                      {app.documentsVerifiedCount}/{app.documentsTotalCount}
                    </td>
                    <td className="px-4 py-2.5">
                      <PlacementStatusTag status={app.placementStatus} />
                    </td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <Link
                        to={`/agency/applicants/${app.id}`}
                        className="inline-flex items-center px-2.5 py-1 text-xs font-medium text-sky-700 hover:bg-sky-50 border border-slate-200 rounded"
                      >
                        Vault &amp; Profile
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Register Applicant Modal */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">Register New Applicant</h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-800"
                aria-label="Close modal"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit((vals) => createMutation.mutate(vals))}
              className="p-5 overflow-y-auto space-y-4"
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Full Name</label>
                  <input
                    {...register('fullName')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {errors.fullName && (
                    <p className="text-[11px] text-red-600 mt-1">{errors.fullName.message}</p>
                  )}
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Age</label>
                    <input
                      type="number"
                      {...register('age')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Gender</label>
                    <select
                      {...register('gender')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
                    >
                      <option value="MALE">Male</option>
                      <option value="FEMALE">Female</option>
                      <option value="OTHER">Other</option>
                    </select>
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Email</label>
                  <input
                    type="email"
                    {...register('email')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {errors.email && (
                    <p className="text-[11px] text-red-600 mt-1">{errors.email.message}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Phone</label>
                  <input
                    {...register('phone')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Nationality</label>
                  <input
                    {...register('nationality')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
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
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Job Title</label>
                  <input
                    {...register('jobTitle')}
                    placeholder="e.g. Experienced Live-In Housemaid & Cook"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Exp (Years)</label>
                    <input
                      type="number"
                      {...register('experienceYears')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">Salary (USD)</label>
                    <input
                      type="number"
                      {...register('expectedSalaryUsd')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Passport Number
                  </label>
                  <input
                    {...register('passportNumber')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Passport Expiry Date
                  </label>
                  <input
                    type="date"
                    {...register('passportExpiryDate')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Skills (comma separated)
                  </label>
                  <input
                    {...register('skillsText')}
                    placeholder="Deep Cleaning, Laundry & Ironing, Kitchen Prep"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preferred Countries
                  </label>
                  <input
                    {...register('countriesText')}
                    placeholder="UAE, Saudi Arabia, Qatar"
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Professional Bio
                </label>
                <textarea
                  rows={3}
                  {...register('bio')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={createMutation.isPending}
                  className="px-4 py-2 text-xs font-medium text-white bg-sky-700 rounded-md hover:bg-sky-800 disabled:opacity-50"
                >
                  {createMutation.isPending ? 'Saving...' : 'Register Applicant'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
