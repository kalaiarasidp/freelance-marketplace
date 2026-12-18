import React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../api/client';
import { ProjectApiPayload, ProjectForm } from '../components/projects/ProjectForm';

export function CreateProjectPage(): React.ReactElement {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const mutation = useMutation({
    mutationFn: async (payload: ProjectApiPayload) => {
      const res = await apiClient.POST('/projects', { body: payload });
      return unwrapApiResponse(res);
    },
    onSuccess: async (data) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['projects'] }),
        queryClient.invalidateQueries({ queryKey: ['my-projects'] }),
      ]);
      navigate(`/projects/${data.data.project._id}`);
    },
  });

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">What do you need help with?</h1>
        <p className="mt-1 text-sm text-slate-600">
          Give your project a short title, then describe what you’d like someone to deliver.
        </p>
      </div>

      <ProjectForm
        submitLabel="Publish project"
        submittingLabel="Publishing..."
        isSubmitting={mutation.isPending}
        error={mutation.error}
        onCancel={() => navigate('/my-projects')}
        onSubmitPayload={(payload) => mutation.mutate(payload)}
      />
    </div>
  );
}
