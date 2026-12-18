import React from 'react';
import {
  Briefcase,
  FileCheck2,
  FolderKanban,
  FolderSearch,
  PlusCircle,
  ShieldAlert,
  UserCog,
  Wallet,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import { Badge } from '../components/ui/Badge';
import { useAuth } from '../context/AuthContext';
import { formatPaiseToInr } from '../utils/money';
import { useQuery } from '@tanstack/react-query';
import { apiClient, unwrapApiResponse } from '../api/client';

export function DashboardPage(): React.ReactElement {
  const { user } = useAuth();
  const balance = useQuery({
    queryKey: ['wallet-balance', user?._id],
    enabled: Boolean(user && user.role !== 'admin'),
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async () => unwrapApiResponse(await apiClient.GET('/users/me')).data.user.walletPaise,
  });
  if (!user) return <></>;

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-xl border border-slate-200 bg-white p-6 shadow-sm sm:flex-row sm:items-center">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-bold text-slate-900">Hi, {user.name.split(' ')[0]}</h1>
            <Badge tone="indigo">{user.role}</Badge>
          </div>
          <p className="mt-1 text-sm text-slate-600">{user.role === 'client' ? 'What would you like to make today?' : user.role === 'freelancer' ? 'Find your next project or catch up on work in progress.' : 'Review open disputes and recent activity.'}</p>
        </div>

        {user.role !== 'admin' && <Link to="/payments" className="wallet-art flex items-center gap-4 rounded-xl px-5 py-3 text-white shadow-sm hover:brightness-110">
          <Wallet className="h-5 w-5" aria-hidden="true" />
          <div>
            <p className="text-xs font-medium text-indigo-100">
              Demo wallet · View payments
            </p>
            <p className="text-lg font-bold">{formatPaiseToInr(balance.data ?? user.walletPaise)}</p>
          </div>
        </Link>}
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Link
          to="/projects"
          className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow"
        >
          <FolderSearch className="h-6 w-6 text-indigo-600" aria-hidden="true" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 group-hover:text-indigo-700">
            Explore projects
          </h2>
          <p className="mt-1 text-sm text-slate-600">
            See what people need help with, from book illustrations to new websites.
          </p>
        </Link>

        {user.role === 'client' && (
          <>
            <Link
              to="/my-projects"
              className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow"
            >
              <FolderKanban className="h-6 w-6 text-indigo-600" aria-hidden="true" />
              <h2 className="mt-3 text-base font-semibold text-slate-900 group-hover:text-indigo-700">
                Your project posts
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Compare proposals and choose who you’d like to work with.
              </p>
            </Link>

            <Link
              to="/projects/new"
              className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow"
            >
              <PlusCircle className="h-6 w-6 text-emerald-600" aria-hidden="true" />
              <h2 className="mt-3 text-base font-semibold text-slate-900 group-hover:text-emerald-700">
                Start a new project
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Describe your idea, set a budget and tell people when you need it.
              </p>
            </Link>
          </>
        )}

        {user.role === 'freelancer' && (
          <>
            <Link
              to="/profile"
              className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow"
            >
              <UserCog className="h-6 w-6 text-indigo-600" aria-hidden="true" />
              <h2 className="mt-3 text-base font-semibold text-slate-900 group-hover:text-indigo-700">
                Your profile
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                Show clients your best work and let them know when you’re available.
              </p>
            </Link>

            <Link
              to="/my-proposals"
              className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow"
            >
              <FileCheck2 className="h-6 w-6 text-emerald-600" aria-hidden="true" />
              <h2 className="mt-3 text-base font-semibold text-slate-900 group-hover:text-emerald-700">
                My Proposals
              </h2>
              <p className="mt-1 text-sm text-slate-600">
                See who’s replied and make changes to pending proposals.
              </p>
            </Link>
          </>
        )}

        {(user.role === 'client' || user.role === 'freelancer') && (
          <Link
            to="/contracts"
            className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-indigo-300 hover:shadow"
          >
            <Briefcase className="h-6 w-6 text-slate-700" aria-hidden="true" />
            <h2 className="mt-3 text-base font-semibold text-slate-900 group-hover:text-indigo-700">
              My Contracts
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Message your clients or freelancers, check deadlines and review deliveries.
            </p>
          </Link>
        )}

        {user.role === 'admin' && (
          <Link
            to="/admin"
            className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-amber-300 hover:shadow"
          >
            <ShieldAlert className="h-6 w-6 text-amber-600" aria-hidden="true" />
            <h2 className="mt-3 text-base font-semibold text-slate-900 group-hover:text-amber-700">
              Disputes and activity
            </h2>
            <p className="mt-1 text-sm text-slate-600">
              Read both sides of a dispute and check the payment history.
            </p>
          </Link>
        )}
      </div>
    </div>
  );
}
