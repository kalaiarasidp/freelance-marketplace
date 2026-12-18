import React, { useState } from 'react';
import { ArrowRight, CircleCheck, Wifi, Plus, RefreshCw, Wallet } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Activity } from '../components/payments/Activity';
import { CheckoutDialog, DepositDialog } from '../components/payments/PaymentDialog';
import { DueMilestone, usePayments } from '../components/payments/usePayments';
import { ErrorState } from '../components/ui/ErrorState';
import { LoadingState } from '../components/ui/LoadingState';
import { formatPaiseToInr as money } from '../utils/money';

export function PaymentsPage(): React.ReactElement {
  const { user } = useAuth();
  const { data, error, refetch, isFetching } = usePayments();
  const [deposit, setDeposit] = useState(false);
  const [checkout, setCheckout] = useState<DueMilestone | null>(null);
  if (!data && error) return <ErrorState title="Could not load payments" error={error} onRetry={() => void refetch()} />;
  if (!data || !user) return <LoadingState message="Loading payments…" />;

  const client = user.role === 'client';
  const paid = data.payments.filter((p) => p.status === 'succeeded').reduce((sum, p) => sum + p.amountPaise, 0);
  const due = data.due.reduce((sum, item) => sum + item.amountPaise, 0);
  const pending = data.payments.filter((p) => p.status === 'pending');
  const cardTotal = data.simulated ? data.walletPaise : paid;
  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Payments</h1>
          {data.simulated && <p className="mt-1 text-sm text-slate-500">Demo mode · Virtual funds only</p>}
        </div>
        <button aria-label="Refresh payments" onClick={() => void refetch()} disabled={isFetching}
          className="rounded-xl border bg-white p-3 text-slate-600 shadow-sm hover:text-indigo-600">
          <RefreshCw size={17} className={isFetching ? 'animate-spin' : ''} />
        </button>
      </div>
      {error && <ErrorState title="Unable to refresh balances" error={error} onRetry={() => void refetch()} />}
      <div className="grid gap-5 md:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
        <div className="wallet-art flex min-h-56 flex-col justify-between gap-6 rounded-3xl p-6 text-white shadow-lg shadow-indigo-900/10 sm:p-7">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-2 text-sm font-medium text-indigo-100">
              <Wallet size={18} />{data.simulated ? 'Demo wallet' : client ? 'Total paid' : 'Total received'}
            </span>
            <Wifi size={26} className="rotate-90 opacity-80" />
          </div>
          <div>
            <p className="break-words text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl">{money(cardTotal)}</p>
            <p className="mt-2 truncate text-sm text-indigo-100">{user.name}</p>
          </div>
          <div className="flex items-center justify-between gap-3">
            {data.simulated && client ? (
              <button onClick={() => setDeposit(true)} className="inline-flex items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-sm font-semibold text-indigo-950 hover:bg-indigo-50">
                <Plus size={16} />Add demo funds
              </button>
            ) : <span className="font-semibold tracking-tight">SkillBridge</span>}
            <span className="text-sm font-semibold tracking-widest">INR</span>
          </div>
        </div>
        <section className="rounded-3xl border border-slate-200 bg-white p-6 shadow-sm sm:p-7">
          <h2 className="text-base font-semibold">Milestone summary</h2>
          <div className="my-5 grid grid-cols-2 divide-x">
            <div className="pr-3">
              <p className="text-sm text-slate-500">{client ? 'Total paid' : 'Total received'}</p>
              <strong className="mt-1 block break-words text-xl tracking-tight">{money(paid)}</strong>
            </div>
            <div className="pl-4 sm:pl-6">
              <p className="text-sm text-slate-500">{client ? 'Ready to pay' : 'Awaiting payment'}</p>
              <strong className="mt-1 block break-words text-xl tracking-tight text-indigo-600">{money(due)}</strong>
            </div>
          </div>
          <div className="border-t pt-4 text-sm">
            {pending.length > 0 && <p className="mb-3 text-amber-800">Pending confirmation · {money(pending.reduce((sum, item) => sum + item.amountPaise, 0))}</p>}
            {data.due.length === 0 && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="flex items-center gap-2 text-slate-600"><CircleCheck size={17} className="text-emerald-600" />No milestones due</p>
                <Link to="/contracts" className="font-semibold text-indigo-600">View contracts</Link>
              </div>
            )}
            <div className="max-h-52 space-y-3 overflow-auto">
              {data.due.map((item) => (
                <div key={item._id} className="flex items-center gap-2">
                  <Link to={'/contracts/' + item.contractId} className="min-w-0 flex-1 hover:text-indigo-600">
                    <span className="block truncate font-semibold">{item.title}</span>
                    <span className="block truncate text-xs text-slate-500">{item.counterparty} · {money(item.amountPaise)}</span>
                  </Link>
                  {client && data.simulated ? (
                    <button className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white"
                      onClick={() => setCheckout(item)}>Pay <ArrowRight size={14} /></button>
                  ) : <Link className="font-semibold text-indigo-600" to={'/contracts/' + item.contractId}>View</Link>}
                </div>
              ))}
            </div>
          </div>
        </section>
      </div>
      <section className="rounded-3xl border border-slate-200 bg-white p-5 shadow-sm sm:p-7">
        <Activity simulated={data.simulated} payments={data.payments} deposits={data.deposits} />
      </section>
      {deposit && <DepositDialog onClose={() => setDeposit(false)} />}
      {checkout && <CheckoutDialog item={checkout} walletPaise={data.walletPaise} onClose={() => setCheckout(null)} />}
    </div>
  );
}
