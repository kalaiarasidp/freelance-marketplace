import React from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiClient, unwrapApiResponse } from '../../api/client';
import type { components } from '../../api/schema';
import type { Milestone, Payment } from '../../api/types';
import { formatPaiseToInr } from '../../utils/money';
import { ErrorState } from '../ui/ErrorState';

type CheckoutResult = components['schemas']['CheckoutResult'];
type Checkout = new (options: {
  key: string;
  amount: number;
  currency: string;
  order_id: string;
  name: string;
  description: string;
  handler: (result: CheckoutResult) => void;
  modal: { ondismiss: () => void };
}) => { open: () => void };

declare global {
  interface Window { Razorpay?: Checkout }
}

async function loadCheckout(): Promise<Checkout> {
  if (window.Razorpay) return window.Razorpay;
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    const fail = () => {
      script.remove();
      reject(new Error('Unable to load Razorpay Checkout. Check your connection and retry.'));
    };
    script.onload = () => window.Razorpay ? resolve(window.Razorpay) : fail();
    script.onerror = fail;
    document.head.appendChild(script);
  });
}

async function openCheckout(milestone: Milestone) {
  const Razorpay = await loadCheckout();
  const order = unwrapApiResponse(await apiClient.POST('/payments/razorpay/orders', {
    body: { milestoneId: milestone._id },
  })).data;
  if (order.amount !== milestone.amountPaise) throw new Error('Amount changed. Refresh the contract.');
  const result = await new Promise<CheckoutResult | null>((resolve) => {
    const modal = new Razorpay({
      ...order, name: 'SkillBridge', description: milestone.title,
      handler: resolve, modal: { ondismiss: () => resolve(null) },
    });
    modal.open();
  });
  if (!result) return null;
  if (result.razorpay_order_id !== order.order_id) throw new Error('Unexpected checkout order');
  unwrapApiResponse(await apiClient.POST('/payments/razorpay/verify', { body: result }));
  return order.order_id;
}

export function RazorpayCheckout({ contractId, milestones, payments }: {
  contractId: string;
  milestones: Milestone[];
  payments: Payment[];
}): React.ReactElement {
  const cache = useQueryClient();
  const checkout = useMutation({
    mutationFn: openCheckout,
    onSettled: () => cache.invalidateQueries({ queryKey: ['contract-payments', contractId] }),
  });
  const approved = milestones.filter((item) => item.status === 'approved');
  return (
    <div className="space-y-3">
      {checkout.isError && <ErrorState title="Checkout could not be verified" error={checkout.error} />}
      {!approved.length && <p className="text-sm text-slate-600">Approve a milestone to pay for it.</p>}
      {approved.map((item) => {
        const payment = payments.find((p) => p.milestoneId === item._id &&
          (p.status === 'pending' || p.status === 'succeeded'));
        if (payment?.status === 'succeeded') return null;
        const waiting = payment && checkout.data === payment.providerRef;
        return (
          <div key={item._id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-4">
            <span className="text-sm font-semibold">{item.title} · {formatPaiseToInr(item.amountPaise)}</span>
            {waiting ? <span role="status" className="text-sm text-amber-800">Awaiting capture confirmation</span> : (
              <button className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
                disabled={checkout.isPending} onClick={() => checkout.mutate(item)}>
                {payment ? 'Resume checkout' : 'Pay with Razorpay'}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
