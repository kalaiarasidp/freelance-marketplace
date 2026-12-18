import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Check, CheckCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../../api/client';
import type { AppNotification } from '../../api/types';
import { useSocket } from '../../context/SocketContext';
import { EmptyState } from '../ui/EmptyState';
import { ErrorState } from '../ui/ErrorState';
import { LoadingState } from '../ui/LoadingState';

function resolveNotificationTarget(notif: AppNotification): string | null {
  const meta = notif.metadata;
  if (!meta) return null;
  if (typeof meta['contractId'] === 'string') {
    return `/contracts/${meta['contractId']}`;
  }
  if (typeof meta['projectId'] === 'string') {
    return `/projects/${meta['projectId']}`;
  }
  return null;
}

export function NotificationBell(): React.ReactElement {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const queryClient = useQueryClient();
  const { connectionState } = useSocket();

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent): void => {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['notifications'],
    queryFn: async () => {
      const res = await apiClient.GET('/notifications', {
        params: { query: { page: 1, limit: 20 } },
      });
      return unwrapApiResponse(res);
    },
  });

  const markReadMutation = useMutation({
    mutationFn: async (notificationId: string) => {
      const res = await apiClient.PATCH('/notifications/{id}/read', {
        params: { path: { id: notificationId } },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const markAllVisibleRead = async (): Promise<void> => {
    const unread = (data?.data ?? []).filter((n) => !n.read);
    await Promise.all(unread.map((n) => markReadMutation.mutateAsync(n._id)));
  };

  const notifications = data?.data ?? [];
  const unreadCount = data?.pagination.unreadCount ?? notifications.filter((n) => !n.read).length;

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        aria-label={`Notifications (${unreadCount} unread)`}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition hover:bg-slate-50 hover:text-slate-900"
      >
        <Bell className="h-4 w-4" aria-hidden="true" />
        {unreadCount > 0 && (
          <span className="absolute -right-1.5 -top-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white ring-2 ring-white">
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Notifications panel"
          className="absolute right-0 mt-2 w-80 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-lg sm:w-96"
        >
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Notifications</h2>
              <span
                title={`Socket: ${connectionState}`}
                className={`h-2 w-2 rounded-full ${
                  connectionState === 'connected'
                    ? 'bg-emerald-500'
                    : connectionState === 'reconnecting'
                      ? 'bg-amber-500'
                      : 'bg-slate-300'
                }`}
              />
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                disabled={markReadMutation.isPending}
                onClick={() => void markAllVisibleRead()}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-500 disabled:opacity-60"
              >
                <CheckCheck className="h-3.5 w-3.5" aria-hidden="true" />
                Mark all read
              </button>
            )}
          </div>

          <div className="max-h-96 overflow-y-auto p-3">
            {isLoading ? (
              <LoadingState message="Loading notifications..." />
            ) : isError ? (
              <ErrorState
                title="Could not load notifications"
                error={error}
                onRetry={() => void refetch()}
              />
            ) : notifications.length === 0 ? (
              <EmptyState
                title="You're all caught up"
                description="Notifications from proposal updates and background jobs will appear here."
              />
            ) : (
              <ul className="space-y-2">
                {notifications.map((notif) => {
                  const target = resolveNotificationTarget(notif);
                  return (
                    <li
                      key={notif._id}
                      className={`rounded-lg border p-3 text-xs transition ${
                        notif.read
                          ? 'border-slate-100 bg-white text-slate-600'
                          : 'border-indigo-100 bg-indigo-50/50 text-slate-900'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            {!notif.read && (
                              <span
                                className="h-2 w-2 shrink-0 rounded-full bg-indigo-600"
                                aria-label="Unread"
                              />
                            )}
                            <p className="truncate font-semibold">{notif.title}</p>
                          </div>
                          <p className="mt-1 text-slate-600">{notif.body}</p>
                        </div>

                        {!notif.read && (
                          <button
                            type="button"
                            disabled={markReadMutation.isPending}
                            onClick={() => markReadMutation.mutate(notif._id)}
                            title="Mark as read"
                            className="shrink-0 rounded-md p-1 text-slate-400 hover:bg-white hover:text-indigo-600"
                          >
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        )}
                      </div>

                      <div className="mt-2 flex items-center justify-between text-[11px] text-slate-400">
                        <span>{new Date(notif.createdAt).toLocaleString()}</span>
                        {target && (
                          <Link
                            to={target}
                            onClick={() => setOpen(false)}
                            className="font-medium text-indigo-600 hover:underline"
                          >
                            Open →
                          </Link>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
