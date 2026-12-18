import React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { z } from 'zod';
import { apiClient, unwrapApiResponse } from '../../api/client';
import { formatPaiseToInr } from '../../utils/money';
import { ErrorState } from '../ui/ErrorState';
import { FormField } from '../ui/FormField';

const milestonesSchema = z.object({
  milestones: z
    .array(
      z.object({
        title: z.string().trim().min(3, 'Title must be at least 3 chars').max(200),
        description: z
          .string()
          .trim()
          .min(10, 'Description must be at least 10 chars')
          .max(2000),
        amountInr: z.coerce.number().int('Enter whole INR').min(1, 'Min ₹1'),
      }),
    )
    .min(1)
    .max(20),
});

type MilestonesFormValues = z.infer<typeof milestonesSchema>;

interface CreateMilestonesFormProps {
  contractId: string;
  agreedPaise: number;
}

export function CreateMilestonesForm({
  contractId,
  agreedPaise,
}: CreateMilestonesFormProps): React.ReactElement {
  const queryClient = useQueryClient();
  const agreedInr = Math.round(agreedPaise / 100);

  const {
    control,
    register,
    handleSubmit,
    watch,
    formState: { errors },
  } = useForm<MilestonesFormValues>({
    resolver: zodResolver(milestonesSchema),
    defaultValues: {
      milestones: [
        {
          title: 'Milestone 1 — Initial Delivery',
          description: 'Deliver core architecture, tests, and implementation review.',
          amountInr: agreedInr,
        },
      ],
    },
  });

  const { fields, append, remove } = useFieldArray({ control, name: 'milestones' });
  const watchedItems = watch('milestones');
  const currentSumPaise = watchedItems.reduce(
    (sum, item) => sum + (Number.isFinite(Number(item.amountInr)) ? Math.round(Number(item.amountInr) * 100) : 0),
    0,
  );
  const sumMatches = currentSumPaise === agreedPaise;

  const mutation = useMutation({
    mutationFn: async (values: MilestonesFormValues) => {
      const res = await apiClient.POST('/contracts/{contractId}/milestones', {
        params: { path: { contractId } },
        body: {
          milestones: values.milestones.map((m) => ({
            title: m.title,
            description: m.description,
            amountPaise: Math.round(m.amountInr * 100),
          })),
        },
      });
      return unwrapApiResponse(res);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['contract-milestones', contractId] });
    },
  });

  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-semibold text-slate-900">Define Contract Milestones</h2>
          <p className="text-xs text-slate-600">
            Milestone amounts must sum exactly to the contract value ({formatPaiseToInr(agreedPaise)}).
          </p>
        </div>
        <span
          className={`rounded-full px-3 py-1 text-xs font-semibold ${
            sumMatches
              ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200'
              : 'bg-amber-50 text-amber-800 ring-1 ring-amber-200'
          }`}
        >
          Sum: {formatPaiseToInr(currentSumPaise)} / {formatPaiseToInr(agreedPaise)}
        </span>
      </div>

      {mutation.isError && <ErrorState title="Could not create milestones" error={mutation.error} />}

      <form
        onSubmit={(e) => void handleSubmit((v) => mutation.mutate(v))(e)}
        className="space-y-4"
      >
        {fields.map((field, index) => (
          <div
            key={field.id}
            className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 p-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Milestone #{index + 1}
              </span>
              {fields.length > 1 && (
                <button
                  type="button"
                  onClick={() => remove(index)}
                  className="inline-flex items-center gap-1 text-xs text-rose-600 hover:text-rose-700"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  Remove
                </button>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <FormField
                  id={`ms-title-${index}`}
                  label="Title"
                  error={errors.milestones?.[index]?.title?.message}
                >
                  <input
                    id={`ms-title-${index}`}
                    type="text"
                    {...register(`milestones.${index}.title`)}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                  />
                </FormField>
              </div>

              <FormField
                id={`ms-amt-${index}`}
                label="Amount (INR)"
                error={errors.milestones?.[index]?.amountInr?.message}
              >
                <input
                  id={`ms-amt-${index}`}
                  type="number"
                  {...register(`milestones.${index}.amountInr`)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
                />
              </FormField>
            </div>

            <FormField
              id={`ms-desc-${index}`}
              label="Acceptance criteria / description"
              error={errors.milestones?.[index]?.description?.message}
            >
              <textarea
                id={`ms-desc-${index}`}
                rows={2}
                {...register(`milestones.${index}.description`)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm"
              />
            </FormField>
          </div>
        ))}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() =>
              append({
                title: `Milestone ${fields.length + 1}`,
                description: 'Deliver remaining scope and verification suite.',
                amountInr: 1000,
              })
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
            Add milestone
          </button>

          <button
            type="submit"
            disabled={mutation.isPending}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
          >
            {mutation.isPending ? 'Saving milestones...' : 'Create Milestones'}
          </button>
        </div>
      </form>
    </section>
  );
}
