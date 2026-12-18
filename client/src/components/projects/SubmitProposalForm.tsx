import React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { apiClient, unwrapApiResponse } from '../../api/client';
import { ErrorState } from '../ui/ErrorState';
import { FormField } from '../ui/FormField';

const proposalSchema = z.object({
  coverLetter: z
    .string()
    .trim()
    .min(20, 'Cover letter must be at least 20 characters')
    .max(2000),
  bidInr: z.coerce.number().int('Enter a whole rupee amount').min(1, 'Minimum bid is ₹1'),
  estimatedDays: z.coerce.number().int().min(1, 'At least 1 day').max(365, 'Max 365 days'),
});

type ProposalFormValues = z.infer<typeof proposalSchema>;

export function SubmitProposalForm({ projectId }: { projectId: string }): React.ReactElement {
  const queryClient = useQueryClient();
  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ProposalFormValues>({
    resolver: zodResolver(proposalSchema),
    defaultValues: { coverLetter: '', bidInr: 10000, estimatedDays: 14 },
  });

  const mutation = useMutation({
    mutationFn: async (values: ProposalFormValues) => {
      const res = await apiClient.POST('/projects/{projectId}/proposals', {
        params: { path: { projectId } },
        body: {
          coverLetter: values.coverLetter,
          bidPaise: Math.round(values.bidInr * 100),
          estimatedDays: values.estimatedDays,
        },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['my-proposals'] });
    },
  });

  if (mutation.isSuccess) {
    return (
      <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-6 text-emerald-900">
        <div className="flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
          <h2 className="text-base font-semibold">Proposal submitted</h2>
        </div>
        <p className="mt-1 text-sm text-emerald-800">
          Your bid is now pending review by the client.
        </p>
      </section>
    );
  }

  return (
    <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <h2 className="text-lg font-semibold text-slate-900">Submit a Proposal</h2>
      <p className="mt-1 text-sm text-slate-600">
        Tell the client how you’ll approach the work and what you’ll charge.
      </p>

      {mutation.isError && (
        <div className="mt-4">
          <ErrorState title="Could not submit proposal" error={mutation.error} />
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit((v) => mutation.mutate(v))(e)}
        className="mt-5 space-y-4"
      >
        <FormField
          id="coverLetter"
          label="Cover letter"
          error={errors.coverLetter?.message}
          hint="Minimum 20 characters explaining relevant experience and approach."
        >
          <textarea
            id="coverLetter"
            rows={4}
            {...register('coverLetter')}
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            placeholder="What would you do first? Share a similar project you’ve worked on."
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="bidInr" label="Proposed bid (INR)" error={errors.bidInr?.message}>
            <input
              id="bidInr"
              type="number"
              {...register('bidInr')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </FormField>

          <FormField
            id="estimatedDays"
            label="Estimated delivery (days)"
            error={errors.estimatedDays?.message}
          >
            <input
              id="estimatedDays"
              type="number"
              {...register('estimatedDays')}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </FormField>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={mutation.isPending}
            className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {mutation.isPending ? 'Submitting...' : 'Send Proposal'}
          </button>
        </div>
      </form>
    </section>
  );
}
