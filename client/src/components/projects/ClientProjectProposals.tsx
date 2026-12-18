import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, Check, CheckCircle2, Sparkles, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ApiClientError, apiClient, unwrapApiResponse } from '../../api/client';
import { formatPaiseToInr } from '../../utils/money';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { ErrorState } from '../ui/ErrorState';
import { LoadingState } from '../ui/LoadingState';

interface ClientProjectProposalsProps {
  projectId: string;
  isOwner: boolean;
}

const PROPOSAL_STATUS_TONE: Record<
  'pending' | 'shortlisted' | 'accepted' | 'rejected' | 'withdrawn',
  'neutral' | 'indigo' | 'emerald' | 'rose' | 'amber'
> = {
  pending: 'neutral',
  shortlisted: 'indigo',
  accepted: 'emerald',
  rejected: 'rose',
  withdrawn: 'amber',
};

export function ClientProjectProposals({
  projectId,
  isOwner,
}: ClientProjectProposalsProps): React.ReactElement {
  const queryClient = useQueryClient();
  const [acceptedContractId, setAcceptedContractId] = useState<string | null>(null);
  const [acceptConflict, setAcceptConflict] = useState<ApiClientError | null>(null);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['project-proposals', projectId],
    queryFn: async () => {
      const res = await apiClient.GET('/projects/{projectId}/proposals', {
        params: { path: { projectId } },
      });
      return unwrapApiResponse(res);
    },
  });

  const invalidateProjectViews = async (): Promise<void> => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['project-proposals', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['project', projectId] }),
      queryClient.invalidateQueries({ queryKey: ['projects'] }),
      queryClient.invalidateQueries({ queryKey: ['my-projects'] }),
    ]);
  };

  const shortlistMutation = useMutation({
    mutationFn: async (proposalId: string) => {
      const res = await apiClient.PATCH('/proposals/{id}/shortlist', {
        params: { path: { id: proposalId } },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: invalidateProjectViews,
  });

  const rejectMutation = useMutation({
    mutationFn: async (proposalId: string) => {
      const res = await apiClient.PATCH('/proposals/{id}/reject', {
        params: { path: { id: proposalId } },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: invalidateProjectViews,
  });

  const acceptMutation = useMutation({
    mutationFn: async (proposalId: string) => {
      setAcceptConflict(null);
      const res = await apiClient.PATCH('/proposals/{id}/accept', {
        params: { path: { id: proposalId } },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async (res) => {
      setAcceptedContractId(res.data.contract._id);
      await invalidateProjectViews();
    },
    onError: async (err) => {
      if (err instanceof ApiClientError && err.status === 409) {
        setAcceptConflict(err);
        await invalidateProjectViews();
      }
    },
  });

  const proposals = data?.data.proposals ?? [];
  const otherMutationError =
    shortlistMutation.error ??
    rejectMutation.error ??
    (acceptConflict ? null : acceptMutation.error);
  const anyPending =
    shortlistMutation.isPending || rejectMutation.isPending || acceptMutation.isPending;

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-slate-900">Submitted Proposals</h2>
        <span className="text-xs font-medium text-slate-500">{proposals.length} total</span>
      </div>

      {acceptedContractId && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-emerald-950"
        >
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" aria-hidden="true" />
          <div className="text-sm">
            <p className="font-semibold">Proposal accepted and contract activated</p>
            <p className="mt-0.5 text-emerald-800">
              Competing proposals have been rejected and contract{' '}
              <Link
                to={`/contracts/${acceptedContractId}`}
                className="font-mono font-semibold underline hover:text-emerald-950"
              >
                {acceptedContractId}
              </Link>{' '}
              is now active.
            </p>
          </div>
        </div>
      )}

      {acceptConflict && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-amber-950"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
          <div className="min-w-0 flex-1 text-sm">
            <p className="font-semibold">Proposal Acceptance Conflict (409)</p>
            <p className="mt-1 text-amber-900">
              {acceptConflict.message}. Only one proposal can win per project — another proposal
              may have just been accepted or the project status changed. The list below has been
              refreshed with the latest state.
            </p>
            {acceptConflict.requestId && (
              <p className="mt-1 font-mono text-xs text-amber-800">
                requestId: {acceptConflict.requestId}
              </p>
            )}
          </div>
        </div>
      )}

      {otherMutationError !== null && (
        <ErrorState title="Proposal action failed" error={otherMutationError} />
      )}

      {isLoading ? (
        <LoadingState message="Loading proposals..." />
      ) : isError ? (
        <ErrorState
          title="Failed to load proposals"
          error={error}
          onRetry={() => void refetch()}
        />
      ) : proposals.length === 0 ? (
        <EmptyState
          title="No proposals yet"
          description="Freelancers have not submitted bids on this project yet."
        />
      ) : (
        <div className="space-y-3">
          {proposals.map((proposal) => {
            const actionable =
              isOwner && (proposal.status === 'pending' || proposal.status === 'shortlisted');

            return (
              <div
                key={proposal._id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Badge tone={PROPOSAL_STATUS_TONE[proposal.status]}>{proposal.status}</Badge>
                    <span className="text-sm font-semibold text-slate-900">
                      {formatPaiseToInr(proposal.bidPaise)}
                    </span>
                    <span className="text-xs text-slate-500">· {proposal.estimatedDays} days</span>
                  </div>
                  <span className="font-mono text-xs text-slate-400">
                    Freelancer {proposal.freelancerId.slice(-6)}
                  </span>
                </div>

                <p className="mt-3 text-sm text-slate-700">{proposal.coverLetter}</p>

                {actionable && (
                  <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                    {proposal.status === 'pending' && (
                      <button
                        type="button"
                        disabled={anyPending}
                        onClick={() => shortlistMutation.mutate(proposal._id)}
                        className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 disabled:opacity-60"
                      >
                        <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                        Shortlist
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={anyPending}
                      onClick={() => acceptMutation.mutate(proposal._id)}
                      className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
                    >
                      <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      Accept & Create Contract
                    </button>

                    <button
                      type="button"
                      disabled={anyPending}
                      onClick={() => rejectMutation.mutate(proposal._id)}
                      className="inline-flex items-center gap-1 rounded-lg border border-rose-200 px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-60"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                      Reject
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
