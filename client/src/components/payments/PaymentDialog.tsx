import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation } from '@tanstack/react-query';
import {
  ArrowRight, Check, CircleCheck, CircleX, Clock3, CreditCard, Loader2,
  Printer, RotateCcw, Smartphone, Wallet, X,
} from 'lucide-react';
import { apiClient, unwrapApiResponse } from '../../api/client';
import type { Payment, PaymentEvent } from '../../api/types';
import type { components } from '../../api/schema';
import { formatPaiseToInr as money } from '../../utils/money';
import { useAuth } from '../../context/AuthContext';
import { Deposit, DueMilestone, useRefreshPayments } from './usePayments';

type Method = NonNullable<Payment['method']>;
type Mode = components['schemas']['CreatePaymentBody']['simulationMode'];
const methods = [
  { id: 'card', label: 'Demo card', hint: '•••• 4242', Icon: CreditCard },
  { id: 'upi', label: 'UPI', hint: 'demo@skillbridge', Icon: Smartphone },
  { id: 'wallet', label: 'Wallet', hint: '', Icon: Wallet },
] as const;

export function methodName(payment: Payment) {
  if (payment.ledgerMode === 'RAZORPAY') return payment.provider === 'razorpay_test' ? 'Razorpay test' : 'Razorpay';
  return methods.find((item) => item.id === payment.method)?.label ?? 'Demo payment';
}

const statusDetails = {
  succeeded: { label: 'Payment successful', icon: CircleCheck, color: 'bg-emerald-50 text-emerald-600' },
  failed: { label: 'Payment failed', icon: CircleX, color: 'bg-rose-50 text-rose-600' },
  pending: { label: 'Awaiting confirmation', icon: Clock3, color: 'bg-amber-50 text-amber-600' },
  refunded: { label: 'Payment refunded', icon: RotateCcw, color: 'bg-indigo-50 text-indigo-600' },
};

type DialogProps = { onClose: () => void };
function Modal({ title, busy, onClose, children }: DialogProps & {
  title: string;
  busy: boolean;
  children: React.ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  return createPortal(
    <dialog ref={dialog} aria-label={title} onCancel={(event) => {
      event.preventDefault();
      if (!busy) onClose();
    }} className="payment-dialog w-[calc(100%-2rem)] max-w-md rounded-3xl bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/50 backdrop:backdrop-blur-sm">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 sm:px-7">
        <h2 className="font-semibold">{title}</h2>
        <button aria-label="Close" disabled={busy} onClick={onClose}
          className="rounded-full bg-slate-100 p-2 text-slate-600 hover:bg-slate-200 print:hidden">
          <X size={16} />
        </button>
      </div>
      <div className="space-y-5 p-5 sm:p-7">{children}</div>
    </dialog>, document.body,
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-4 py-1.5 text-sm">
      <dt className="shrink-0 text-slate-500">{label}</dt>
      <dd className="min-w-0 break-words text-right font-medium">{value}</dd>
    </div>
  );
}

function DemoNotice() {
  return <p className="text-center text-xs text-slate-500">Simulation only · No real money moves</p>;
}

export function DepositDialog({ onClose }: DialogProps) {
  const refresh = useRefreshPayments();
  const [amount, setAmount] = useState('1000');
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const paise = Math.round(Number(amount) * 100);
  function change(value: string) {
    setAmount(value);
    setRequestId(crypto.randomUUID());
  }
  const deposit = useMutation({
    mutationFn: async () => unwrapApiResponse(await apiClient.POST('/payments/deposits', {
      body: { amountPaise: paise, requestId },
    })).data,
    onSuccess: async () => { await refresh(); },
  });
  if (deposit.isSuccess) return <DepositReceipt deposit={deposit.data} onClose={onClose} />;
  return (
    <Modal title="Add demo funds" onClose={onClose} busy={deposit.isPending}>
      <form className="space-y-5" onSubmit={(event) => { event.preventDefault(); deposit.mutate(); }}>
        <fieldset disabled={deposit.isPending} className="space-y-3">
          <label className="block text-sm font-medium">Amount in rupees
            <input type="number" min="1" max="1000000" step="0.01" required value={amount}
              onChange={(e) => change(e.target.value)}
              className="mt-2 w-full rounded-xl border border-slate-300 p-3 text-2xl font-semibold focus:outline-indigo-600" />
          </label>
          <div className="grid grid-cols-3 gap-2">
            {['1000', '5000', '20000'].map((value) => (
              <button key={value} type="button" onClick={() => change(value)}
                aria-pressed={value === amount}
                className="rounded-lg border px-1 py-2 text-sm font-medium aria-pressed:border-indigo-500 aria-pressed:bg-indigo-50 aria-pressed:text-indigo-700">
                ₹{Number(value).toLocaleString('en-IN')}
              </button>
            ))}
          </div>
        </fieldset>
        {deposit.isError && <p role="alert" className="text-sm text-rose-700">{deposit.error.message}</p>}
        <button className="payment-primary" disabled={deposit.isPending || !paise}>
          {deposit.isPending ? 'Adding funds…' : 'Add ' + money(paise || 0)}
        </button>
        <DemoNotice />
      </form>
    </Modal>
  );
}

export function DepositReceipt({ deposit, onClose }: DialogProps & { deposit: Deposit }) {
  return (
    <Modal title="Wallet receipt" busy={false} onClose={onClose}>
      <div className="space-y-2 text-center" role="status">
        <CircleCheck size={44} className="mx-auto text-emerald-600" />
        <h3 className="font-semibold">Demo funds added</h3>
        <p className="text-3xl font-bold tracking-tight">{money(deposit.amountPaise)}</p>
      </div>
      <dl className="border-y border-dashed py-3">
        <Line label="Reference" value={deposit._id} />
        <Line label="Date" value={new Date(deposit.createdAt).toLocaleString()} />
      </dl>
      <DemoNotice />
      <button className="payment-primary print:hidden" onClick={onClose}>Done</button>
    </Modal>
  );
}

export function PaymentReceipt({ payment, title, counterparty, events = [], onClose, onRetry, simulated }: DialogProps & {
  payment: Payment;
  title: string;
  counterparty: string;
  events?: PaymentEvent[];
  onRetry?: () => void;
  simulated: boolean;
}) {
  const refresh = useRefreshPayments();
  const { user } = useAuth();
  const action = useMutation({
    mutationFn: async (outcome: 'succeeded' | 'failed' | 'refund') => {
      const params = { path: { id: payment._id } };
      if (outcome === 'refund') {
        return unwrapApiResponse(await apiClient.POST('/payments/{id}/refund', {
          params, body: { simulationMode: 'success', reason: 'Admin issued demo refund' },
        })).data.payment;
      }
      return unwrapApiResponse(await apiClient.POST('/payments/{id}/resolve', { params, body: { outcome } })).data;
    },
    onSettled: async () => { await refresh(); },
  });
  const current = action.data ?? payment;
  const { label, icon: Icon, color } = statusDetails[current.status];
  const demo = current.ledgerMode === 'SIMULATED_INTERNAL_LEDGER';
  const canResolve = demo && simulated && current.status === 'pending' && current.clientId === user?._id;
  const canRefund = demo && simulated && current.status === 'succeeded' && user?.role === 'admin';
  const [confirmRefund, setConfirmRefund] = useState(false);
  const printable = current.status === 'succeeded' || current.status === 'refunded';
  return (
    <Modal title={printable ? 'Payment receipt' : 'Payment details'} busy={action.isPending} onClose={onClose}>
      <div role="status" className="space-y-2 text-center">
        <span className={'mx-auto grid h-14 w-14 place-items-center rounded-full ' + color}><Icon size={30} /></span>
        <h3 className="font-medium text-slate-700">{label}</h3>
        <p className="break-words text-3xl font-bold tracking-tight">{money(current.amountPaise)}</p>
        {current.failureReason && <p className="text-sm text-rose-700">{current.failureReason}</p>}
      </div>
      <dl className="border-y border-dashed border-slate-300 py-3">
        <Line label="Milestone" value={title} />
        <Line label={user?._id === current.freelancerId ? 'From' : 'To'} value={counterparty} />
        <Line label="Method" value={methodName(current)} />
        <Line label="Created" value={new Date(current.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })} />
        <Line label="Reference" value={current.gatewayPaymentId ?? current.providerRef} />
      </dl>
      {events.length > 0 && (
        <details className="text-xs text-slate-600 print:hidden">
          <summary className="cursor-pointer font-medium">Payment timeline</summary>
          {events.map((event) => (
            <p key={event._id} className="mt-2">{new Date(event.createdAt).toLocaleString()} · {event.toStatus}</p>
          ))}
        </details>
      )}
      {demo && <DemoNotice />}
      {action.isError && <p role="alert" className="text-sm text-rose-700">{action.error.message}</p>}
      <div className="flex flex-wrap gap-2 print:hidden">
        {canResolve && <>
          <button className="payment-primary" disabled={action.isPending} onClick={() => action.mutate('succeeded')}>Confirm demo payment</button>
          <button className="payment-secondary" disabled={action.isPending} onClick={() => action.mutate('failed')}>Cancel payment</button>
        </>}
        {canRefund && <button className="payment-secondary" disabled={action.isPending}
          onClick={() => confirmRefund ? action.mutate('refund') : setConfirmRefund(true)}>
          {confirmRefund ? 'Confirm refund to client wallet' : 'Refund payment'}
        </button>}
        {printable && <button className="payment-secondary" onClick={() => window.print()}><Printer size={16} />Print receipt</button>}
        {current.status === 'failed' && onRetry && <button className="payment-primary" onClick={onRetry}>Try again</button>}
        {!canResolve && <button className="payment-primary" disabled={action.isPending} onClick={onClose}>Done</button>}
      </div>
    </Modal>
  );
}

export function CheckoutDialog({ item, walletPaise, onClose }: DialogProps & {
  item: DueMilestone;
  walletPaise: number;
}) {
  const refresh = useRefreshPayments();
  const [method, setMethod] = useState<Method>('card');
  const [mode, setMode] = useState<Mode>('success');
  const [key, setKey] = useState(() => crypto.randomUUID());
  const insufficient = method === 'wallet' && walletPaise < item.amountPaise;
  const charge = useMutation({
    mutationFn: async () => unwrapApiResponse(await apiClient.POST('/payments', {
      headers: { 'Idempotency-Key': key },
      body: { method, milestoneId: item._id, simulationMode: mode },
    })).data.payment,
    onSettled: async () => { await refresh(); },
  });
  function reset() {
    charge.reset();
    setKey(crypto.randomUUID());
  }
  if (charge.isSuccess) {
    return <PaymentReceipt payment={charge.data} title={item.title} counterparty={item.counterparty}
      simulated onClose={onClose} onRetry={() => { reset(); setMode('success'); }} />;
  }
  return (
    <Modal title="Review payment" busy={charge.isPending} onClose={onClose}>
      <div className="wallet-art rounded-2xl p-5 text-white">
        <p className="relative break-words text-sm text-indigo-100">To {item.counterparty}</p>
        <p className="relative my-1 break-words text-3xl font-bold tracking-tight">{money(item.amountPaise)}</p>
        <p className="relative break-words text-sm">{item.title}</p>
      </div>
      <fieldset className="space-y-2" disabled={charge.isPending}>
        <legend className="mb-1 text-sm font-semibold">Payment method</legend>
        {methods.map(({ id, Icon, label, hint }) => (
          <label key={id} className={'flex cursor-pointer items-center gap-3 rounded-xl border px-3 py-3 text-sm ' +
            (method === id ? 'border-indigo-500 bg-indigo-50/70' : 'border-slate-200 hover:bg-slate-50')}>
            <input className="peer sr-only" type="radio" name="method" checked={method === id}
              onChange={() => { reset(); setMethod(id); }} />
            <Icon size={20} className="shrink-0 text-indigo-600" />
            <span className="flex-1 font-medium">{label}</span>
            <span className="break-all text-xs text-slate-600">{id === 'wallet' ? money(walletPaise) : hint}</span>
            <span className={'grid h-5 w-5 shrink-0 place-items-center rounded-full border peer-focus-visible:ring-2 peer-focus-visible:ring-offset-2 ' +
              (method === id ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-slate-300')}>
              {method === id && <Check size={13} />}
            </span>
          </label>
        ))}
      </fieldset>
      <label className="flex items-center justify-between gap-3 text-sm text-slate-600">Demo outcome
        <select className="min-w-0 rounded-lg border bg-white p-2" value={mode} disabled={charge.isPending}
          onChange={(e) => { reset(); setMode(e.target.value as Mode); }}>
          <option value="success">Success</option>
          <option value="failure">Declined</option>
          <option value="pending">Pending</option>
          <option value="delayed">Delayed success</option>
          <option value="timeout">Timeout</option>
        </select>
      </label>
      {insufficient && <p role="alert" className="text-sm text-amber-800">Add demo funds from Payments or choose another method.</p>}
      {charge.isError && <p role="alert" className="text-sm text-rose-700">{charge.error.message}</p>}
      <button className="payment-primary" disabled={charge.isPending || insufficient} onClick={() => charge.mutate()}>
        {charge.isPending ? <><Loader2 size={18} className="animate-spin" />Processing…</> : <>Pay {money(item.amountPaise)}<ArrowRight size={17} /></>}
      </button>
      <DemoNotice />
    </Modal>
  );
}
