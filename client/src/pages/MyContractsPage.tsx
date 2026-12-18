import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Briefcase, ExternalLink, History } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../api/client';
import type { Contract } from '../api/types';
import { Badge } from '../components/ui/Badge';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { CardSkeletonList } from '../components/ui/LoadingState';
import { useAuth } from '../context/AuthContext';
import { formatPaiseToInr } from '../utils/money';

type ContractTab = 'all' | Contract['status'];

const TABS: ReadonlyArray<{ id: ContractTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'active', label: 'Active' },
  { id: 'completed', label: 'Completed' },
  { id: 'disputed', label: 'Disputed' },
  { id: 'cancelled', label: 'Cancelled' },
];

const STATUS_TONE: Record<Contract['status'], 'emerald' | 'indigo' | 'amber' | 'rose'> = {
  active: 'indigo',
  completed: 'emerald',
  disputed: 'amber',
  cancelled: 'rose',
};

export function MyContractsPage({ ordersOnly = false }: { ordersOnly?: boolean }): React.ReactElement {
  const { user } = useAuth();
  const [tab, setTab] = useState<ContractTab>('all');

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['my-contracts', user?._id, ordersOnly],
    queryFn: async () => {
      const res = ordersOnly ? await apiClient.GET('/orders') : await apiClient.GET('/contracts/mine');
      return unwrapApiResponse(res);
    },
  });

  const allContracts = data?.data.contracts ?? [];
  const filtered = tab === 'all' ? allContracts : allContracts.filter((c) => c.status === tab);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{ordersOnly ? 'Gig orders' : 'My Contracts'}</h1>
        <p className="mt-1 text-sm text-slate-600">
          Active, completed, and disputed agreements linked to your SkillBridge account.
        </p>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {TABS.map((item) => {
          const active = tab === item.id;
          const count =
            item.id === 'all'
              ? allContracts.length
              : allContracts.filter((c) => c.status === item.id).length;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition ${
                active
                  ? 'bg-indigo-600 text-white'
                  : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
              }`}
            >
              {item.label} ({count})
            </button>
          );
        })}
      </div>

      {isLoading ? (
        <CardSkeletonList count={3} />
      ) : isError ? (
        <ErrorState
          title="Could not load contracts"
          error={error}
          onRetry={() => void refetch()}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<Briefcase className="h-6 w-6" aria-hidden="true" />}
          title={ordersOnly ? 'No matching orders' : tab === 'all' ? 'No contracts yet' : `No ${tab} contracts`}
          description={
            ordersOnly ? 'Your gig orders will appear here.' : user?.role === 'freelancer'
              ? 'When a client accepts your proposal, your active contract appears here.'
              : 'Accepting a proposal on an open project creates an active contract here.'
          }
          action={
            <Link
              to={ordersOnly ? '/gigs' : '/projects'}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              {ordersOnly ? 'Browse gigs' : 'Browse projects'}
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((contract) => {
            const latestEntry = contract.history[contract.history.length - 1];
            const counterpartLabel =
              user?._id === contract.freelancerId
                ? `Client ${contract.clientId.slice(-6)}`
                : `Freelancer ${contract.freelancerId.slice(-6)}`;

            return (
              <div
                key={contract._id}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <Badge tone={STATUS_TONE[contract.status]}>{contract.status}</Badge>
                    {contract.gigOrder && <strong className="break-words">{contract.gigOrder.title}</strong>}
                    <span className="text-base font-semibold text-slate-900">
                      {formatPaiseToInr(contract.agreedPaise)}
                    </span>
                    <span className="font-mono text-xs text-slate-400">
                      #{contract._id.slice(-8)}
                    </span>
                  </div>

                  <div className="flex items-center gap-3">
                    <Link
                      to={`/contracts/${contract._id}`}
                      className="rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700"
                    >
                      Open contract
                    </Link>
                    <Link
                      to={`/projects/${contract.projectId}`}
                      className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 hover:text-indigo-600"
                    >
                      Project
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                  <span>Counterparty: {counterpartyLabelSafe(counterpartLabel)}</span>
                  <span>Created {new Date(contract.createdAt).toLocaleDateString()}</span>
                  {contract.gigOrder && <span>Due {new Date(contract.gigOrder.dueAt).toLocaleDateString()}</span>}
                </div>

                {latestEntry && (
                  <div className="mt-3 flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                    <History className="h-3.5 w-3.5 shrink-0 text-slate-400" aria-hidden="true" />
                    <span>
                      Latest: <strong>{latestEntry.toStatus}</strong>
                      {latestEntry.reason ? ` — ${latestEntry.reason}` : ''} (
                      {new Date(latestEntry.changedAt).toLocaleDateString()})
                    </span>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function counterpartyLabelSafe(label: string): string {
  return label;
}
