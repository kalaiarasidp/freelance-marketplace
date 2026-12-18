import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ExternalLink, Pencil, Undo2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../../api/client';
import type { Proposal } from '../../api/types';
import { formatPaiseToInr } from '../../utils/money';
import { Badge } from '../ui/Badge';
import { ErrorState } from '../ui/ErrorState';
import { EditProposalForm } from './EditProposalForm';

const STATUS_TONE: Record<Proposal['status'], 'neutral' | 'indigo' | 'emerald' | 'rose' | 'amber'> = {
  pending: 'neutral',
  shortlisted: 'indigo',
  accepted: 'emerald',
  rejected: 'rose',
  withdrawn: 'amber',
};

export function MyProposalCard({ proposal }: { proposal: Proposal }): React.ReactElement {
  const queryClient = useQueryClient();
  const [editing, setEditing] = useState(false);

  const withdrawMutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.PATCH('/proposals/{id}/withdraw', {
        params: { path: { id: proposal._id } },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      setEditing(false);
      await queryClient.invalidateQueries({ queryKey: ['my-proposals'] });
    },
  });

  const canEdit = proposal.status === 'pending';
  const canWithdraw = proposal.status === 'pending' || proposal.status === 'shortlisted';

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={STATUS_TONE[proposal.status]}>{proposal.status}</Badge>
          <span className="text-sm font-semibold text-slate-900">
            {formatPaiseToInr(proposal.bidPaise)}
          </span>
          <span className="text-xs text-slate-500">· {proposal.estimatedDays} days</span>
        </div>

        <Link
          to={`/projects/${proposal.projectId}`}
          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-500"
        >
          View project
          <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      <p className="mt-3 text-sm text-slate-700">{proposal.coverLetter}</p>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
        <span className="text-xs text-slate-400">
          Submitted {new Date(proposal.createdAt).toLocaleDateString()}
        </span>

        {(canEdit || canWithdraw) && (
          <div className="flex gap-2">
            {canEdit && (
              <button
                type="button"
                onClick={() => setEditing((v) => !v)}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                {editing ? 'Close editor' : 'Edit bid'}
              </button>
            )}

            {canWithdraw && (
              <button
                type="button"
                disabled={withdrawMutation.isPending}
                onClick={() => withdrawMutation.mutate()}
                className="inline-flex items-center gap-1 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800 hover:bg-amber-100 disabled:opacity-60"
              >
                <Undo2 className="h-3.5 w-3.5" aria-hidden="true" />
                {withdrawMutation.isPending ? 'Withdrawing...' : 'Withdraw'}
              </button>
            )}
          </div>
        )}
      </div>

      {withdrawMutation.isError && (
        <div className="mt-3">
          <ErrorState title="Could not withdraw proposal" error={withdrawMutation.error} />
        </div>
      )}

      {editing && canEdit && (
        <EditProposalForm proposal={proposal} onDone={() => setEditing(false)} />
      )}
    </div>
  );
}
