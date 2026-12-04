import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  Bell,
  Building2,
  CalendarClock,
  CheckCheck,
  CheckCircle2,
  FileUp,
  ShieldAlert,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { notificationsApi } from '../api/services';
import { formatDateTime } from '../utils/dateUtils';
import type { AppNotification, NotificationType } from '../types';

function NotificationIcon({ type }: { type: NotificationType }) {
  switch (type) {
    case 'EXPIRY_ALERT':
      return <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />;
    case 'DOCUMENT_REJECTED':
      return <XCircle className="w-4 h-4 text-red-600 shrink-0" />;
    case 'DOCUMENT_VERIFIED':
    case 'PARTNER_PICK':
      return <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />;
    case 'DOCUMENT_UPLOADED':
      return <FileUp className="w-4 h-4 text-brand-700 shrink-0" />;
    case 'INTERVIEW_REQUESTED':
      return <CalendarClock className="w-4 h-4 text-brand-700 shrink-0" />;
    case 'PARTNER_HOLD':
      return <UserCheck className="w-4 h-4 text-amber-600 shrink-0" />;
    case 'HOLD_RELEASED':
      return <ShieldAlert className="w-4 h-4 text-slate-600 shrink-0" />;
    case 'PARTNER_REGISTERED':
      return <Building2 className="w-4 h-4 text-brand-700 shrink-0" />;
    default:
      return <Bell className="w-4 h-4 text-brand-700 shrink-0" />;
  }
}

export function NotificationBell() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [open, setOpen] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: notificationsApi.list,
    refetchInterval: 15000,
  });

  const markReadMutation = useMutation({
    mutationFn: (id: string) => notificationsApi.markRead(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => notificationsApi.markAllRead(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  useEffect(() => {
    if (!open) return;
    const handleOutside = (evt: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(evt.target as Node)) {
        setOpen(false);
      }
    };
    const handleKey = (evt: KeyboardEvent) => {
      if (evt.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [open]);

  const items = data?.items ?? [];
  const unreadCount = data?.unreadCount ?? 0;

  const handleSelect = (item: AppNotification) => {
    if (!item.isRead) {
      markReadMutation.mutate(item.id);
    }
    setOpen(false);
    if (item.linkTo) {
      navigate(item.linkTo);
    }
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        className="relative inline-flex items-center justify-center w-9 h-9 rounded-md border border-slate-200 bg-white text-slate-600 hover:text-slate-900 hover:bg-slate-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#9f8e3e]"
        aria-label={`Notifications${unreadCount > 0 ? ` (${unreadCount} unread)` : ''}`}
        aria-expanded={open}
      >
        <Bell className="w-4 h-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-[#9f8e3e] text-slate-950 text-[10px] font-bold font-mono tabular-nums flex items-center justify-center border border-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          className="absolute right-0 mt-2 w-80 sm:w-96 bg-white border border-slate-200 rounded-lg shadow-lg z-50 overflow-hidden"
          role="dialog"
          aria-label="Notifications panel"
        >
          <div className="px-4 py-3 border-b border-slate-200 bg-slate-50 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <h2 className="text-xs font-semibold text-slate-900">Notifications</h2>
              {unreadCount > 0 && (
                <span className="text-[11px] font-mono tabular-nums text-brand-800 bg-brand-100 px-1.5 py-0.5 rounded">
                  {unreadCount} new
                </span>
              )}
            </div>
            <button
              type="button"
              disabled={unreadCount === 0 || markAllReadMutation.isPending}
              onClick={() => markAllReadMutation.mutate()}
              className="inline-flex items-center gap-1 text-xs font-medium text-brand-700 hover:text-brand-800 disabled:text-slate-400 disabled:cursor-not-allowed whitespace-nowrap"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              Mark all read
            </button>
          </div>

          <div className="max-h-96 overflow-y-auto divide-y divide-slate-100">
            {isLoading ? (
              <div className="p-4 space-y-3">
                {[1, 2, 3].map((i) => (
                  <div key={i} className="space-y-1.5 animate-pulse">
                    <div className="h-3.5 w-2/3 bg-slate-200 rounded" />
                    <div className="h-3 w-full bg-slate-100 rounded" />
                  </div>
                ))}
              </div>
            ) : items.length === 0 ? (
              <div className="px-4 py-10 text-center space-y-1">
                <Bell className="w-6 h-6 text-slate-300 mx-auto" />
                <p className="text-xs font-medium text-slate-700">No notifications yet</p>
                <p className="text-[11px] text-slate-500">
                  Document uploads, partner picks, and expiry alerts appear here.
                </p>
              </div>
            ) : (
              items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelect(item)}
                  className={`w-full text-left px-4 py-3 flex items-start gap-3 transition-colors hover:bg-slate-50 ${
                    !item.isRead ? 'bg-brand-50/45' : 'bg-white'
                  }`}
                >
                  <div className="mt-0.5">
                    <NotificationIcon type={item.type} />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        className={`text-xs leading-snug ${
                          !item.isRead ? 'font-semibold text-slate-900' : 'font-medium text-slate-800'
                        }`}
                      >
                        {item.title}
                      </p>
                      {!item.isRead && (
                        <span
                          className="w-2 h-2 rounded-full bg-[#9f8e3e] shrink-0 mt-1"
                          aria-label="Unread"
                        />
                      )}
                    </div>
                    <p className="text-xs text-slate-600 mt-0.5 line-clamp-2 leading-relaxed">
                      {item.message}
                    </p>
                    <p className="text-[11px] text-slate-400 font-mono tabular-nums mt-1">
                      {formatDateTime(item.createdAt)}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
