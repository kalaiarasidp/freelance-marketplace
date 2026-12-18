import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowUpRight, CircleCheck, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiClient, unwrapApiResponse } from '../../api/client';
import type { Contract, Milestone } from '../../api/types';
import { useAuth } from '../../context/AuthContext';
import { formatPaiseToInr as money } from '../../utils/money';
import { Activity } from '../payments/Activity';
import { CheckoutDialog } from '../payments/PaymentDialog';
import { DueMilestone, usePayments } from '../payments/usePayments';
import { ErrorState } from '../ui/ErrorState';
import { LoadingState } from '../ui/LoadingState';
import { RazorpayCheckout } from './RazorpayCheckout';

interface PaymentPanelProps {
  contract: Contract;
  milestones: Milestone[];
  isClientOwner: boolean;
}

export function PaymentPanel({ contract, milestones, isClientOwner }: PaymentPanelProps): React.ReactElement {
  const { user } = useAuth();
  const contractId = contract._id;
  const [checkout, setCheckout] = useState<DueMilestone | null>(null);
  const overview = usePayments();
  const query = useQuery({
    queryKey: ['contract-payments', contractId],
    refetchInterval: (state) => state.state.data?.payments.some(
      (payment) => payment.status === 'pending',
    ) ? 5000 : 30000,
    staleTime: 0,
    refetchOnWindowFocus: true,
    queryFn: async () => unwrapApiResponse(await apiClient.GET('/contracts/{contractId}/payments', {
      params: { path: { contractId } },
    })).data,
  });

  if (query.isError) return <ErrorState title="Could not load payments" error={query.error} onRetry={() => void query.refetch()} />;
  if (!query.data) return <LoadingState message="Loading payments…" />;

  const { payments, events, ledgerMode, testMode } = query.data;
  const simulated = ledgerMode === 'SIMULATED_INTERNAL_LEDGER';
  const admin = user?.role === 'admin';
  const paid = payments.filter((item) => item.status === 'succeeded').reduce((sum, item) => sum + item.amountPaise, 0);
  const remaining = contract.agreedPaise - paid;
  const reserved = new Set(payments.filter((item) => ['succeeded', 'pending'].includes(item.status))
    .map((item) => item.milestoneId));
  const due = milestones.filter((item) => item.status === 'approved' && !reserved.has(item._id));
  const counterparty = overview.data?.due.find((item) => item.contractId === contractId)?.counterparty
    ?? overview.data?.payments.find((item) => item.contractId === contractId)?.counterparty
    ?? (user?._id === contract.freelancerId ? 'Client ' + contract.clientId.slice(-6) : 'Freelancer ' + contract.freelancerId.slice(-6));
  const history = payments.map((payment) => ({
    ...payment, counterparty,
    title: milestones.find((item) => item._id === payment.milestoneId)?.title ?? 'Milestone payment',
  }));

  return (
    <section aria-label="Contract payments" className="space-y-5 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Wallet size={20} className="text-indigo-600" />
          <h2 className="text-lg font-semibold">Payments</h2>
        </div>
        {!admin && <Link to="/payments" className="inline-flex items-center gap-1 text-sm font-medium text-indigo-600">
          All payments <ArrowUpRight size={15} />
        </Link>}
      </div>
      <div className="grid items-stretch gap-5 md:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
        <div className="wallet-art flex flex-col justify-center gap-3 rounded-2xl p-5 text-white sm:p-6">
          <p className="text-sm text-indigo-100">{simulated ? 'Simulated payments' : testMode ? 'Razorpay test mode' : 'Razorpay live'}</p>
          <div className="flex flex-wrap items-baseline gap-2">
            <strong className="break-words text-3xl font-semibold tracking-tight">{money(paid)}</strong>
            <span className="text-sm text-indigo-100">paid</span>
          </div>
          <progress aria-label="Contract payment progress" max={contract.agreedPaise} value={paid}
            className="h-1.5 w-full overflow-hidden rounded-full [&::-webkit-progress-bar]:bg-white/20 [&::-webkit-progress-value]:bg-teal-300 [&::-moz-progress-bar]:bg-teal-300" />
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium">
            <span>{money(remaining)} remaining</span>
            <span>{Math.round(100 * paid / contract.agreedPaise)}%</span>
          </div>
        </div>
        <div className="flex min-w-0 flex-col justify-center gap-3">
          {remaining === 0 ? (
            <p className="flex items-center gap-2 font-semibold text-emerald-700"><CircleCheck size={20} />Paid in full</p>
          ) : ['cancelled', 'disputed'].includes(contract.status) ? (
            <p className="text-sm text-slate-600">Payments paused for this {contract.status} contract.</p>
          ) : !simulated && isClientOwner ? (
            <RazorpayCheckout contractId={contractId} milestones={milestones} payments={payments} />
          ) : due.length ? (
            <>
              <h3 className="text-sm font-semibold">{isClientOwner ? 'Ready to pay' : 'Awaiting client payment'}</h3>
              {due.map((item) => (
                <div key={item._id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border p-4">
                  <div className="min-w-0 flex-1 basis-36">
                    <p className="break-words text-sm font-semibold">{item.title}</p>
                    <p className="text-sm text-slate-600">{money(item.amountPaise)}</p>
                  </div>
                  {isClientOwner && simulated && (
                    <button className="rounded-xl bg-indigo-600 px-4 py-3 text-sm font-semibold text-white hover:bg-indigo-700"
                      onClick={() => setCheckout({ ...item, counterparty })}>Review payment</button>
                  )}
                </div>
              ))}
            </>
          ) : (
            <p className="text-sm text-slate-600">{payments.some((p) => p.status === 'pending')
              ? 'Open the pending transaction below to view its status.'
              : 'Milestones become payable when the client approves delivery.'}</p>
          )}
          {simulated && isClientOwner && <p className="text-xs text-slate-500">Use demo funds, a test card or simulated UPI. No real money moves.</p>}
        </div>
      </div>
      {history.length > 0 && <Activity payments={history} events={events} simulated={simulated} />}
      {checkout && <CheckoutDialog item={checkout} walletPaise={overview.data?.walletPaise ?? user?.walletPaise ?? 0}
        onClose={() => setCheckout(null)} />}
    </section>
  );
}
