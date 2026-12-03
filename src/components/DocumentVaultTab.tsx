import React, { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import {
  Check,
  Eye,
  FileText,
  Film,
  Image as ImageIcon,
  Loader2,
  ShieldCheck,
  Sparkles,
  UploadCloud,
  X,
} from 'lucide-react';
import { applicantsApi, documentsApi } from '../api/services';
import { ExpiryAlertInline, VerificationStatusIndicator } from './StatusIndicator';
import { useToast } from './ToastContext';
import { formatBytes, formatDateTime } from '../utils/dateUtils';
import type { ApiErrorResponse, ApplicantDocument, DocumentType, ParsedCvData } from '../types';

const EXTRACTABLE_CV_MIMES = new Set(['application/pdf', 'image/jpeg', 'image/png', 'image/webp']);

const DOCUMENT_CATEGORIES: Array<{
  type: DocumentType;
  title: string;
  acceptedMime: string;
  maxMb: number;
  requiresExpiry: boolean;
}> = [
  {
    type: 'CV',
    title: 'Curriculum Vitae (CV)',
    acceptedMime: '.pdf,.jpg,.jpeg,.png,.webp,.doc,.docx,.html,application/pdf,image/*',
    maxMb: 15,
    requiresExpiry: false,
  },
  {
    type: 'PASSPORT',
    title: 'Passport Bio Page',
    acceptedMime: '.pdf,.jpg,.jpeg,.png,application/pdf,image/*',
    maxMb: 15,
    requiresExpiry: true,
  },
  {
    type: 'VISA',
    title: 'Work / Entry Visa',
    acceptedMime: '.pdf,.jpg,.jpeg,.png,application/pdf,image/*',
    maxMb: 15,
    requiresExpiry: true,
  },
  {
    type: 'MEDICAL_CLEARANCE',
    title: 'Medical Fitness Clearance',
    acceptedMime: '.pdf,.jpg,.jpeg,.png,application/pdf,image/*',
    maxMb: 20,
    requiresExpiry: true,
  },
  {
    type: 'POLICE_CLEARANCE',
    title: 'Police Clearance Certificate',
    acceptedMime: '.pdf,.jpg,.jpeg,.png,application/pdf,image/*',
    maxMb: 20,
    requiresExpiry: true,
  },
  {
    type: 'PROFILE_PHOTO',
    title: 'Candidate Profile Photo',
    acceptedMime: '.jpg,.jpeg,.png,.webp,image/*',
    maxMb: 10,
    requiresExpiry: false,
  },
  {
    type: 'INTRO_VIDEO',
    title: 'Intro & Housekeeping Skill Video',
    acceptedMime: '.mp4,.webm,.mov,video/*',
    maxMb: 100,
    requiresExpiry: false,
  },
];

interface UploadQueueItem {
  id: string;
  fileName: string;
  documentType: DocumentType;
  progress: number;
  status: 'UPLOADING' | 'COMPLETE' | 'ERROR';
  error?: string;
}

interface DocumentVaultTabProps {
  applicantId: string;
  documents: ApplicantDocument[];
  onPreviewDocument: (doc: ApplicantDocument) => void;
  onCvExtracted?: (data: ParsedCvData) => Promise<void> | void;
}

export function DocumentVaultTab({
  applicantId,
  documents,
  onPreviewDocument,
  onCvExtracted,
}: DocumentVaultTabProps) {
  const { pushToast } = useToast();
  const queryClient = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedDocType, setSelectedDocType] = useState<DocumentType>('PASSPORT');
  const [expiryDate, setExpiryDate] = useState('');
  const [approvedForPartner, setApprovedForPartner] = useState(true);
  const [autoFillFromUploadedCv, setAutoFillFromUploadedCv] = useState(true);
  const [extractingDocId, setExtractingDocId] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [uploads, setUploads] = useState<UploadQueueItem[]>([]);
  const [rejectingDocId, setRejectingDocId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState('');

  const verifyMutation = useMutation({
    mutationFn: (params: {
      documentId: string;
      status: 'VERIFIED' | 'REJECTED';
      rejectionReason?: string;
    }) =>
      documentsApi.verifyDocument(params.documentId, {
        verificationStatus: params.status,
        rejectionReason: params.rejectionReason,
      }),
    onSuccess: (updated) => {
      pushToast({
        variant: updated.verificationStatus === 'VERIFIED' ? 'success' : 'warning',
        title: `Document ${updated.verificationStatus === 'VERIFIED' ? 'verified' : 'rejected'}`,
        description: updated.fileName,
      });
      setRejectingDocId(null);
      setRejectReason('');
      void queryClient.invalidateQueries({ queryKey: ['applicant', applicantId] });
      void queryClient.invalidateQueries({ queryKey: ['applicants'] });
    },
    onError: () => {
      pushToast({ variant: 'error', title: 'Unable to update verification status' });
    },
  });

  const visibilityMutation = useMutation({
    mutationFn: ({ documentId, visible }: { documentId: string; visible: boolean }) =>
      documentsApi.togglePartnerVisibility(documentId, visible),
    onSuccess: (updated) => {
      pushToast({
        variant: 'info',
        title: updated.approvedForPartnerView
          ? 'Approved for Partner View'
          : 'Hidden from Partner View',
        description: updated.fileName,
      });
      void queryClient.invalidateQueries({ queryKey: ['applicant', applicantId] });
    },
    onError: () => {
      pushToast({ variant: 'error', title: 'Failed to update partner visibility' });
    },
  });

  const validateAndUploadFile = async (file: File, docType: DocumentType) => {
    const categoryMeta = DOCUMENT_CATEGORIES.find((c) => c.type === docType)!;
    const maxBytes = categoryMeta.maxMb * 1024 * 1024;

    if (file.size > maxBytes) {
      pushToast({
        variant: 'error',
        title: 'File exceeds size limit',
        description: `${file.name} is ${formatBytes(file.size)}. Maximum for ${categoryMeta.title} is ${categoryMeta.maxMb} MB.`,
      });
      return;
    }

    const isVideoSlot = docType === 'INTRO_VIDEO';
    const isPhotoSlot = docType === 'PROFILE_PHOTO';
    if (isVideoSlot && !file.type.startsWith('video/') && !/\.(mp4|webm|mov)$/i.test(file.name)) {
      pushToast({
        variant: 'error',
        title: 'Invalid video format',
        description: 'Please upload an MP4, WebM, or MOV video file.',
      });
      return;
    }
    if (isPhotoSlot && !file.type.startsWith('image/') && !/\.(jpg|jpeg|png|webp)$/i.test(file.name)) {
      pushToast({
        variant: 'error',
        title: 'Invalid image format',
        description: 'Please upload a JPG, PNG, or WebP image file.',
      });
      return;
    }

    const uploadId = `${Date.now()}-${file.name}`;
    setUploads((prev) => [
      { id: uploadId, fileName: file.name, documentType: docType, progress: 5, status: 'UPLOADING' },
      ...prev,
    ]);

    try {
      const uploadedDoc = await documentsApi.uploadDocumentFlow({
        applicantId,
        documentType: docType,
        file,
        expiryDate: expiryDate || undefined,
        approvedForPartnerView: approvedForPartner,
        onProgress: (percent) => {
          setUploads((prev) =>
            prev.map((u) => (u.id === uploadId ? { ...u, progress: Math.max(percent, 10) } : u)),
          );
        },
      });

      setUploads((prev) =>
        prev.map((u) => (u.id === uploadId ? { ...u, progress: 100, status: 'COMPLETE' } : u)),
      );
      pushToast({
        variant: 'success',
        title: 'Presigned upload completed',
        description: `${file.name} stored in vault.`,
      });
      setExpiryDate('');
      void queryClient.invalidateQueries({ queryKey: ['applicant', applicantId] });
      void queryClient.invalidateQueries({ queryKey: ['applicants'] });

      if (
        docType === 'CV' &&
        autoFillFromUploadedCv &&
        onCvExtracted &&
        EXTRACTABLE_CV_MIMES.has(uploadedDoc.mimeType.toLowerCase())
      ) {
        setExtractingDocId(uploadedDoc.id);
        try {
          const parsed = await applicantsApi.parseStoredDocumentCv(uploadedDoc.id);
          await onCvExtracted(parsed);
        } catch (err: unknown) {
          let msg = 'CV uploaded, but automatic profile extraction failed.';
          if (axios.isAxiosError<ApiErrorResponse>(err) && err.response?.data?.message) {
            msg = err.response.data.message;
          }
          pushToast({
            variant: 'warning',
            title: 'CV stored (auto-fill skipped)',
            description: msg,
          });
        } finally {
          setExtractingDocId(null);
        }
      }
    } catch {
      setUploads((prev) =>
        prev.map((u) =>
          u.id === uploadId
            ? { ...u, status: 'ERROR', error: 'Presigned upload failed. Retry.' }
            : u,
        ),
      );
      pushToast({
        variant: 'error',
        title: 'Upload failed',
        description: `Could not upload ${file.name} via presigned endpoint.`,
      });
    }
  };

  const handleExtractStoredCv = async (doc: ApplicantDocument) => {
    if (!onCvExtracted) return;
    setExtractingDocId(doc.id);
    try {
      const parsed = await applicantsApi.parseStoredDocumentCv(doc.id);
      await onCvExtracted(parsed);
    } catch (err: unknown) {
      let msg = 'Could not extract structured fields from this CV.';
      if (axios.isAxiosError<ApiErrorResponse>(err) && err.response?.data?.message) {
        msg = err.response.data.message;
      }
      pushToast({
        variant: 'error',
        title: 'CV extraction failed',
        description: msg,
      });
    } finally {
      setExtractingDocId(null);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      void validateAndUploadFile(file, selectedDocType);
    }
  };

  const activeCategoryMeta = DOCUMENT_CATEGORIES.find((c) => c.type === selectedDocType)!;

  return (
    <div className="space-y-6">
      {/* Presigned Upload Dropzone */}
      <div className="bg-white border border-slate-200 rounded-lg p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">
              Presigned Document &amp; Media Uploader
            </h3>
            <p className="text-xs text-slate-500">
              Files upload directly to object storage using short-lived presigned URLs with real-time
              progress tracking.
            </p>
          </div>
          <span className="text-xs text-slate-500 font-mono">
            Max {activeCategoryMeta.maxMb} MB · {activeCategoryMeta.type}
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
          <div className="md:col-span-4">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Document Category
            </label>
            <select
              value={selectedDocType}
              onChange={(e) => setSelectedDocType(e.target.value as DocumentType)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md bg-white"
            >
              {DOCUMENT_CATEGORIES.map((cat) => (
                <option key={cat.type} value={cat.type}>
                  {cat.title}
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-3">
            <label className="block text-xs font-medium text-slate-700 mb-1">
              Expiry Date {activeCategoryMeta.requiresExpiry ? '(Recommended)' : '(Optional)'}
            </label>
            <input
              type="date"
              value={expiryDate}
              onChange={(e) => setExpiryDate(e.target.value)}
              className="w-full px-3 py-2 text-xs border border-slate-300 rounded-md font-mono"
            />
          </div>

          <div className="md:col-span-5 flex flex-col justify-end gap-1.5 pb-1">
            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={approvedForPartner}
                onChange={(e) => setApprovedForPartner(e.target.checked)}
                className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
              />
              Mark approved for Partner Agency viewing after upload
            </label>
            {selectedDocType === 'CV' && onCvExtracted && (
              <label className="inline-flex items-center gap-2 text-xs font-medium text-sky-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoFillFromUploadedCv}
                  onChange={(e) => setAutoFillFromUploadedCv(e.target.checked)}
                  className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                />
                Auto-extract &amp; fill applicant profile fields from uploaded CV
              </label>
            )}
          </div>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragging(true);
          }}
          onDragLeave={() => setIsDragging(false)}
          onDrop={handleDrop}
          onClick={() => fileInputRef.current?.click()}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') fileInputRef.current?.click();
          }}
          className={`border-2 border-dashed rounded-lg p-6 text-center cursor-pointer transition-colors ${
            isDragging
              ? 'border-sky-600 bg-sky-50'
              : 'border-slate-300 bg-slate-50/70 hover:border-slate-400 hover:bg-slate-50'
          }`}
        >
          <input
            ref={fileInputRef}
            type="file"
            accept={activeCategoryMeta.acceptedMime}
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void validateAndUploadFile(file, selectedDocType);
              e.target.value = '';
            }}
          />
          <UploadCloud className="w-7 h-7 text-sky-700 mx-auto mb-2" />
          <p className="text-xs font-medium text-slate-800">
            Drag &amp; drop {activeCategoryMeta.title} here, or click to browse
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            Accepted formats: {activeCategoryMeta.acceptedMime} · Up to {activeCategoryMeta.maxMb} MB
          </p>
        </div>

        {/* Active upload progress bars */}
        {uploads.length > 0 && (
          <div className="space-y-2 pt-2">
            {uploads.map((item) => (
              <div
                key={item.id}
                className="border border-slate-200 rounded-md p-3 bg-slate-50 flex flex-col gap-1.5"
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-800 truncate">
                    {item.fileName} ({item.documentType.replace(/_/g, ' ')})
                  </span>
                  <span className="font-mono tabular-nums text-slate-600">
                    {item.status === 'ERROR' ? 'Failed' : `${item.progress}%`}
                  </span>
                </div>
                <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full transition-all duration-150 ${
                      item.status === 'ERROR'
                        ? 'bg-red-600'
                        : item.status === 'COMPLETE'
                          ? 'bg-emerald-600'
                          : 'bg-sky-700'
                    }`}
                    style={{ width: `${item.progress}%` }}
                  />
                </div>
                {item.error && <p className="text-[11px] text-red-700">{item.error}</p>}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Categorized Document Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {DOCUMENT_CATEGORIES.map((category) => {
          const docsForCategory = documents.filter((d) => d.documentType === category.type);
          const CategoryIcon =
            category.type === 'INTRO_VIDEO'
              ? Film
              : category.type === 'PROFILE_PHOTO'
                ? ImageIcon
                : FileText;

          return (
            <div
              key={category.type}
              className="bg-white border border-slate-200 rounded-lg overflow-hidden flex flex-col"
            >
              <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CategoryIcon className="w-4 h-4 text-sky-700 shrink-0" />
                  <h4 className="text-xs font-semibold text-slate-900">{category.title}</h4>
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-500">
                  {docsForCategory.length} file{docsForCategory.length === 1 ? '' : 's'}
                </span>
              </div>

              {docsForCategory.length === 0 ? (
                <div className="p-5 text-center space-y-2 flex-1 flex flex-col justify-center">
                  <p className="text-xs text-slate-500">No {category.title.toLowerCase()} uploaded.</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedDocType(category.type);
                      fileInputRef.current?.click();
                    }}
                    className="mx-auto px-3 py-1.5 text-xs font-medium text-sky-700 border border-sky-200 bg-sky-50 rounded hover:bg-sky-100"
                  >
                    Upload {category.type.replace(/_/g, ' ')}
                  </button>
                </div>
              ) : (
                <div className="divide-y divide-slate-200">
                  {docsForCategory.map((doc) => (
                    <div key={doc.id} className="p-4 space-y-3">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {doc.fileName}
                          </p>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                            <span>{formatBytes(doc.fileSizeBytes)}</span>
                            <span aria-hidden="true">·</span>
                            <span>Uploaded {formatDateTime(doc.uploadedAt)}</span>
                          </div>
                        </div>
                        <VerificationStatusIndicator status={doc.verificationStatus} />
                      </div>

                      {doc.expiryDate && (
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-slate-500">Document Expiry:</span>
                          <ExpiryAlertInline dateStr={doc.expiryDate} />
                        </div>
                      )}

                      {doc.verificationStatus === 'REJECTED' && doc.rejectionReason && (
                        <div className="p-2.5 rounded bg-red-50 border border-red-200 text-xs text-red-800">
                          Rejection reason: {doc.rejectionReason}
                        </div>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onPreviewDocument(doc)}
                            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-sky-700 bg-sky-50 border border-sky-200 rounded hover:bg-sky-100 whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            {doc.documentType === 'INTRO_VIDEO' ? 'Stream Video' : 'Preview'}
                          </button>

                          {doc.documentType === 'CV' &&
                            onCvExtracted &&
                            EXTRACTABLE_CV_MIMES.has(doc.mimeType.toLowerCase()) && (
                              <button
                                type="button"
                                disabled={extractingDocId === doc.id}
                                onClick={() => void handleExtractStoredCv(doc)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-sky-800 bg-white border border-sky-300 rounded hover:bg-sky-50 disabled:opacity-50 whitespace-nowrap"
                              >
                                {extractingDocId === doc.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Sparkles className="w-3.5 h-3.5" />
                                )}
                                {extractingDocId === doc.id ? 'Scanning CV...' : 'Auto-Fill Profile'}
                              </button>
                            )}

                          <button
                            type="button"
                            disabled={verifyMutation.isPending}
                            onClick={() =>
                              verifyMutation.mutate({ documentId: doc.id, status: 'VERIFIED' })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded hover:bg-emerald-100 disabled:opacity-50 whitespace-nowrap"
                          >
                            <Check className="w-3.5 h-3.5" />
                            Approve
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setRejectingDocId(doc.id);
                              setRejectReason(doc.rejectionReason || '');
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-800 bg-red-50 border border-red-200 rounded hover:bg-red-100 whitespace-nowrap"
                          >
                            <X className="w-3.5 h-3.5" />
                            Reject
                          </button>
                        </div>

                        <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={doc.approvedForPartnerView}
                            disabled={visibilityMutation.isPending}
                            onChange={(e) =>
                              visibilityMutation.mutate({
                                documentId: doc.id,
                                visible: e.target.checked,
                              })
                            }
                            className="rounded border-slate-300 text-sky-700 focus:ring-sky-600"
                          />
                          <ShieldCheck className="w-3.5 h-3.5 text-slate-500" />
                          Approved for Partner View
                        </label>
                      </div>

                      {/* Inline Rejection Note Form */}
                      {rejectingDocId === doc.id && (
                        <div className="pt-2 space-y-2">
                          <input
                            type="text"
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                            placeholder="Specify rejection reason (e.g., blurry passport scan, expired stamp)..."
                            className="w-full px-3 py-1.5 text-xs border border-red-300 rounded focus:outline-none focus:ring-2 focus:ring-red-600"
                          />
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setRejectingDocId(null)}
                              className="px-2.5 py-1 text-xs text-slate-600 hover:text-slate-900"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={!rejectReason.trim() || verifyMutation.isPending}
                              onClick={() =>
                                verifyMutation.mutate({
                                  documentId: doc.id,
                                  status: 'REJECTED',
                                  rejectionReason: rejectReason.trim(),
                                })
                              }
                              className="px-3 py-1 text-xs font-medium text-white bg-red-700 rounded hover:bg-red-800 disabled:opacity-50"
                            >
                              Confirm Rejection
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
