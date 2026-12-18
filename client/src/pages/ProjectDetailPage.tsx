import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../api/client';
import { ClientProjectProposals } from '../components/projects/ClientProjectProposals';
import { ProjectOverviewCard } from '../components/projects/ProjectOverviewCard';
import { RecommendedFreelancersSection } from '../components/projects/RecommendedFreelancersSection';
import { SubmitProposalForm } from '../components/projects/SubmitProposalForm';
import { MyProposalCard } from '../components/proposals/MyProposalCard';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { useAuth } from '../context/AuthContext';

export function ProjectDetailPage(): React.ReactElement {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();

  const { data, isLoading, isError, error, refetch } = useQuery({
    queryKey: ['project', id],
    enabled: Boolean(id),
    queryFn: async () => {
      const res = await apiClient.GET('/projects/{id}', {
        params: { path: { id: id! } },
      });
      return unwrapApiResponse(res);
    },
  });

  const myProposalsQuery = useQuery({
    queryKey: ['my-proposals'],
    enabled: user?.role === 'freelancer',
    queryFn: async () => {
      const res = await apiClient.GET('/proposals/mine');
      return unwrapApiResponse(res);
    },
  });

  if (isLoading) {
    return <LoadingState message="Loading project details..." />;
  }

  if (isError || !data) {
    return (
      <div className="space-y-4">
        <Link
          to="/projects"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to projects
        </Link>
        <ErrorState
          title="Could not load project"
          error={error}
          onRetry={() => void refetch()}
        />
      </div>
    );
  }

  const project = data.data.project;
  const isOwner = user?._id === project.clientId;
  const canViewProposals = isOwner || user?.role === 'admin';
  const existingProposal =
    user?.role === 'freelancer'
      ? myProposalsQuery.data?.data.proposals.find((p) => p.projectId === project._id)
      : undefined;
  const canSubmitProposal =
    user?.role === 'freelancer' && project.status === 'open' && !existingProposal;

  return (
    <div className="space-y-8">
      <Link
        to="/projects"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />
        Back to projects
      </Link>

      <ProjectOverviewCard project={project} isOwner={isOwner} />

      {existingProposal && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-slate-900">Your Proposal</h2>
          <MyProposalCard proposal={existingProposal} />
        </section>
      )}

      {canSubmitProposal && <SubmitProposalForm projectId={project._id} />}

      {canViewProposals && (
        <ClientProjectProposals projectId={project._id} isOwner={isOwner} />
      )}

      {isOwner && project.status === 'open' && (
        <RecommendedFreelancersSection projectId={project._id} />
      )}
    </div>
  );
}
