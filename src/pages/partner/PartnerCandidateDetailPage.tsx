import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import axios from 'axios';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Eye,
  FileText,
  Film,
  Lock,
  RefreshCw,
  ShieldCheck,
  X,
  QrCode,
} from 'lucide-react';
import { ApplicantQrModal } from '../../components/ApplicantQrModal';
import { documentsApi, partnerApi } from '../../api/services';
import { PresignedImage } from '../../components/PresignedImage';
import { PresignedMediaModal } from '../../components/PresignedMediaModal';
import { ExpiryAlertInline } from '../../components/StatusIndicator';
import { useToast } from '../../components/ToastContext';
import type { ApplicantDocument } from '../../types';

export function PartnerCandidateDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { pushToast } = useToast();
const [qrOpen, setQrOpen] = useState(false);
  const [previewDoc, setPreviewDoc] = useState<ApplicantDocument | null>(null);
  const [pickModalOpen, setPickModalOpen] = useState(false);
  const [pickMode, setPickMode] = useState<'HOLD' | 'PICK'>('HOLD');
  const [pickNotes, setPickNotes] = useState('');
  const [simulateConflict, setSimulateConflict] = useState(false);
  const [conflictMessage, setConflictMessage] = useState<string | null>(null);
  const [videoLoadError, setVideoLoadError] = useState(false);
  const [cvLoadError, setCvLoadError] = useState(false);

  const { data: candidate, isLoading, isError, refetch } = useQuery({
    queryKey: ['partner-candidate-detail', id],
    queryFn: () => partnerApi.getCandidateById(id!),
    enabled: Boolean(id),
    retry: false,
  });

  console.log('candidate detail', candidate, isLoading, isError);

  // On-demand short-lived presigned URL for embedded Intro Video
  const {
    data: videoPresigned,
    isLoading: videoLoading,
    refetch: refetchVideo,
  } = useQuery({
    queryKey: ['partner-video-stream', candidate?.videoDocumentId],
    queryFn: () => documentsApi.getPresignedViewUrl(candidate!.videoDocumentId!, { ttlSeconds: 60 }),
    enabled: Boolean(candidate?.videoDocumentId),
    staleTime: 0,
    gcTime: 0,
  });

  // On-demand short-lived presigned URL for inline CV viewer
  const {
    data: cvPresigned,
    isLoading: cvLoading,
    refetch: refetchCv,
  } = useQuery({
    queryKey: ['partner-cv-stream', candidate?.cvDocumentId],
    queryFn: () => documentsApi.getPresignedViewUrl(candidate!.cvDocumentId!, { ttlSeconds: 60 }),
    enabled: Boolean(candidate?.cvDocumentId),
    staleTime: 0,
    gcTime: 0,
  });

  const pickMutation = useMutation({
    mutationFn: () =>
      partnerApi.pickOrHoldCandidate(id!, {
        mode: pickMode,
        simulateConflict,
        notes: pickNotes || undefined,
      }),
    onSuccess: (record) => {
      setPickModalOpen(false);
      pushToast({
        variant: 'success',
        title:
          record.stage === 'HELD'
            ? 'Candidate held exclusively for 24 hours'
            : 'Candidate selection confirmed',
        description: `${record.applicant.fullName} moved to My Picks & Holds.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['partner-available-candidates'] });
      void queryClient.invalidateQueries({ queryKey: ['partner-my-picks'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      navigate('/partner/my-picks');
    },
    onError: (err) => {
      if (axios.isAxiosError(err) && err.response?.status === 409) {
        const msg = 'This applicant was just picked by another agency';
        setConflictMessage(msg);
        setPickModalOpen(false);
        pushToast({
          variant: 'warning',
          title: 'Selection Conflict (409)',
          description: `${msg}. The available candidates pool has been refreshed.`,
        });
        void queryClient.invalidateQueries({ queryKey: ['partner-available-candidates'] });
        return;
      }

      pushToast({
        variant: 'error',
        title: 'Reservation failed',
        description: 'Could not complete reservation. Please try again.',
      });
    },
  });

  if (isLoading) {
    return (
      <div className="space-y-5">
        <div className="h-36 bg-white border border-slate-200 rounded-lg animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="h-80 bg-white border border-slate-200 rounded-lg animate-pulse" />
          <div className="h-80 bg-white border border-slate-200 rounded-lg animate-pulse" />
        </div>
      </div>
    );
  }

  if (isError || !candidate) {
    return (
      <div className="bg-white border border-slate-200 rounded-lg p-8 text-center space-y-3">
        <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto" />
        <h2 className="text-base font-semibold text-slate-900">
          Candidate no longer in available pool
        </h2>
        <p className="text-xs text-slate-600 max-w-md mx-auto">
          This candidate may have just been picked or placed on exclusive hold by another partner
          agency.
        </p>
        <div className="flex justify-center gap-3 pt-2">
          <Link
            to="/partner/candidates"
            className="px-4 py-2 text-xs font-medium text-white bg-brand-700 hover:bg-brand-800 rounded-md"
          >
            Return to Available Pool
          </Link>
          <button
            type="button"
            onClick={() => void refetch()}
            className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const isLocked = Boolean(conflictMessage) || candidate.placementStatus !== 'READY_FOR_PARTNER';

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-4">
        <Link
          to="/partner/candidates"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to Available Pool
        </Link>
      </div>

      {/* 409 Conflict Banner */}
      {conflictMessage && (
        <div className="p-4 rounded-lg bg-red-50 border border-red-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-red-700 mt-0.5 shrink-0" />
            <div>
              <p className="text-sm font-semibold text-red-900">{conflictMessage}</p>
              <p className="text-xs text-red-700 mt-0.5">
                Exclusive concurrency protection prevented a double-pick. Return to the pool to
                view updated availability.
              </p>
            </div>
          </div>
          <Link
            to="/partner/candidates"
            className="px-3.5 py-2 text-xs font-medium text-white bg-red-700 rounded-md hover:bg-red-800 whitespace-nowrap self-start sm:self-auto"
          >
            Browse Available Pool
          </Link>
        </div>
      )}

      {/* Candidate Header + Exclusive Pick CTA */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
        <div className="flex items-start gap-4">
          <PresignedImage
            documentId={candidate.photoDocumentId}
            alt={candidate.fullName}
            fallbackLabel="No Photo"
            className="w-24 h-24 rounded-lg object-cover border border-slate-200 shrink-0"
          />
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-xl font-bold text-slate-900">{candidate.fullName}</h1>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {candidate.referenceCode}
              </span>
            </div>
            <p className="text-sm font-medium text-brand-800">{candidate.jobTitle}</p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              <span>{candidate.nationality}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{candidate.age} yrs</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{candidate.experienceYears} yrs exp</span>
              <span aria-hidden="true">·</span>
              <span>{candidate.educationLevel}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums font-medium text-slate-900">
                {candidate.monthlySalary}/mo
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <ExpiryAlertInline dateStr={candidate.passportExpiryDate} prefix="Passport" />
              <span className="text-xs text-emerald-700 inline-flex items-center gap-1 font-medium">
                <ShieldCheck className="w-3.5 h-3.5" />
                Documents Verified
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
               <button
            type="button"
            onClick={() => setQrOpen(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium text-[#7d6e2c] bg-[#9f8e3e]/10 border border-[#9f8e3e]/35 rounded-md hover:bg-[#9f8e3e]/20 whitespace-nowrap shrink-0"
          >
            <QrCode className="w-3.5 h-3.5 text-[#9f8e3e]" />
            QR Pass
          </button>

          <button
            type="button"
            disabled={isLocked}
            onClick={() => {
              setPickMode('HOLD');
              setPickModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-brand-800 bg-brand-50 border border-brand-200 rounded-md hover:bg-brand-100 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <Lock className="w-3.5 h-3.5" />
            Hold for 24h Review
          </button>

          <button
            type="button"
            disabled={isLocked}
            onClick={() => {
              setPickMode('PICK');
              setPickModalOpen(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap"
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            {isLocked ? 'Unavailable' : 'Pick / Reserve Exclusively'}
          </button>
        </div>
      </div>

      {/* Main Content Split: Video + Inline CV Viewer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Intro / Skill Video Player + Bio */}
        <div className="lg:col-span-6 space-y-5 flex flex-col">
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Film className="w-4 h-4 text-brand-700" />
                <h2 className="text-xs font-semibold text-slate-900">
                  Intro &amp; Housekeeping Skill Video (Presigned Stream)
                </h2>
              </div>
              {candidate.videoDocumentId && (
                <button
                  type="button"
                  onClick={() => {
                    setVideoLoadError(false);
                    void refetchVideo();
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-700 hover:underline"
                >
                  <RefreshCw className="w-3 h-3" />
                  Refresh Stream URL
                </button>
              )}
            </div>

            <div className="bg-slate-950 aspect-video flex items-center justify-center">
              {!candidate.videoDocumentId ? (
                <div className="text-center p-6 text-slate-400 text-xs">
                  No intro video uploaded for this candidate.
                </div>
              ) : videoLoading ? (
                <div className="text-center p-6 text-slate-300 text-xs">
                  Fetching short-lived presigned video stream...
                </div>
              ) : videoLoadError || !videoPresigned?.url ? (
                <div className="text-center p-6 space-y-2">
                  <p className="text-xs text-slate-300">
                    Presigned stream URL expired or unavailable.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setVideoLoadError(false);
                      void refetchVideo();
                    }}
                    className="px-3 py-1.5 text-xs font-medium text-white bg-brand-700 hover:bg-brand-800 rounded"
                  >
                    Request Fresh Stream URL
                  </button>
                </div>
              ) : (
                <video
                  key={videoPresigned.url}
                  src={videoPresigned.url}
                  controls
                  onError={() => setVideoLoadError(true)}
                  className="w-full h-full object-contain"
                />
              )}
            </div>
          </div>

          <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 flex-1">
            <div>
              <h3 className="text-xs font-semibold text-slate-500 mb-1">Candidate Summary</h3>
              <p className="text-sm text-slate-800 leading-relaxed">{candidate.bio}</p>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-slate-500 mb-1">Key Skills</h3>
              <p className="text-xs text-slate-700">{candidate.skills.join(' · ')}</p>
            </div>
            <div>
              <h3 className="text-xs font-semibold text-slate-500 mb-1">Languages</h3>
              <p className="text-xs text-slate-700">
                {candidate.languages.map((l) => `${l.language} (${l.proficiency})`).join(' · ')}
              </p>
            </div>

            {/* Partner-approved documents */}
            <div className="pt-3 border-t border-slate-200">
              <h3 className="text-xs font-semibold text-slate-800 mb-2.5">
                Partner-Approved Compliance Documents
              </h3>
              {!candidate.documents || candidate.documents.length === 0 ? (
                <p className="text-xs text-slate-500">No partner-visible documents available.</p>
              ) : (
                <div className="divide-y divide-slate-200 border border-slate-200 rounded-md">
                  {candidate.documents.map((doc) => (
                    <div
                      key={doc.id}
                      className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <p className="font-medium text-slate-900 truncate">{doc.fileName}</p>
                        <p className="text-[11px] text-slate-500">
                          {doc.documentType.replace(/_/g, ' ')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setPreviewDoc(doc)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-brand-800 bg-brand-50 border border-brand-200 rounded hover:bg-brand-100 shrink-0"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        Open
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Inline CV Viewer */}
        <div className="lg:col-span-6 bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col min-h-[540px]">
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FileText className="w-4 h-4 text-brand-700" />
              <h2 className="text-xs font-semibold text-slate-900">
                Inline Curriculum Vitae (Presigned Document)
              </h2>
            </div>
            {candidate.cvDocumentId && (
              <button
                type="button"
                onClick={() => {
                  setCvLoadError(false);
                  void refetchCv();
                }}
                className="inline-flex items-center gap-1 text-[11px] font-medium text-brand-700 hover:underline"
              >
                <RefreshCw className="w-3 h-3" />
                Refresh CV URL
              </button>
            )}
          </div>

          <div className="flex-1 bg-slate-100 flex items-center justify-center">
            {!candidate.cvDocumentId ? (
              <p className="text-xs text-slate-500 p-6">No CV document attached.</p>
            ) : cvLoading ? (
              <p className="text-xs text-slate-600 p-6">Loading presigned CV...</p>
            ) : cvLoadError || !cvPresigned?.url ? (
              <div className="text-center p-6 space-y-2">
                <p className="text-xs text-slate-600">CV link expired.</p>
                <button
                  type="button"
                  onClick={() => {
                    setCvLoadError(false);
                    void refetchCv();
                  }}
                  className="px-3 py-1.5 text-xs font-medium text-white bg-brand-700 hover:bg-brand-800 rounded"
                >
                  Reload CV
                </button>
              </div>
            ) : (
              <iframe
                key={cvPresigned.url}
                src={cvPresigned.url}
                title={`${candidate.fullName} CV`}
                onError={() => setCvLoadError(true)}
                className="w-full h-full min-h-[500px] border-0 bg-white"
              />
            )}
          </div>
        </div>
      </div>

      {/* Atomic Pick / Hold Confirmation Modal */}
      {pickModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between bg-slate-50">
              <h3 className="text-sm font-semibold text-slate-900">
                {pickMode === 'HOLD'
                  ? 'Confirm 24-Hour Exclusive Hold'
                  : 'Confirm Exclusive Candidate Selection'}
              </h3>
              <button
                type="button"
                onClick={() => setPickModalOpen(false)}
                className="p-1 text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              <div className="p-3 rounded-md bg-slate-50 border border-slate-200 text-xs text-slate-700 space-y-1.5">
                <p className="font-semibold text-slate-900">
                  {candidate.fullName} ({candidate.referenceCode})
                </p>
                <p>
                  {pickMode === 'HOLD'
                    ? 'Reserving this candidate places an exclusive 24-hour hold. They will immediately disappear from all other partner agencies while your hiring team reviews.'
                    : 'Confirming this pick immediately assigns this candidate exclusively to your agency and notifies Gesgar to initiate contract & visa processing.'}
                </p>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Internal Recruitment Note (Optional)
                </label>
                <textarea
                  rows={2}
                  value={pickNotes}
                  onChange={(e) => setPickNotes(e.target.value)}
                  placeholder="e.g., Shortlisted for Dubai family residence placement..."
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md"
                />
              </div>

              {/* Concurrency test helper for 409 Conflict verification */}
              <div className="pt-2 border-t border-slate-100">
                <label className="inline-flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={simulateConflict}
                    onChange={(e) => setSimulateConflict(e.target.checked)}
                    className="rounded border-slate-300 text-amber-600 focus:ring-amber-600"
                  />
                  Simulate concurrent pick race (triggers HTTP 409 Conflict)
                </label>
              </div>

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPickModalOpen(false)}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-md"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={pickMutation.isPending}
                  onClick={() => pickMutation.mutate()}
                  className="px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 disabled:opacity-50"
                >
                  {pickMutation.isPending
                    ? 'Processing Atomic Lock...'
                    : pickMode === 'HOLD'
                      ? 'Place 24h Hold'
                      : 'Confirm Exclusive Pick'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
<ApplicantQrModal applicant={qrOpen ? candidate : null} onClose={() => setQrOpen(false)} />
      <PresignedMediaModal document={previewDoc} onClose={() => setPreviewDoc(null)} />
    </div>
  );
}
