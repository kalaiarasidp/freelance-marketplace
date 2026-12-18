import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { Award, Star } from 'lucide-react';
import { apiClient, unwrapApiResponse } from '../../api/client';
import { Badge } from '../ui/Badge';
import { ErrorState } from '../ui/ErrorState';
import { LoadingState } from '../ui/LoadingState';

export function ReputationCard({
  userId,
  label = 'Verified Reputation',
}: {
  userId: string;
  label?: string;
}): React.ReactElement {
  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['user-reputation', userId],
    enabled: Boolean(userId),
    queryFn: async () => {
      const res = await apiClient.GET('/users/{userId}/reputation', {
        params: { path: { userId } },
      });
      return unwrapApiResponse(res).data;
    },
  });

  if (isLoading) {
    return <LoadingState message="Calculating Bayesian reputation..." />;
  }

  if (isError || !data) {
    return (
      <ErrorState
        title="Could not load reputation"
        error={error}
        onRetry={() => void refetch()}
      />
    );
  }

  const { reputation, reviewCount, avgRating } = data;
  const b = reputation.breakdown;

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Award className="h-5 w-5 text-indigo-600" aria-hidden="true" />
          <div>
            <h2 className="text-base font-semibold text-slate-900">{label}</h2>
            <p className="text-xs text-slate-500">
              Bayesian rating (prior C=10, m=3.5) + on-time delivery, cancellations & disputes
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Badge tone="indigo">Score: {reputation.score100.toFixed(1)} / 100</Badge>
          <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-700">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" aria-hidden="true" />
            {reviewCount > 0 ? `${avgRating.toFixed(2)} (${reviewCount} reviews)` : 'No reviews yet'}
          </span>
        </div>
      </div>

      <div className="grid gap-3 text-xs sm:grid-cols-4">
        <div className="rounded-lg bg-slate-50 p-3">
          <span className="text-slate-500">Bayesian Rating</span>
          <p className="mt-1 text-sm font-semibold text-slate-900">
            {b.bayesianRating.toFixed(2)} / 5.0
          </p>
        </div>

        <div className="rounded-lg bg-slate-50 p-3">
          <span className="text-slate-500">On-Time Rate</span>
          <p className="mt-1 text-sm font-semibold text-slate-900">
            {Math.round(b.onTimeRate * 100)}%
          </p>
        </div>

        <div className="rounded-lg bg-slate-50 p-3">
          <span className="text-slate-500">Reliability Factor</span>
          <p className="mt-1 text-sm font-semibold text-slate-900">
            {Math.round(b.reliabilityComponent * 100)}%
          </p>
        </div>

        <div className="rounded-lg bg-slate-50 p-3">
          <span className="text-slate-500">Dispute Standing</span>
          <p className="mt-1 text-sm font-semibold text-slate-900">
            {Math.round(b.disputeComponent * 100)}%
          </p>
        </div>
      </div>
    </section>
  );
}
