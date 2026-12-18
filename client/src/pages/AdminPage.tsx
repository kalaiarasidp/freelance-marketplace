import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Gavel, ScrollText } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../api/client';
import type { Dispute } from '../api/types';
import { Badge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';

type DisputeOutcome = NonNullable<Dispute['outcome']>;

function ResolveDisputeForm({
  disputeId,
  onResolved,
}: {
  disputeId: string;
  onResolved: () => Promise<void>;
}): React.ReactElement {
  const [outcome, setOutcome] = useState<DisputeOutcome>('release_to_freelancer');
  const [notes, setNotes] = useState('');

  const mutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.POST('/disputes/{id}/resolve', {
        params: { path: { id: disputeId } },
        body: { outcome, resolutionNotes: notes.trim() },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      setNotes('');
      await onResolved();
    },
  });

  return (
    <div className="mt-3 space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
      {mutation.isError && <ErrorState title="Could not resolve dispute" error={mutation.error} />}
      <div className="grid gap-2 sm:grid-cols-3">
        <select
          aria-label="Resolution outcome"
          value={outcome}
          onChange={(e) => setOutcome(e.target.value as DisputeOutcome)}
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5"
        >
          <option value="release_to_freelancer">Release to freelancer (resume)</option>
          <option value="resume_contract">Resume contract</option>
          <option value="refund_to_client">Refund to client (cancel)</option>
          <option value="cancel_contract">Cancel contract</option>
        </select>

        <input
          type="text"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder="Resolution notes (min 5 chars)..."
          className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 sm:col-span-2"
        />
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          disabled={mutation.isPending || notes.trim().length < 5}
          onClick={() => mutation.mutate()}
          className="rounded-lg bg-slate-900 px-3.5 py-1.5 font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
        >
          {mutation.isPending ? 'Resolving...' : 'Resolve Dispute'}
        </button>
      </div>
    </div>
  );
}

export function AdminPage(): React.ReactElement {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<'disputes' | 'audit'>('disputes');
  const [statusFilter, setStatusFilter] = useState<'all' | Dispute['status']>('all');

  const disputesQuery = useQuery({
    queryKey: ['admin-disputes', statusFilter],
    queryFn: async () => {
      const res = await apiClient.GET('/disputes', {
        params: {
          query: statusFilter === 'all' ? {} : { status: statusFilter },
        },
      });
      return unwrapApiResponse(res);
    },
  });

  const auditQuery = useQuery({
    queryKey: ['admin-audit-logs'],
    enabled: tab === 'audit',
    queryFn: async () => {
      const res = await apiClient.GET('/audit-logs', {
        params: { query: { limit: 50 } },
      });
      return unwrapApiResponse(res);
    },
  });

  const refreshAdminViews = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['admin-disputes'] }),
      queryClient.invalidateQueries({ queryKey: ['admin-audit-logs'] }),
    ]);
  };

  const disputes = disputesQuery.data?.data.disputes ?? [];
  const logs = auditQuery.data?.data.logs ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Admin Moderation</h1>
          <p className="mt-1 text-xs text-slate-600">
            Resolve contract disputes and inspect the append-only audit trail.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setTab('disputes')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              tab === 'disputes'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-300 bg-white text-slate-700'
            }`}
          >
            <Gavel className="h-3.5 w-3.5" aria-hidden="true" />
            Disputes ({disputes.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold ${
              tab === 'audit'
                ? 'bg-slate-900 text-white'
                : 'border border-slate-300 bg-white text-slate-700'
            }`}
          >
            <ScrollText className="h-3.5 w-3.5" aria-hidden="true" />
            Audit Logs
          </button>
        </div>
      </div>

      {tab === 'disputes' ? (
        <div className="space-y-4">
          <div className="flex gap-2">
            {(['all', 'open', 'under_review', 'resolved'] as const).map((status) => (
              <button
                key={status}
                type="button"
                onClick={() => setStatusFilter(status)}
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  statusFilter === status
                    ? 'bg-indigo-600 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200'
                }`}
              >
                {status.replace('_', ' ')}
              </button>
            ))}
          </div>

          {disputesQuery.isLoading ? (
            <LoadingState message="Loading disputes..." />
          ) : disputesQuery.isError ? (
            <ErrorState
              title="Could not load disputes"
              error={disputesQuery.error}
              onRetry={() => void disputesQuery.refetch()}
            />
          ) : disputes.length === 0 ? (
            <EmptyState
              title="No disputes match filter"
              description="Submitted contract disputes appear here for resolution."
            />
          ) : (
            <div className="space-y-3">
              {disputes.map((d) => (
                <div
                  key={d._id}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2">
                      <Badge
                        tone={
                          d.status === 'resolved'
                            ? 'emerald'
                            : d.status === 'under_review'
                              ? 'amber'
                              : 'rose'
                        }
                      >
                        {d.status.replace('_', ' ')}
                      </Badge>
                      <span>Opened by {d.openedByRole}</span>
                      <span>· {d.evidence.length} evidence entries</span>
                    </div>
                    <Link
                      to={`/contracts/${d.contractId}`}
                      className="font-mono text-indigo-600 hover:underline"
                    >
                      Contract #{d.contractId.slice(-8)}
                    </Link>
                  </div>

                  <p className="mt-2 text-sm text-slate-900">{d.reason}</p>

                  {d.status === 'resolved' && d.outcome ? (
                    <p className="mt-2 text-xs font-medium text-emerald-700">
                      Resolved ({d.outcome}): {d.resolutionNotes}
                    </p>
                  ) : (
                    <ResolveDisputeForm disputeId={d._id} onResolved={refreshAdminViews} />
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      ) : auditQuery.isLoading ? (
        <LoadingState message="Loading immutable audit logs..." />
      ) : auditQuery.isError ? (
        <ErrorState
          title="Could not load audit logs"
          error={auditQuery.error}
          onRetry={() => void auditQuery.refetch()}
        />
      ) : logs.length === 0 ? (
        <EmptyState
          title="No audit events yet"
          description="Important actions (contracts, payments, disputes, reviews, uploads) are logged here."
        />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
          <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
            <thead className="bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-2.5">Timestamp</th>
                <th className="px-4 py-2.5">Action</th>
                <th className="px-4 py-2.5">Actor</th>
                <th className="px-4 py-2.5">Entity</th>
                <th className="px-4 py-2.5">Request ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {logs.map((entry) => (
                <tr key={entry._id}>
                  <td className="whitespace-nowrap px-4 py-2.5 text-slate-500">
                    {new Date(entry.timestamp).toLocaleString()}
                  </td>
                  <td className="px-4 py-2.5 font-mono font-semibold text-slate-900">
                    {entry.action}
                  </td>
                  <td className="px-4 py-2.5">
                    {entry.actorRole} ({entry.actorId.slice(-6)})
                  </td>
                  <td className="px-4 py-2.5 font-mono">
                    {entry.entityType}:{entry.entityId.slice(-8)}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-slate-500">
                    {entry.requestId.slice(0, 14)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
