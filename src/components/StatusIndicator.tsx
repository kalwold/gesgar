import { AlertTriangle, CheckCircle2, Clock, ShieldAlert, XCircle } from 'lucide-react';
import type { PartnerPickStage, PlacementStatus, VerificationStatus } from '../types';
import { evaluateExpiry } from '../utils/dateUtils';

const PLACEMENT_STATUS_META: Record<
  PlacementStatus,
  { label: string; textColor: string; bgColor: string; borderColor: string }
> = {
  REGISTERED: {
    label: 'Registered',
    textColor: 'text-slate-700',
    bgColor: 'bg-slate-100',
    borderColor: 'border-slate-200',
  },
  DOCS_PENDING: {
    label: 'Docs Pending',
    textColor: 'text-amber-800',
    bgColor: 'bg-amber-50',
    borderColor: 'border-amber-200',
  },
  READY_FOR_PARTNER: {
    label: 'Ready for Partner',
    textColor: 'text-brand-800',
    bgColor: 'bg-brand-50',
    borderColor: 'border-brand-200',
  },
  HELD: {
    label: 'Held',
    textColor: 'text-amber-800',
    bgColor: 'bg-amber-50',
    borderColor: 'border-amber-200',
  },
  PICKED: {
    label: 'Picked',
    textColor: 'text-emerald-800',
    bgColor: 'bg-emerald-50',
    borderColor: 'border-emerald-200',
  },
  VISA_PROCESSING: {
    label: 'Visa Processing',
    textColor: 'text-indigo-800',
    bgColor: 'bg-indigo-50',
    borderColor: 'border-indigo-200',
  },
  DEPLOYED: {
    label: 'Deployed',
    textColor: 'text-teal-800',
    bgColor: 'bg-teal-50',
    borderColor: 'border-teal-200',
  },
  REJECTED: {
    label: 'Rejected',
    textColor: 'text-red-800',
    bgColor: 'bg-red-50',
    borderColor: 'border-red-200',
  },
};

export function PlacementStatusTag({ status }: { status: PlacementStatus }) {
  const meta = PLACEMENT_STATUS_META[status];
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-medium whitespace-nowrap ${meta.bgColor} ${meta.textColor} ${meta.borderColor}`}
    >
      {meta.label}
    </span>
  );
}

export function PartnerStageTag({ stage }: { stage: PartnerPickStage }) {
  const map: Record<PartnerPickStage, { label: string; classes: string }> = {
    HELD: { label: 'Active Hold', classes: 'bg-amber-50 text-amber-800 border-amber-200' },
    PICKED: { label: 'Confirmed Pick', classes: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
    INTERVIEW_REQUESTED: {
      label: 'Interview Requested',
      classes: 'bg-brand-50 text-brand-800 border-brand-200',
    },
    VISA_PROCESSING: {
      label: 'In Visa Processing',
      classes: 'bg-indigo-50 text-indigo-800 border-indigo-200',
    },
    DEPLOYED: { label: 'Deployed', classes: 'bg-teal-50 text-teal-800 border-teal-200' },
  };
  const info = map[stage];
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 rounded border text-xs font-medium whitespace-nowrap ${info.classes}`}
    >
      {info.label}
    </span>
  );
}

export function VerificationStatusIndicator({ status }: { status: VerificationStatus }) {
  if (status === 'VERIFIED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        Verified
      </span>
    );
  }
  if (status === 'REJECTED') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-red-700 whitespace-nowrap">
        <XCircle className="w-3.5 h-3.5 shrink-0" />
        Rejected
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 whitespace-nowrap">
      <Clock className="w-3.5 h-3.5 shrink-0" />
      Pending Review
    </span>
  );
}

export function ExpiryAlertInline({
  dateStr,
  prefix,
}: {
  dateStr?: string | null;
  prefix?: string;
}) {
  const evaluation = evaluateExpiry(dateStr);
  if (evaluation.severity === 'NONE') {
    return <span className="text-xs text-slate-400 font-mono tabular-nums">—</span>;
  }
  if (evaluation.severity === 'EXPIRED') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700 bg-red-50 border border-red-200 px-1.5 py-0.5 rounded whitespace-nowrap font-mono tabular-nums">
        <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
        {prefix ? `${prefix}: ` : ''}
        {evaluation.label}
      </span>
    );
  }
  if (evaluation.severity === 'EXPIRING_SOON') {
    return (
      <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-800 bg-amber-50 border border-amber-200 px-1.5 py-0.5 rounded whitespace-nowrap font-mono tabular-nums">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
        {prefix ? `${prefix}: ` : ''}
        {evaluation.label}
      </span>
    );
  }
  return (
    <span className="text-xs text-slate-600 font-mono tabular-nums whitespace-nowrap">
      {prefix ? `${prefix}: ` : ''}
      {evaluation.label}
    </span>
  );
}
