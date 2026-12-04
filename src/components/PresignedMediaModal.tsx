import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Film,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { documentsApi } from '../api/services';
import type { ApplicantDocument } from '../types';

interface PresignedMediaModalProps {
  document: ApplicantDocument | null;
  onClose: () => void;
}

export function PresignedMediaModal({ document, onClose }: PresignedMediaModalProps) {
  const [secondsLeft, setSecondsLeft] = useState<number>(0);
  const [mediaLoadError, setMediaLoadError] = useState(false);

  const { data, isLoading, isError, refetch, isFetching } = useQuery({
    queryKey: ['presigned-modal-url', document?.id],
    queryFn: () => documentsApi.getPresignedViewUrl(document!.id, { ttlSeconds: 60 }),
    enabled: Boolean(document?.id),
    staleTime: 0,
    gcTime: 0,
    retry: 1,
  });

  useEffect(() => {
    setMediaLoadError(false);
    if (!data?.expiresAt) {
      setSecondsLeft(0);
      return;
    }
    const update = () => {
      const remaining = Math.max(0, Math.floor((new Date(data.expiresAt).getTime() - Date.now()) / 1000));
      setSecondsLeft(remaining);
    };
    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [data?.expiresAt, data?.url]);

  if (!document) return null;

  const isExpired = Boolean(data && secondsLeft <= 0);
  const isVideo = document.documentType === 'INTRO_VIDEO' || document.mimeType.startsWith('video/');
  const isImage =
    document.documentType === 'PROFILE_PHOTO' || document.mimeType.startsWith('image/');
  const isPdfOrHtml =
    document.mimeType === 'application/pdf' ||
    document.mimeType === 'text/html' ||
    document.documentType === 'CV';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="presigned-modal-title"
    >
      <div className="bg-white border border-slate-200 rounded-lg shadow-xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-4 px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {isVideo ? (
                <Film className="w-4 h-4 text-brand-700 shrink-0" />
              ) : (
                <FileText className="w-4 h-4 text-brand-700 shrink-0" />
              )}
              <h3 id="presigned-modal-title" className="text-sm font-semibold text-slate-900 truncate">
                {document.fileName}
              </h3>
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-500 mt-0.5">
              <span>{document.documentType.replace(/_/g, ' ')}</span>
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                Presigned Access
              </span>
              {data && (
                <>
                  <span aria-hidden="true">·</span>
                  <span
                    className={`inline-flex items-center gap-1 font-mono tabular-nums ${
                      isExpired ? 'text-red-700 font-medium' : secondsLeft <= 15 ? 'text-amber-700 font-medium' : 'text-slate-600'
                    }`}
                  >
                    <Clock className="w-3 h-3" />
                    {isExpired ? 'URL expired' : `Expires in ${secondsLeft}s`}
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setMediaLoadError(false);
                void refetch();
              }}
              disabled={isFetching}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-md hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? 'animate-spin' : ''}`} />
              Refresh URL
            </button>
            {data?.url && !isExpired && (
              <a
                href={data.url}
                download={document.fileName}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download
              </a>
            )}
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 text-slate-500 hover:text-slate-800 rounded-md hover:bg-slate-200/60"
              aria-label="Close preview"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Viewport */}
        <div className="flex-1 overflow-auto bg-slate-100 p-4 flex items-center justify-center min-h-[420px]">
          {isLoading ? (
            <div className="text-center space-y-2">
              <div className="w-8 h-8 border-2 border-brand-600 border-t-transparent rounded-full animate-spin mx-auto" />
              <p className="text-xs text-slate-600">Requesting short-lived presigned URL...</p>
            </div>
          ) : isError || isExpired || mediaLoadError ? (
            <div className="bg-white border border-slate-200 rounded-lg p-6 max-w-md text-center space-y-3">
              <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto" />
              <h4 className="text-sm font-semibold text-slate-900">
                {isExpired ? 'Presigned URL Expired' : 'Unable to Load Presigned Media'}
              </h4>
              <p className="text-xs text-slate-600 leading-relaxed">
                For security compliance, document access links expire automatically after 60 seconds.
                Request a fresh signed link to continue viewing.
              </p>
              <button
                type="button"
                onClick={() => {
                  setMediaLoadError(false);
                  void refetch();
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Generate Fresh Presigned URL
              </button>
            </div>
          ) : data?.url ? (
            isVideo ? (
              <div className="w-full max-w-3xl bg-slate-950 rounded-lg overflow-hidden border border-slate-800">
                <video
                  key={data.url}
                  src={data.url}
                  controls
                  autoPlay={false}
                  onError={() => setMediaLoadError(true)}
                  className="w-full max-h-[65vh] bg-black"
                />
              </div>
            ) : isImage ? (
              <img
                key={data.url}
                src={data.url}
                alt={document.fileName}
                referrerPolicy="no-referrer"
                onError={() => setMediaLoadError(true)}
                className="max-h-[70vh] max-w-full rounded border border-slate-200 bg-white object-contain"
              />
            ) : isPdfOrHtml ? (
              <div className="w-full h-[65vh] bg-white rounded border border-slate-200 overflow-hidden flex flex-col">
                <iframe
                  key={data.url}
                  src={data.url}
                  title={document.fileName}
                  className="w-full flex-1 border-0"
                  onError={() => setMediaLoadError(true)}
                />
                <div className="px-3 py-2 border-t border-slate-200 bg-slate-50 flex items-center justify-between text-xs text-slate-500">
                  <span>Rendered via short-lived presigned stream</span>
                  <a
                    href={data.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-brand-700 hover:underline font-medium"
                  >
                    Open in new tab
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              </div>
            ) : (
              <div className="bg-white border border-slate-200 rounded-lg p-6 text-center space-y-3">
                <FileText className="w-10 h-10 text-slate-400 mx-auto" />
                <p className="text-sm font-medium text-slate-900">{document.fileName}</p>
                <a
                  href={data.url}
                  download={document.fileName}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-brand-700 rounded-md hover:bg-brand-800"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Document
                </a>
              </div>
            )
          ) : null}
        </div>
      </div>
    </div>
  );
}
