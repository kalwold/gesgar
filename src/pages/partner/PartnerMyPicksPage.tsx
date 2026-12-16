import { use, useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  RotateCcw,
  X,
} from 'lucide-react';
import { partnerApi } from '../../api/services';
import { PresignedImage } from '../../components/PresignedImage';
import { PresignedMediaModal } from '../../components/PresignedMediaModal';
import { PartnerStageTag } from '../../components/StatusIndicator';
import { useToast } from '../../components/ToastContext';
import { formatCountdown } from '../../utils/dateUtils';
import type { ApplicantDocument, PartnerPickRecord, PartnerPickStage } from '../../types';

type TabKey = 'HOLDS' | 'CONFIRMED' | 'INTERVIEW' | 'VISA_DEPLOYMENT';

const interviewSchema = z.object({
  interviewSlot: z.string().min(4, 'Preferred date & time is required'),
  notes: z.string().min(5, 'Add brief interview agenda or instructions'),
});

type InterviewValues = z.infer<typeof interviewSchema>;

function HoldCountdown({ targetIso }: { targetIso?: string | null }) {
  const [tick, setTick] = useState(() => formatCountdown(targetIso));

  useEffect(() => {
    setTick(formatCountdown(targetIso));
    const timer = setInterval(() => {
      setTick(formatCountdown(targetIso));
    }, 1000);
    return () => clearInterval(timer);
  }, [targetIso]);

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-mono tabular-nums text-xs font-semibold ${
        tick.expired ? 'text-red-700' : 'text-amber-800'
      }`}
    >
      <Clock className="w-3.5 h-3.5" />
      {tick.expired ? 'Hold expired' : `${tick.text} remaining`}
    </span>
  );
}

export function PartnerMyPicksPage() {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState<TabKey>('HOLDS');
  const [interviewTarget, setInterviewTarget] = useState<PartnerPickRecord | null>(null);
  const [previewDoc, setPreviewDoc] = useState<ApplicantDocument | null>(null);

  const { data: picks, isLoading, isError, refetch } = useQuery({
    queryKey: ['partner-my-picks'],
    queryFn: partnerApi.listMyPicks,
  });

  const confirmMutation = useMutation({
    mutationFn: (applicantId: string) => partnerApi.confirmPick(applicantId),
    onSuccess: (updated) => {
      pushToast({
        variant: 'success',
        title: 'Selection confirmed',
        description: `${updated.applicant.fullName} moved to Confirmed Picks.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['partner-my-picks'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: () => {
      pushToast({ variant: 'error', title: 'Could not confirm selection' });
    },
  });

  const releaseMutation = useMutation({
    mutationFn: (applicantId: string) =>
      partnerApi.releaseHold(applicantId, 'Released by partner agency'),
    onSuccess: () => {
      pushToast({
        variant: 'info',
        title: 'Hold released to available pool',
        description: 'Other accredited partners can now view this candidate.',
      });
      void queryClient.invalidateQueries({ queryKey: ['partner-my-picks'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-available-candidates'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: () => {
      pushToast({ variant: 'error', title: 'Failed to release hold' });
    },
  });

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<InterviewValues>({
    resolver: zodResolver(interviewSchema),
  });

  const interviewMutation = useMutation({
    mutationFn: (values: InterviewValues) =>
      partnerApi.requestInterview(interviewTarget!.applicant.id, values),
    onSuccess: (updated) => {
      pushToast({
        variant: 'success',
        title: 'Interview request sent',
        description: `Gesgar will coordinate interview for ${updated.applicant.fullName}.`,
      });
      setInterviewTarget(null);
      reset();
      void queryClient.invalidateQueries({ queryKey: ['partner-my-picks'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
    onError: () => {
      pushToast({ variant: 'error', title: 'Could not submit interview request' });
    },
  });

  const filterByTab = (stage: PartnerPickStage, tab: TabKey) => {
    if (tab === 'HOLDS') return stage === 'HELD';
    if (tab === 'CONFIRMED') return stage === 'PICKED';
    if (tab === 'INTERVIEW') return stage === 'INTERVIEW_REQUESTED';
    return stage === 'VISA_PROCESSING' || stage === 'DEPLOYED';
  };

  const counts = {
    HOLDS: picks?.filter((p) => p.stage === 'HELD').length ?? 0,
    CONFIRMED: picks?.filter((p) => p.stage === 'PICKED').length ?? 0,
    INTERVIEW: picks?.filter((p) => p.stage === 'INTERVIEW_REQUESTED').length ?? 0,
    VISA_DEPLOYMENT:
      picks?.filter((p) => p.stage === 'VISA_PROCESSING' || p.stage === 'DEPLOYED').length ?? 0,
  };

  const visibleRecords = (picks ?? []).filter((p) => filterByTab(p.stage, activeTab));

  const tabs: Array<{ key: TabKey; label: string; count: number }> = [
    { key: 'HOLDS', label: 'Active Holds', count: counts.HOLDS },
    { key: 'CONFIRMED', label: 'Confirmed Picks', count: counts.CONFIRMED },
    { key: 'INTERVIEW', label: 'Interview Requested', count: counts.INTERVIEW },
    { key: 'VISA_DEPLOYMENT', label: 'In Visa / Deployment', count: counts.VISA_DEPLOYMENT },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900 tracking-tight">
            My Picked &amp; Held Candidates
          </h1>
          <p className="text-sm text-slate-500 mt-0.5">
            Manage exclusive 24-hour holds, schedule interviews, confirm selections, or release
            candidates back to the pool.
          </p>
        </div>

        <Link
          to="/partner/candidates"
          className="px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 whitespace-nowrap self-start sm:self-auto"
        >
          Browse Available Pool
        </Link>
      </div>

      {/* Segmented Tabs */}
      <div className="border-b border-slate-200 flex items-center gap-6 overflow-x-auto">
        {tabs.map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`pb-3 text-sm font-medium border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${
              activeTab === tab.key
                ? 'border-[#9f8e3e] text-slate-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            <span>{tab.label}</span>
            <span className="font-mono tabular-nums text-xs text-slate-500">({tab.count})</span>
          </button>
        ))}
      </div>

      {isLoading ? (
        <div className="space-y-4">
          {Array.from({ length: 3 }).map((_, idx) => (
            <div key={idx} className="h-32 bg-white border border-slate-200 rounded-lg animate-pulse" />
          ))}
        </div>
      ) : isError ? (
        <div className="bg-white border border-red-200 rounded-lg p-6 text-center space-y-3">
          <p className="text-sm text-slate-800">Failed to load your picked candidates.</p>
          <button
            type="button"
            onClick={() => void refetch()}
            className="px-4 py-2 text-xs font-medium text-white bg-brand-700 hover:bg-brand-800 rounded-md"
          >
            Retry
          </button>
        </div>
      ) : visibleRecords.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-lg p-12 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-900">No candidates in this stage</p>
          <p className="text-xs text-slate-500">
            Reserve candidates from the Available Pool to begin interview evaluation or selection.
          </p>
          <Link
            to="/partner/candidates"
            className="inline-block mt-1 px-4 py-2 text-xs font-medium text-brand-800 bg-brand-50 border border-brand-200 rounded-md"
          >
            Explore Available Pool
          </Link>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleRecords.map((record) => {
            const { applicant } = record;
            const cvDoc = applicant.documents?.find((d) => d.documentType === 'CV');

            return (
              <div
                key={record.pickId}
                className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5"
              >
                <div className="flex items-start gap-4 min-w-0">
                  <PresignedImage
                    documentId={applicant.photoDocumentId}
                    alt={applicant.fullName}
                    fallbackLabel="No Photo"
                    className="w-16 h-16 rounded-lg object-cover border border-slate-200 shrink-0"
                  />
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-base font-semibold text-slate-900">
                        {applicant.fullName}
                      </h2>
                      <PartnerStageTag stage={record.stage} />
                      {record.stage === 'HELD' && <HoldCountdown targetIso={record.holdExpiresAt} />}
                    </div>

                    <p className="text-xs font-medium text-brand-800">{applicant.jobTitle}</p>

                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                      <span className="font-mono tabular-nums">{applicant.referenceCode}</span>
                      <span aria-hidden="true">·</span>
                      <span>{applicant.nationality}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {applicant.experienceYears} yrs exp
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {applicant.monthlySalary}/mo
                      </span>
                    </div>

                    {record.interviewSlot && (
                      <p className="text-xs text-brand-800 font-medium">
                        Requested Interview Slot: {record.interviewSlot}
                      </p>
                    )}
                    {record.notes && (
                      <p className="text-xs text-slate-600">Notes: {record.notes}</p>
                    )}
                  </div>
                </div>

                {/* Partner Actions */}
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {cvDoc && (
                    <button
                      type="button"
                      onClick={() => setPreviewDoc(cvDoc)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      Preview CV
                    </button>
                  )}

                   {applicant && (
                    <button
                      type="button"
                      onClick={() => navigate(`/partner/candidates/${applicant.id}`)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 whitespace-nowrap"
                    >
                      <FileText className="w-3.5 h-3.5" />
                      View Details
                    </button>
                  )}

                  {(record.stage === 'HELD' || record.stage === 'PICKED') && (
                    <button
                      type="button"
                      onClick={() => setInterviewTarget(record)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-brand-800 bg-brand-50 border border-brand-200 rounded-md hover:bg-brand-100 whitespace-nowrap"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      Request Interview
                    </button>
                  )}

                  {record.stage === 'HELD' && (
                    <button
                      type="button"
                      disabled={confirmMutation.isPending}
                      onClick={() => confirmMutation.mutate(applicant.id)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-700 rounded-md hover:bg-emerald-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Confirm Selection
                    </button>
                  )}

                  {(record.stage === 'HELD' || record.stage === 'INTERVIEW_REQUESTED') && (
                    <button
                      type="button"
                      disabled={releaseMutation.isPending}
                      onClick={() => releaseMutation.mutate(applicant.id)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-md hover:bg-red-100 disabled:opacity-50 whitespace-nowrap"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Release to Pool
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Request Interview Modal */}
      {interviewTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">
                Request Candidate Interview
              </h3>
              <button
                type="button"
                onClick={() => setInterviewTarget(null)}
                className="p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSubmit((vals) => interviewMutation.mutate(vals))}
              className="p-5 space-y-4"
            >
              <p className="text-xs text-slate-600">
                Candidate:{' '}
                <span className="font-semibold text-slate-900">
                  {interviewTarget.applicant.fullName}
                </span>{' '}
                ({interviewTarget.applicant.jobTitle})
              </p>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Proposed Date &amp; Time (UTC / Local)
                </label>
                <input
                  type="text"
                  placeholder="e.g., 2026-12-04 10:00 CET via Microsoft Teams"
                  {...register('interviewSlot')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                {errors.interviewSlot && (
                  <p className="text-[11px] text-red-600 mt-1">{errors.interviewSlot.message}</p>
                )}
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Household &amp; Interview Assessment Notes
                </label>
                <textarea
                  rows={3}
                  placeholder="Specify household duties, cooking/childcare needs, or interpreter preferences..."
                  {...register('notes')}
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
                {errors.notes && (
                  <p className="text-[11px] text-red-600 mt-1">{errors.notes.message}</p>
                )}
              </div>

              <div className="pt-2 border-t border-slate-200 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setInterviewTarget(null)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={interviewMutation.isPending}
                  className="px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 disabled:opacity-50"
                >
                  {interviewMutation.isPending ? 'Submitting...' : 'Send Interview Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <PresignedMediaModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
}
