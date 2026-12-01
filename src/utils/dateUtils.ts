export type ExpirySeverity = 'NONE' | 'VALID' | 'EXPIRING_SOON' | 'EXPIRED';

export interface ExpiryEvaluation {
  severity: ExpirySeverity;
  daysRemaining: number | null;
  label: string;
}

export function evaluateExpiry(dateStr?: string | null): ExpiryEvaluation {
  if (!dateStr) {
    return { severity: 'NONE', daysRemaining: null, label: 'No expiry' };
  }
  const target = new Date(dateStr);
  if (Number.isNaN(target.getTime())) {
    return { severity: 'NONE', daysRemaining: null, label: 'Invalid date' };
  }
  const now = new Date();
  const diffMs = target.getTime() - now.getTime();
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

  if (days < 0) {
    return {
      severity: 'EXPIRED',
      daysRemaining: days,
      label: `Expired ${Math.abs(days)}d ago`,
    };
  }
  if (days <= 60) {
    return {
      severity: 'EXPIRING_SOON',
      daysRemaining: days,
      label: `Expires in ${days}d`,
    };
  }
  return {
    severity: 'VALID',
    daysRemaining: days,
    label: dateStr.slice(0, 10),
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatCountdown(targetIso?: string | null): { text: string; expired: boolean } {
  if (!targetIso) return { text: '—', expired: false };
  const diff = new Date(targetIso).getTime() - Date.now();
  if (diff <= 0) return { text: '00:00:00', expired: true };
  const hours = Math.floor(diff / (1000 * 60 * 60));
  const mins = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));
  const secs = Math.floor((diff % (1000 * 60)) / 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return { text: `${pad(hours)}:${pad(mins)}:${pad(secs)}`, expired: false };
}
