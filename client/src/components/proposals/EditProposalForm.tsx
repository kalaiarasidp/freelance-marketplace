import React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { apiClient, unwrapApiResponse } from '../../api/client';
import type { Proposal } from '../../api/types';
import { ErrorState } from '../ui/ErrorState';
import { FormField } from '../ui/FormField';

const editProposalSchema = z.object({
  coverLetter: z
    .string()
    .trim()
    .min(20, 'Cover letter must be at least 20 characters')
    .max(2000),
  bidInr: z.coerce.number().int('Enter whole INR').min(1, 'Minimum bid is ₹1'),
  estimatedDays: z.coerce.number().int().min(1).max(365),
});

type EditProposalValues = z.infer<typeof editProposalSchema>;

interface EditProposalFormProps {
  proposal: Proposal;
  onDone: () => void;
}

export function EditProposalForm({
  proposal,
  onDone,
}: EditProposalFormProps): React.ReactElement {
  const queryClient = useQueryClient();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<EditProposalValues>({
    resolver: zodResolver(editProposalSchema),
    defaultValues: {
      coverLetter: proposal.coverLetter,
      bidInr: Math.max(1, Math.round(proposal.bidPaise / 100)),
      estimatedDays: proposal.estimatedDays,
    },
  });

  const mutation = useMutation({
    mutationFn: async (values: EditProposalValues) => {
      const res = await apiClient.PATCH('/proposals/{id}', {
        params: { path: { id: proposal._id } },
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
      onDone();
    },
  });

  return (
    <form
      onSubmit={(e) => void handleSubmit((v) => mutation.mutate(v))(e)}
      className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
    >
      {mutation.isError && <ErrorState title="Could not update proposal" error={mutation.error} />}

      <FormField
        id={`edit-cover-${proposal._id}`}
        label="Cover letter"
        error={errors.coverLetter?.message}
      >
        <textarea
          id={`edit-cover-${proposal._id}`}
          rows={3}
          {...register('coverLetter')}
          className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
        />
      </FormField>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id={`edit-bid-${proposal._id}`} label="Bid (INR)" error={errors.bidInr?.message}>
          <input
            id={`edit-bid-${proposal._id}`}
            type="number"
            {...register('bidInr')}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </FormField>

        <FormField
          id={`edit-days-${proposal._id}`}
          label="Estimated days"
          error={errors.estimatedDays?.message}
        >
          <input
            id={`edit-days-${proposal._id}`}
            type="number"
            {...register('estimatedDays')}
            className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          />
        </FormField>
      </div>

      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onDone}
          className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={mutation.isPending}
          className="rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
        >
          {mutation.isPending ? 'Saving...' : 'Save changes'}
        </button>
      </div>
    </form>
  );
}
