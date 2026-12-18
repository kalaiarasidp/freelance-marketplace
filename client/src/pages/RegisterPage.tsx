import React, { useState } from 'react';
import { zodResolver } from '@hookform/resolvers/zod';
import { AuthLayout } from '../components/auth/AuthLayout';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { ErrorState } from '../components/ui/ErrorState';
import { FormField } from '../components/ui/FormField';
import { useAuth } from '../context/AuthContext';

const registerSchema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(100),
  email: z.string().trim().email('Enter a valid email address'),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(72, 'Password cannot exceed 72 characters'),
  role: z.enum(['client', 'freelancer']),
});

type RegisterFormValues = z.infer<typeof registerSchema>;

export function RegisterPage(): React.ReactElement {
  const { register: registerAccount } = useAuth();
  const navigate = useNavigate();
  const [submitError, setSubmitError] = useState<unknown>(null);

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterFormValues>({
    resolver: zodResolver(registerSchema),
    defaultValues: { name: '', email: '', password: '', role: 'freelancer' },
  });

  const onSubmit = async (values: RegisterFormValues): Promise<void> => {
    setSubmitError(null);
    try {
      await registerAccount(values);
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setSubmitError(err);
    }
  };

  return (
    <AuthLayout>
      <h1 className="text-3xl font-bold tracking-tight text-slate-900">Join SkillBridge</h1>
      <p className="mt-2 text-sm text-slate-600">Find freelance work or hire someone for a project.</p>

      {submitError !== null && (
        <div className="mt-5">
          <ErrorState title="Registration failed" error={submitError} />
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="mt-6 space-y-4">
        <FormField id="name" label="Full name" error={errors.name?.message}>
          <input
            id="name"
            type="text"
            autoComplete="name"
            {...register('name')}
            className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            placeholder="Ananya Rao"
          />
        </FormField>

        <FormField id="reg-email" label="Email address" error={errors.email?.message}>
          <input
            id="reg-email"
            type="email"
            autoComplete="email"
            {...register('email')}
            className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            placeholder="you@example.com"
          />
        </FormField>

        <FormField id="reg-password" label="Password" error={errors.password?.message}>
          <input
            id="reg-password"
            type="password"
            autoComplete="new-password"
            {...register('password')}
            className="block w-full rounded-lg border border-slate-300 px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            placeholder="At least 8 characters"
          />
        </FormField>

        <FormField id="role" label="Account type" error={errors.role?.message}>
          <select
            id="role"
            {...register('role')}
            className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm shadow-sm focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="freelancer">Freelancer — I’m looking for work</option>
            <option value="client">Client — I’m hiring</option>
          </select>
        </FormField>

        <button
          type="submit"
          disabled={isSubmitting}
          className="w-full rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isSubmitting ? 'Creating account...' : 'Create account'}
        </button>
      </form>

      <p className="mt-6 text-center text-sm text-slate-600">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-indigo-600 hover:text-indigo-500">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
