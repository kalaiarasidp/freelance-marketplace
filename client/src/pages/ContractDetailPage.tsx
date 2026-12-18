import React from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, CheckCircle2, ExternalLink, History } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../api/client';
import type { Contract } from '../api/types';
import { ContractChatPanel } from '../components/contracts/ContractChatPanel';
import { ContractDisputePanel } from '../components/contracts/ContractDisputePanel';
import { ContractReviewsPanel } from '../components/contracts/ContractReviewsPanel';
import { CreateMilestonesForm } from '../components/contracts/CreateMilestonesForm';
import { MilestoneCard } from '../components/contracts/MilestoneCard';
import { PaymentPanel } from '../components/contracts/PaymentPanel';
import { ReputationCard } from '../components/reviews/ReputationCard';
import { Badge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { useAuth } from '../context/AuthContext';
import { formatPaiseToInr } from '../utils/money';

const CONTRACT_STATUS_TONE: Record<Contract['status'], 'indigo' | 'emerald' | 'amber' | 'rose'> = {
  active: 'indigo',
  completed: 'emerald',
  disputed: 'amber',
  cancelled: 'rose',
};

export function ContractDetailPage(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const queryClient = useQueryClient();

  const contractQuery = useQuery({
    queryKey: ['contract', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await apiClient.GET('/contracts/{id}', {
        params: { path: { id: id! } },
      });
      return unwrapApiResponse(res);
    },
  });

  const milestonesQuery = useQuery({
    queryKey: ['contract-milestones', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await apiClient.GET('/contracts/{contractId}/milestones', {
        params: { path: { contractId: id! } },
      });
      return unwrapApiResponse(res);
    },
  });

  const completeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiClient.PATCH('/contracts/{id}/complete', {
        params: { path: { id: id! } },
        body: { reason: 'Client marked contract completed' },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['contract', id] }),
        queryClient.invalidateQueries({ queryKey: ['my-contracts'] }),
      ]);
    },
  });

  if (contractQuery.isLoading) {
    return <LoadingState message="Loading contract workspace..." />;
  }

  if (contractQuery.isError || !contractQuery.data) {
    return (
      <div className="space-y-4">
        <Link
          to="/contracts"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to contracts
        </Link>
        <ErrorState
          title="Could not load contract"
          error={contractQuery.error}
          onRetry={() => void contractQuery.refetch()}
        />
      </div>
    );
  }

  const contract = contractQuery.data.data.contract;
  const milestones = milestonesQuery.data?.data.milestones ?? [];
  const isClientOwner = user?._id === contract.clientId;
  const isAssignedFreelancer = user?._id === contract.freelancerId;
  const isParty = isClientOwner || isAssignedFreelancer;
  const counterpartId = isClientOwner ? contract.freelancerId : contract.clientId;

  return (
    <div className="space-y-8">
      <Link
        to="/contracts"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to contracts
      </Link>

      <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={CONTRACT_STATUS_TONE[contract.status]}>{contract.status}</Badge>
              <span className="font-mono text-xs text-slate-400">#{contract._id}</span>
            </div>
            <h1 className="text-2xl font-bold text-slate-900">
              Contract Value: {formatPaiseToInr(contract.agreedPaise)}
            </h1>
            {contract.gigOrder && (
              <div className="space-y-1 break-words py-2 text-sm">
                <h2 className="font-semibold">{contract.gigOrder.title}</h2>
                <p className="text-indigo-700">Delivery due {new Date(contract.gigOrder.dueAt).toLocaleString()}</p>
                <p className="whitespace-pre-wrap">{contract.gigOrder.brief}</p>
              </div>
            )}
            <p className="text-xs text-slate-500">
              Client {contract.clientId.slice(-6)} · Freelancer {contract.freelancerId.slice(-6)} ·{' '}
              <Link
                to={`/projects/${contract.projectId}`}
                className="inline-flex items-center gap-1 font-medium text-indigo-600 hover:underline"
              >
                View project
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </Link>
            </p>
          </div>

          {isClientOwner && contract.status === 'active' && (
            <button
              type="button"
              disabled={completeMutation.isPending}
              onClick={() => completeMutation.mutate()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700 disabled:opacity-60"
            >
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
              {completeMutation.isPending ? 'Completing...' : 'Complete Contract'}
            </button>
          )}
        </div>

        {completeMutation.isError && (
          <ErrorState title="Could not complete contract" error={completeMutation.error} />
        )}
      </section>

      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900">Milestones</h2>
          <span className="text-xs text-slate-500">{milestones.length} configured</span>
        </div>

        {milestonesQuery.isLoading ? (
          <LoadingState message="Loading milestones..." />
        ) : milestonesQuery.isError ? (
          <ErrorState
            title="Could not load milestones"
            error={milestonesQuery.error}
            onRetry={() => void milestonesQuery.refetch()}
          />
        ) : milestones.length === 0 ? (
          isClientOwner && contract.status === 'active' ? (
            <CreateMilestonesForm
              contractId={contract._id}
              agreedPaise={contract.agreedPaise}
            />
          ) : (
            <EmptyState
              title="No milestones defined yet"
              description="The client has not split this contract into milestones yet."
            />
          )
        ) : (
          <div className="space-y-3">
            {milestones.map((ms) => (
              <MilestoneCard
                key={ms._id}
                milestone={ms}
                contractStatus={contract.status}
                isClientOwner={isClientOwner}
                isAssignedFreelancer={isAssignedFreelancer}
              />
            ))}
          </div>
        )}
      </section>

      <PaymentPanel
        key={contract._id}
        contract={contract}
        milestones={milestones}
        isClientOwner={isClientOwner && ['active', 'completed'].includes(contract.status)}
      />

      <ContractDisputePanel
        contractId={contract._id}
        contractStatus={contract.status}
        isParty={isParty}
      />

      <ContractReviewsPanel
        contractId={contract._id}
        contractStatus={contract.status}
        isParty={isParty}
      />

      <ReputationCard userId={counterpartId} label="Counterparty Verified Reputation" />

      {isParty && (
        <ContractChatPanel
          key={contract._id}
          contractId={contract._id}
          clientId={contract.clientId}
          freelancerId={contract.freelancerId}
        />
      )}

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-slate-500" aria-hidden="true" />
          <h2 className="text-base font-semibold text-slate-900">Contract State History</h2>
        </div>
        <ul className="space-y-2 text-xs text-slate-600">
          {contract.history.map((entry, idx) => (
            <li key={idx} className="rounded-lg bg-slate-50 px-3 py-2">
              <strong>{entry.fromStatus ?? 'null'}</strong> → <strong>{entry.toStatus}</strong> by{' '}
              <span className="font-medium">{entry.changedByRole}</span>
              {entry.reason ? ` — ${entry.reason}` : ''} (
              {new Date(entry.changedAt).toLocaleString()})
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
