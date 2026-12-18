import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FileCheck2, FolderSearch } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../api/client';
import type { Proposal } from '../api/types';
import { MyProposalCard } from '../components/proposals/MyProposalCard';
import { EmptyState } from '../components/ui/EmptyState';
import { ErrorState } from '../components/ui/ErrorState';
import { CardSkeletonList } from '../components/ui/LoadingState';

type ProposalTab = 'all' | Proposal['status'];

const TABS: ReadonlyArray<{ id: ProposalTab; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'pending', label: 'Pending' },
  { id: 'shortlisted', label: 'Shortlisted' },
  { id: 'accepted', label: 'Accepted' },
  { id: 'rejected', label: 'Rejected' },
  { id: 'withdrawn', label: 'Withdrawn' },
];

export function MyProposalsPage(): React.ReactElement {
  const [tab, setTab] = useState<ProposalTab>('all');

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['my-proposals'],
    queryFn: async () => {
      const res = await apiClient.GET('/proposals/mine');
      return unwrapApiResponse(res);
    },
  });

  const allProposals = data?.data.proposals ?? [];
  const filtered = tab === 'all' ? allProposals : allProposals.filter((p) => p.status === tab);

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Proposals</h1>
          <p className="mt-1 text-sm text-slate-600">
            Track proposal statuses, revise pending bids, or withdraw from open projects.
          </p>
        </div>

        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700"
        >
          <FolderSearch className="h-4 w-4" aria-hidden="true" />
          Browse Projects
        </Link>
      </div>

      <div className="flex flex-wrap gap-2 border-b border-slate-200 pb-3">
        {TABS.map((item) => {
          const active = tab === item.id;
          const count =
            item.id === 'all'
              ? allProposals.length
              : allProposals.filter((p) => p.status === item.id).length;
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
          title="Could not load proposals"
          error={error}
          onRetry={() => void refetch()}
        />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={<FileCheck2 className="h-6 w-6" aria-hidden="true" />}
          title={tab === 'all' ? 'No proposals submitted yet' : `No ${tab} proposals`}
          description="Explore open projects to submit a bid with your proposed budget and timeline."
          action={
            <Link
              to="/projects"
              className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
            >
              Find projects
            </Link>
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((proposal) => (
            <MyProposalCard key={proposal._id} proposal={proposal} />
          ))}
        </div>
      )}
    </div>
  );
}
