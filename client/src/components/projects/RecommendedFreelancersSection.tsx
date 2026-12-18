import { skillLabel } from '../../constants/skills';
import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Clock, Gauge, Sparkles } from 'lucide-react';
import { apiClient, unwrapApiResponse } from '../../api/client';
import { formatPaiseToInr } from '../../utils/money';
import { Badge } from '../ui/Badge';
import { EmptyState } from '../ui/EmptyState';
import { ErrorState } from '../ui/ErrorState';
import { LoadingState } from '../ui/LoadingState';

interface FactorBreakdown {
  skillCoverage: number;
  experienceRelevance: number;
  reputation: number;
  availability: number;
  budgetCompatibility: number;
  deliveryHistory: number;
}

interface RecommendedItem {
  freelancer: {
    userId: string;
    name?: string;
    availability?: string;
    ratePaise?: number;
    weeklyCapacityHours?: number;
    activeWorkloadHours?: number;
  };
  match: {
    score: number;
    factorBreakdown?: FactorBreakdown;
    matchedSkills?: string[];
    missingSkills?: string[];
    explanation: string;
  };
  feasibility: {
    status: 'feasible' | 'at_risk' | 'unrealistic';
    estimatedEffortHours?: number;
    estimatedCostPaise?: number;
    freeWeeklyHours?: number;
    daysRemaining?: number;
    availableHoursBeforeDeadline?: number;
    reasons?: string[];
    suggestions?: string[];
  };
}

const FEASIBILITY_TONE: Record<'feasible' | 'at_risk' | 'unrealistic', 'emerald' | 'amber' | 'rose'> = {
  feasible: 'emerald',
  at_risk: 'amber',
  unrealistic: 'rose',
};

const FACTOR_LABELS: Array<{ key: keyof FactorBreakdown; label: string }> = [
  { key: 'skillCoverage', label: 'Skills' },
  { key: 'experienceRelevance', label: 'Experience' },
  { key: 'reputation', label: 'Reputation' },
  { key: 'availability', label: 'Availability' },
  { key: 'budgetCompatibility', label: 'Budget fit' },
  { key: 'deliveryHistory', label: 'Delivery' },
];

export function RecommendedFreelancersSection({
  projectId,
}: {
  projectId: string;
}): React.ReactElement {
  const [page, setPage] = useState(1);

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['project-recommendations', projectId, page],
    queryFn: async () => {
      const res = await apiClient.GET('/projects/{projectId}/recommended-freelancers', {
        params: { path: { projectId }, query: { page, limit: 5 } },
      });
      return unwrapApiResponse(res);
    },
  });

  const items = (data?.data ?? []) as unknown as RecommendedItem[];
  const pagination = data?.pagination;

  return (
    <section className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Sparkles className="h-5 w-5 text-indigo-600" aria-hidden="true" />
          <h2 className="text-lg font-semibold text-slate-900">
            Matching Recommendations & Feasibility
          </h2>
        </div>
        {pagination && (
          <span className="text-xs text-slate-500">{pagination.total} ranked candidates</span>
        )}
      </div>

      {isLoading ? (
        <LoadingState message="Finding freelancers who fit your project…" />
      ) : isError ? (
        <ErrorState
          title="Could not load recommendations"
          error={error}
          onRetry={() => void refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No freelancer matches yet"
          description="No freelancer profiles currently exist to rank against this project."
        />
      ) : (
        <div className="space-y-4">
          {items.map((item) => {
            const breakdown = item.match.factorBreakdown;
            const feas = item.feasibility;

            return (
              <div
                key={item.freelancer.userId}
                className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-semibold text-slate-900">
                      {item.freelancer.name ?? `Freelancer ${item.freelancer.userId.slice(-6)}`}
                    </span>
                    <Badge tone="indigo">{Math.round(item.match.score * 100)}% match</Badge>
                    <Badge tone={FEASIBILITY_TONE[feas.status]}>
                      {feas.status.replace('_', ' ')}
                    </Badge>
                  </div>

                  {item.freelancer.ratePaise !== undefined && (
                    <span className="text-xs font-medium text-slate-600">
                      Rate: {formatPaiseToInr(item.freelancer.ratePaise)}/hr
                    </span>
                  )}
                </div>

                <p className="text-sm text-slate-700">{item.match.explanation}</p>

                {breakdown && (
                  <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-6">
                    {FACTOR_LABELS.map(({ key, label }) => {
                      const pct = Math.round((breakdown[key] ?? 0) * 100);
                      return (
                        <div key={key} className="rounded-lg bg-slate-50 p-2">
                          <div className="flex justify-between text-[11px] font-medium text-slate-600">
                            <span>{label}</span>
                            <span>{pct}%</span>
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                            <div
                              className="h-full rounded-full bg-indigo-600"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex flex-wrap gap-1.5">
                  {item.match.matchedSkills?.map((skill) => (
                    <Badge key={skill} tone="emerald">
                      +{skillLabel(skill)}
                    </Badge>
                  ))}
                  {item.match.missingSkills?.map((skill) => (
                    <Badge key={skill} tone="neutral">
                      missing: {skillLabel(skill)}
                    </Badge>
                  ))}
                </div>

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-700">
                  <div className="flex flex-wrap items-center gap-4 font-medium text-slate-800">
                    <span className="inline-flex items-center gap-1">
                      <Gauge className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                      Feasibility: {feas.status.replace('_', ' ')}
                    </span>
                    {feas.estimatedEffortHours !== undefined && (
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
                        Est. {feas.estimatedEffortHours}h effort vs{' '}
                        {Math.round(feas.availableHoursBeforeDeadline ?? 0)}h available (
                        {feas.freeWeeklyHours ?? 0}h/wk free)
                      </span>
                    )}
                    {feas.estimatedCostPaise !== undefined && (
                      <span>Est. cost: {formatPaiseToInr(feas.estimatedCostPaise)}</span>
                    )}
                  </div>

                  {feas.reasons && feas.reasons.length > 0 && (
                    <ul className="mt-2 list-disc space-y-0.5 pl-4 text-slate-600">
                      {feas.reasons.map((reason, idx) => (
                        <li key={idx}>{reason}</li>
                      ))}
                    </ul>
                  )}

                  {feas.suggestions && feas.suggestions.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <span className="font-medium text-slate-600">Suggestions:</span>
                      {feas.suggestions.map((suggestion) => (
                        <Badge key={suggestion} tone="amber">
                          {suggestion.replace(/_/g, ' ')}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {pagination && (pagination.hasPrev || pagination.hasNext) && (
            <div className="flex items-center justify-between pt-1 text-xs text-slate-500">
              <span>
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={!pagination.hasPrev}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={!pagination.hasNext}
                  onClick={() => setPage((p) => p + 1)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 font-medium text-slate-700 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
