import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  FileCheck2,
  Save,
  UserCheck,
} from 'lucide-react';
import { applicantsApi } from '../../api/services';
import { DocumentVaultTab } from '../../components/DocumentVaultTab';
import { PresignedImage } from '../../components/PresignedImage';
import { PresignedMediaModal } from '../../components/PresignedMediaModal';
import { ExpiryAlertInline, PlacementStatusTag } from '../../components/StatusIndicator';
import { useToast } from '../../components/ToastContext';
import { evaluateExpiry, formatDateTime } from '../../utils/dateUtils';
import type { ApplicantDocument, PlacementStatus } from '../../types';

const STAGE_ORDER: PlacementStatus[] = [
  'REGISTERED',
  'DOCS_PENDING',
  'READY_FOR_PARTNER',
  'HELD',
  'PICKED',
  'VISA_PROCESSING',
  'DEPLOYED',
];

const profileEditSchema = z.object({
  jobTitle: z.string().min(2),
  jobCategory: z.string().min(2),
  experienceYears: z.coerce.number().min(0).max(45),
  expectedSalaryUsd: z.coerce.number().min(300),
  passportNumber: z.string().min(4),
  passportExpiryDate: z.string().min(8),
  visaExpiryDate: z.string().optional(),
  educationLevel: z.string().min(2),
  preferredCountriesText: z.string().min(2),
  skillsText: z.string().min(2),
  bio: z.string().min(10),
});

type ProfileEditValues = z.infer<typeof profileEditSchema>;

export function ApplicantProfilePage() {
  const { id } = useParams<{ id: string }>();
  const { pushToast } = useToast();
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<'info' | 'vault' | 'timeline'>('vault');
  const [previewDoc, setPreviewDoc] = useState<ApplicantDocument | null>(null);
  const [isEditing, setIsEditing] = useState(false);

  const { data: applicant, isLoading, isError, refetch } = useQuery({
    queryKey: ['applicant', id],
    queryFn: () => applicantsApi.getById(id!),
    enabled: Boolean(id),
  });

  const statusMutation = useMutation({
    mutationFn: (newStatus: PlacementStatus) =>
      applicantsApi.updateStatus(id!, newStatus, `Status manually transitioned to ${newStatus}`),
    onSuccess: (updated) => {
      pushToast({
        variant: 'success',
        title: 'Placement stage updated',
        description: `${updated.fullName} is now ${updated.placementStatus.replace(/_/g, ' ')}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['applicant', id] });
      void queryClient.invalidateQueries({ queryKey: ['applicants'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard-summary'] });
    },
    onError: () => {
      pushToast({ variant: 'error', title: 'Failed to update placement status' });
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ProfileEditValues>({
    resolver: zodResolver(profileEditSchema) as never,
  });

  const updateProfileMutation = useMutation({
    mutationFn: (values: ProfileEditValues) =>
      applicantsApi.updateProfile(id!, {
        jobTitle: values.jobTitle,
        jobCategory: values.jobCategory,
        experienceYears: values.experienceYears,
        expectedSalaryUsd: values.expectedSalaryUsd,
        passportNumber: values.passportNumber,
        passportExpiryDate: values.passportExpiryDate,
        visaExpiryDate: values.visaExpiryDate || null,
        educationLevel: values.educationLevel,
        preferredCountries: values.preferredCountriesText
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean),
        skills: values.skillsText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        bio: values.bio,
      }),
    onSuccess: () => {
      pushToast({ variant: 'success', title: 'Applicant profile saved' });
      setIsEditing(false);
      void queryClient.invalidateQueries({ queryKey: ['applicant', id] });
    },
    onError: () => {
      pushToast({ variant: 'error', title: 'Could not save profile edits' });
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-5">
        <div className="h-36 bg-white border border-slate-200 rounded-lg animate-pulse" />
        <div className="h-96 bg-white border border-slate-200 rounded-lg animate-pulse" />
      </div>
    );
  }

  if (isError || !applicant) {
    return (
      <div className="bg-white border border-red-200 rounded-lg p-8 text-center space-y-3">
        <p className="text-sm font-medium text-slate-900">Applicant profile could not be loaded.</p>
        <div className="flex justify-center gap-3">
          <Link
            to="/agency/applicants"
            className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md"
          >
            Back to Directory
          </Link>
          <button
            type="button"
            onClick={() => void refetch()}
            className="px-4 py-2 text-xs font-medium text-white bg-sky-700 rounded-md"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const passportEval = evaluateExpiry(applicant.passportExpiryDate);
  const visaEval = evaluateExpiry(applicant.visaExpiryDate);
  const hasExpiryAlert =
    passportEval.severity === 'EXPIRED' ||
    passportEval.severity === 'EXPIRING_SOON' ||
    visaEval.severity === 'EXPIRED' ||
    visaEval.severity === 'EXPIRING_SOON';

  const startEditing = () => {
    reset({
      jobTitle: applicant.jobTitle,
      jobCategory: applicant.jobCategory,
      experienceYears: applicant.experienceYears,
      expectedSalaryUsd: applicant.expectedSalaryUsd,
      passportNumber: applicant.passportNumber,
      passportExpiryDate: applicant.passportExpiryDate.slice(0, 10),
      visaExpiryDate: applicant.visaExpiryDate ? applicant.visaExpiryDate.slice(0, 10) : '',
      educationLevel: applicant.educationLevel,
      preferredCountriesText: applicant.preferredCountries.join(', '),
      skillsText: applicant.skills.join(', '),
      bio: applicant.bio,
    });
    setIsEditing(true);
    setActiveTab('info');
  };

  const currentStageIndex = STAGE_ORDER.indexOf(applicant.placementStatus);

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/agency/applicants"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Applicants Directory
        </Link>
      </div>

      {/* Expiring / Expired Passport or Visa Alert Banner */}
      {hasExpiryAlert && (
        <div
          className={`p-3.5 rounded-lg border flex flex-wrap items-center justify-between gap-3 ${
            passportEval.severity === 'EXPIRED' || visaEval.severity === 'EXPIRED'
              ? 'bg-red-50 border-red-200 text-red-900'
              : 'bg-amber-50 border-amber-200 text-amber-900'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs font-medium">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>
              Compliance Alert: Travel documentation requires immediate renewal attention before
              deployment.
            </span>
          </div>
          <div className="flex items-center gap-2">
            <ExpiryAlertInline dateStr={applicant.passportExpiryDate} prefix="Passport" />
            {applicant.visaExpiryDate && (
              <ExpiryAlertInline dateStr={applicant.visaExpiryDate} prefix="Visa" />
            )}
          </div>
        </div>
      )}

      {/* Profile Header */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        <div className="flex items-start gap-4">
          <PresignedImage
            documentId={applicant.photoDocumentId}
            alt={applicant.fullName}
            fallbackLabel="No Photo"
            className="w-20 h-20 rounded-lg object-cover border border-slate-200 shrink-0"
          />
          <div className="space-y-1.5 min-w-0">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-xl font-bold text-slate-900">{applicant.fullName}</h1>
              <PlacementStatusTag status={applicant.placementStatus} />
            </div>
            <p className="text-sm font-medium text-slate-700">{applicant.jobTitle}</p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono tabular-nums">{applicant.referenceCode}</span>
              <span aria-hidden="true">·</span>
              <span>{applicant.nationality}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{applicant.age} yrs</span>
              <span aria-hidden="true">·</span>
              <span>{applicant.jobCategory}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                Docs {applicant.documentsVerifiedCount}/{applicant.documentsTotalCount} verified
              </span>
            </div>
            {(applicant.heldByAgencyName || applicant.pickedByAgencyName) && (
              <p className="text-xs text-emerald-700 font-medium flex items-center gap-1.5 pt-0.5">
                <UserCheck className="w-3.5 h-3.5" />
                Assigned Partner: {applicant.pickedByAgencyName || applicant.heldByAgencyName}
              </p>
            )}
          </div>
        </div>

        {/* Status Transition Control */}
        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <div>
            <label htmlFor="stage-select" className="block text-[11px] font-medium text-slate-500 mb-1">
              Transition Stage
            </label>
            <select
              id="stage-select"
              value={applicant.placementStatus}
              disabled={statusMutation.isPending}
              onChange={(e) => statusMutation.mutate(e.target.value as PlacementStatus)}
              className="px-3 py-2 text-xs font-medium border border-slate-300 rounded-md bg-white focus:outline-none focus:ring-2 focus:ring-sky-600"
            >
              <option value="REGISTERED">Registered</option>
              <option value="DOCS_PENDING">Docs Pending</option>
              <option value="READY_FOR_PARTNER">Ready for Partner Pool</option>
              <option value="HELD">Held</option>
              <option value="PICKED">Picked</option>
              <option value="VISA_PROCESSING">Visa Processing</option>
              <option value="DEPLOYED">Deployed</option>
              <option value="REJECTED">Rejected</option>
            </select>
          </div>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="border-b border-slate-200 flex items-center gap-6">
        <button
          type="button"
          onClick={() => setActiveTab('vault')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'vault'
              ? 'border-sky-700 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Documents &amp; Media Vault ({applicant.documents?.length ?? 0})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('info')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'info'
              ? 'border-sky-700 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Personal &amp; Job Info
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('timeline')}
          className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap ${
            activeTab === 'timeline'
              ? 'border-sky-700 text-slate-900'
              : 'border-transparent text-slate-500 hover:text-slate-800'
          }`}
        >
          Placement Timeline &amp; Audit Log ({applicant.auditLog?.length ?? 0})
        </button>
      </div>

      {/* Tab Content */}
      {activeTab === 'vault' && (
        <DocumentVaultTab
          applicantId={applicant.id}
          documents={applicant.documents ?? []}
          onPreviewDocument={(doc) => setPreviewDoc(doc)}
        />
      )}

      {activeTab === 'info' && (
        <div className="bg-white border border-slate-200 rounded-lg p-6 space-y-6">
          <div className="flex items-center justify-between border-b border-slate-200 pb-4">
            <div>
              <h2 className="text-base font-semibold text-slate-900">Candidate Dossier</h2>
              <p className="text-xs text-slate-500">
                Verified credentials, passport details, language proficiency, and compensation targets.
              </p>
            </div>
            {!isEditing && (
              <button
                type="button"
                onClick={startEditing}
                className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50"
              >
                Edit Profile
              </button>
            )}
          </div>

          {isEditing ? (
            <form
              onSubmit={handleSubmit((vals) => updateProfileMutation.mutate(vals))}
              className="space-y-4"
            >
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Job Title</label>
                  <input
                    {...register('jobTitle')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                  {errors.jobTitle && (
                    <p className="text-[11px] text-red-600 mt-1">{errors.jobTitle.message}</p>
                  )}
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Job Category
                  </label>
                  <input
                    {...register('jobCategory')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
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
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Passport Expiry
                    </label>
                    <input
                      type="date"
                      {...register('passportExpiryDate')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Visa Expiry (Optional)
                    </label>
                    <input
                      type="date"
                      {...register('visaExpiryDate')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Experience (Years)
                    </label>
                    <input
                      type="number"
                      {...register('experienceYears')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Expected Salary (USD)
                    </label>
                    <input
                      type="number"
                      {...register('expectedSalaryUsd')}
                      className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
                    />
                  </div>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Education Level
                  </label>
                  <input
                    {...register('educationLevel')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Preferred Countries
                  </label>
                  <input
                    {...register('preferredCountriesText')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Skills</label>
                  <input
                    {...register('skillsText')}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Professional Summary
                </label>
                <textarea
                  rows={4}
                  {...register('bio')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={updateProfileMutation.isPending}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-sky-700 rounded-md hover:bg-sky-800"
                >
                  <Save className="w-3.5 h-3.5" />
                  Save Changes
                </button>
              </div>
            </form>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
              <div className="lg:col-span-7 space-y-5">
                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-1.5">Professional Bio</h3>
                  <p className="text-sm text-slate-800 leading-relaxed">{applicant.bio}</p>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-1.5">Verified Housekeeping &amp; Care Skills</h3>
                  <p className="text-sm text-slate-800">{applicant.skills.join(' · ')}</p>
                </div>

                <div>
                  <h3 className="text-xs font-semibold text-slate-500 mb-2">Language Proficiency</h3>
                  <div className="border border-slate-200 rounded-md overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                        <tr>
                          <th className="px-4 py-2">Language</th>
                          <th className="px-4 py-2">Proficiency Level</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {applicant.languages.map((lang) => (
                          <tr key={lang.language}>
                            <td className="px-4 py-2 font-medium text-slate-900">{lang.language}</td>
                            <td className="px-4 py-2 text-slate-600">{lang.proficiency}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div className="lg:col-span-5 space-y-4">
                <dl className="border border-slate-200 rounded-lg divide-y divide-slate-200 text-xs">
                  <div className="px-4 py-3 flex justify-between gap-4">
                    <dt className="text-slate-500">Email</dt>
                    <dd className="font-medium text-slate-900">{applicant.email}</dd>
                  </div>
                  <div className="px-4 py-3 flex justify-between gap-4">
                    <dt className="text-slate-500">Phone</dt>
                    <dd className="font-mono tabular-nums text-slate-900">{applicant.phone}</dd>
                  </div>
                  <div className="px-4 py-3 flex justify-between gap-4">
                    <dt className="text-slate-500">Passport Number</dt>
                    <dd className="font-mono tabular-nums font-medium text-slate-900">
                      {applicant.passportNumber}
                    </dd>
                  </div>
                  <div className="px-4 py-3 flex justify-between items-center gap-4">
                    <dt className="text-slate-500">Passport Expiry</dt>
                    <dd>
                      <ExpiryAlertInline dateStr={applicant.passportExpiryDate} />
                    </dd>
                  </div>
                  <div className="px-4 py-3 flex justify-between items-center gap-4">
                    <dt className="text-slate-500">Visa Expiry</dt>
                    <dd>
                      <ExpiryAlertInline dateStr={applicant.visaExpiryDate} />
                    </dd>
                  </div>
                  <div className="px-4 py-3 flex justify-between gap-4">
                    <dt className="text-slate-500">Experience</dt>
                    <dd className="font-mono tabular-nums text-slate-900">
                      {applicant.experienceYears} years
                    </dd>
                  </div>
                  <div className="px-4 py-3 flex justify-between gap-4">
                    <dt className="text-slate-500">Education</dt>
                    <dd className="text-slate-900 text-right">{applicant.educationLevel}</dd>
                  </div>
                  <div className="px-4 py-3 flex justify-between gap-4">
                    <dt className="text-slate-500">Expected Salary</dt>
                    <dd className="font-mono tabular-nums font-medium text-slate-900">
                      ${applicant.expectedSalaryUsd.toLocaleString()}/mo
                    </dd>
                  </div>
                  <div className="px-4 py-3 flex justify-between gap-4">
                    <dt className="text-slate-500">Target Countries</dt>
                    <dd className="text-slate-900 text-right">
                      {applicant.preferredCountries.join(', ')}
                    </dd>
                  </div>
                </dl>
              </div>
            </div>
          )}
        </div>
      )}

      {activeTab === 'timeline' && (
        <div className="space-y-6">
          {/* Visual Stage Progression */}
          <div className="bg-white border border-slate-200 rounded-lg p-5">
            <h3 className="text-sm font-semibold text-slate-900 mb-4">Placement Stage Progression</h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2">
              {STAGE_ORDER.map((stage, idx) => {
                const isDone = currentStageIndex >= idx && applicant.placementStatus !== 'REJECTED';
                const isCurrent = applicant.placementStatus === stage;
                return (
                  <div
                    key={stage}
                    className={`p-3 rounded-md border text-xs ${
                      isCurrent
                        ? 'border-sky-700 bg-sky-50 text-sky-900 font-semibold'
                        : isDone
                          ? 'border-emerald-200 bg-emerald-50/60 text-emerald-900'
                          : 'border-slate-200 bg-slate-50 text-slate-500'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className="font-mono tabular-nums text-[11px]">0{idx + 1}</span>
                      {isDone ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                      ) : (
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                      )}
                    </div>
                    <p className="leading-tight">{stage.replace(/_/g, ' ')}</p>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Chronological Audit Log */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-2">
              <FileCheck2 className="w-4 h-4 text-sky-700" />
              <h3 className="text-sm font-semibold text-slate-900">Compliance &amp; Selection Audit Log</h3>
            </div>

            {!applicant.auditLog || applicant.auditLog.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">
                No audit events recorded for this applicant.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {applicant.auditLog.map((evt) => (
                  <div
                    key={evt.id}
                    className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-900">{evt.action}</p>
                      <p className="text-xs text-slate-600 mt-0.5">{evt.details}</p>
                      <p className="text-[11px] text-slate-500 mt-1">
                        Actor: {evt.actorName} ({evt.actorRole})
                      </p>
                    </div>
                    <span className="text-xs font-mono tabular-nums text-slate-500 whitespace-nowrap">
                      {formatDateTime(evt.timestamp)}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <PresignedMediaModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
}
