import { SkillPicker } from '../ui/SkillPicker';
import React from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import type { ProjectCategory, ProjectSkill } from '../../api/types';
import { PROJECT_CATEGORIES, PROJECT_SKILLS, SKILL_GROUPS } from '../../constants/skills';
import { ErrorState } from '../ui/ErrorState';
import { FormField } from '../ui/FormField';

export const projectFormSchema = z
  .object({
    title: z.string().trim().min(5, 'Title must be at least 5 characters').max(200),
    description: z
      .string()
      .trim()
      .min(20, 'Description must be at least 20 characters')
      .max(5000),
    category: z.enum(PROJECT_CATEGORIES, { errorMap: () => ({ message: 'Choose a category' }) }),
    requiredSkills: z
      .array(z.enum(PROJECT_SKILLS))
      .min(1, 'Select at least 1 skill')
      .max(10, 'Select at most 10 skills'),
    budgetMinInr: z.coerce.number().int().min(1, 'Minimum budget is ₹1'),
    budgetMaxInr: z.coerce.number().int().min(1, 'Maximum budget is ₹1'),
    deadlineDate: z.string().min(1, 'Deadline date is required'),
  })
  .refine((data) => data.budgetMaxInr >= data.budgetMinInr, {
    message: 'Max budget must be >= min budget',
    path: ['budgetMaxInr'],
  })
  .refine((data) => new Date(data.deadlineDate).getTime() > Date.now(), {
    message: 'Deadline must be in the future',
    path: ['deadlineDate'],
  });

export type ProjectFormValues = z.infer<typeof projectFormSchema>;

export interface ProjectApiPayload {
  title: string;
  description: string;
  category: ProjectCategory;
  requiredSkills: ProjectSkill[];
  budgetMinPaise: number;
  budgetMaxPaise: number;
  deadline: string;
}

interface ProjectFormProps {
  initialValues?: Partial<ProjectFormValues>;
  submitLabel: string;
  submittingLabel: string;
  isSubmitting: boolean;
  error: unknown;
  onCancel: () => void;
  onSubmitPayload: (payload: ProjectApiPayload) => void;
}

export function ProjectForm({
  initialValues,
  submitLabel,
  submittingLabel,
  isSubmitting,
  error,
  onCancel,
  onSubmitPayload,
}: ProjectFormProps): React.ReactElement {
  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<ProjectFormValues>({
    resolver: zodResolver(projectFormSchema),
    defaultValues: {
      title: initialValues?.title ?? '',
      description: initialValues?.description ?? '',
      category: initialValues?.category,
      requiredSkills: initialValues?.requiredSkills ?? [],
      budgetMinInr: initialValues?.budgetMinInr ?? 10000,
      budgetMaxInr: initialValues?.budgetMaxInr ?? 25000,
      deadlineDate:
        initialValues?.deadlineDate ??
        new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10),
    },
  });

  const selectedSkills = watch('requiredSkills');

  const toggleSkill = (skill: ProjectSkill): void => {
    const exists = selectedSkills.includes(skill);
    const next = exists
      ? selectedSkills.filter((s) => s !== skill)
      : [...selectedSkills, skill];
    setValue('requiredSkills', next, { shouldValidate: true });
  };

  const handleValidSubmit = (values: ProjectFormValues): void => {
    onSubmitPayload({
      title: values.title,
      description: values.description,
      category: values.category,
      requiredSkills: values.requiredSkills as ProjectSkill[],
      budgetMinPaise: Math.round(values.budgetMinInr * 100),
      budgetMaxPaise: Math.round(values.budgetMaxInr * 100),
      deadline: new Date(`${values.deadlineDate}T23:59:59.000Z`).toISOString(),
    });
  };

  return (
    <div className="space-y-5">
      {error !== null && error !== undefined && (
        <ErrorState title="Could not save project" error={error} />
      )}

      <form
        onSubmit={(e) => void handleSubmit(handleValidSubmit)(e)}
        className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
      >
        <FormField id="title" label="Project title" error={errors.title?.message}>
          <input
            id="title"
            type="text"
            {...register('title')}
            className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            placeholder="Illustrate the menu for our neighbourhood café"
          />
        </FormField>

        <FormField id="description" label="Description" error={errors.description?.message}>
          <textarea
            id="description"
            rows={4}
            {...register('description')}
            className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            placeholder="What are you making? Tell freelancers what you need and what a good result looks like."
          />
        </FormField>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="category" label="Category" error={errors.category?.message}>
            <select
              id="category"
              {...register('category')}
              className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="">Choose a category</option>
              {PROJECT_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {SKILL_GROUPS[cat].label}
                </option>
              ))}
            </select>
          </FormField>

          <FormField id="deadlineDate" label="Deadline" error={errors.deadlineDate?.message}>
            <input
              id="deadlineDate"
              type="date"
              {...register('deadlineDate')}
              className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </FormField>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField id="budgetMinInr" label="Min budget (INR)" error={errors.budgetMinInr?.message}>
            <input
              id="budgetMinInr"
              type="number"
              {...register('budgetMinInr')}
              className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </FormField>

          <FormField id="budgetMaxInr" label="Max budget (INR)" error={errors.budgetMaxInr?.message}>
            <input
              id="budgetMaxInr"
              type="number"
              {...register('budgetMaxInr')}
              className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </FormField>
        </div>

        <div>
          <SkillPicker label="Skills you need" selected={selectedSkills} category={watch('category')} limit={10} onToggle={toggleSkill} />
          {errors.requiredSkills && (
            <p className="mt-1 text-xs text-rose-600">{errors.requiredSkills.message}</p>
          )}
        </div>

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={isSubmitting}
            className="rounded-lg bg-indigo-600 px-5 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:opacity-60"
          >
            {isSubmitting ? submittingLabel : submitLabel}
          </button>
        </div>
      </form>
    </div>
  );
}
