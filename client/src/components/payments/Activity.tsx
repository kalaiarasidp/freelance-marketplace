import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, ChevronRight, Plus, ReceiptText } from 'lucide-react';
import type { Payment, PaymentEvent } from '../../api/types';
import { formatPaiseToInr as money } from '../../utils/money';
import { useAuth } from '../../context/AuthContext';
import { Badge } from '../ui/Badge';
import { DepositReceipt, methodName, PaymentReceipt } from './PaymentDialog';
import type { Deposit } from './usePayments';

type RecordWithTitle = Payment & { title: string; counterparty: string };
const statuses = {
  pending: { label: 'Pending', tone: 'amber' },
  succeeded: { label: 'Paid', tone: 'emerald' },
  refunded: { label: 'Refunded', tone: 'indigo' },
  failed: { label: 'Failed', tone: 'rose' },
} as const;

export function Activity({ payments, deposits = [], events = [], simulated }: {
  payments: RecordWithTitle[];
  deposits?: Deposit[];
  events?: PaymentEvent[];
  simulated: boolean;
}) {
  const { user } = useAuth();
  const [selectedId, setSelectedId] = useState('');
  const [filter, setFilter] = useState('all');
  const [count, setCount] = useState(8);
  const activity: Array<RecordWithTitle | Deposit> = [...payments, ...deposits];
  activity.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const selected = activity.find((entry) => entry._id === selectedId);
  const filtered = activity.filter((entry) => filter === 'all' ||
    ('status' in entry ? entry.status === filter : filter === 'deposit'));
  const close = () => setSelectedId('');

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
        <h3 className="text-base font-semibold">Transaction history</h3>
        {activity.length > 0 && (
          <select aria-label="Filter transactions" value={filter}
            onChange={(e) => { setFilter(e.target.value); setCount(8); }}
            className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700">
            <option value="all">All transactions</option>
            <option value="succeeded">Paid</option>
            <option value="pending">Pending</option>
            <option value="failed">Failed</option>
            <option value="refunded">Refunded</option>
            {deposits.length > 0 && <option value="deposit">Funds added</option>}
          </select>
        )}
      </div>
      {filtered.length === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed bg-slate-50/70 px-3 py-7 text-center text-sm text-slate-500">
          <ReceiptText size={24} className="text-slate-400" />
          {activity.length ? 'No transactions match this filter.' : 'Payment activity and receipts will appear here.'}
        </div>
      )}
      <div className="divide-y divide-slate-100">
        {filtered.slice(0, count).map((item) => {
          const payment = 'status' in item ? item : null;
          const outgoing = payment && payment.clientId === user?._id;
          const Icon = payment ? outgoing ? ArrowUpRight : ArrowDownLeft : Plus;
          const date = new Date(item.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
          const status = payment ? statuses[payment.status] : { label: 'Added', tone: 'emerald' as const };
          return (
            <button key={item._id} onClick={() => setSelectedId(item._id)}
              className="flex w-full items-center gap-3 rounded-lg py-4 text-left hover:bg-slate-50 sm:gap-4 sm:px-2">
              <span className={'hidden h-10 w-10 shrink-0 place-items-center rounded-full sm:grid ' +
                (outgoing ? 'bg-indigo-50 text-indigo-600' : 'bg-emerald-50 text-emerald-700')}>
                <Icon size={19} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-semibold">{payment?.title ?? 'Wallet top-up'}</span>
                <span className="block truncate text-xs text-slate-500">
                  {payment ? payment.counterparty + ' · ' + methodName(payment) : 'Demo funds'}
                </span>
                <span className="text-xs text-slate-500 sm:hidden">{date}</span>
              </span>
              <span className="hidden w-28 text-xs text-slate-500 sm:block">{date}</span>
              <span className="flex flex-col-reverse items-end gap-1 sm:flex-row sm:items-center sm:gap-5">
                <Badge tone={status.tone}>{status.label}</Badge>
                <span className="text-right text-sm font-semibold tabular-nums sm:min-w-28">{money(item.amountPaise)}</span>
              </span>
              <ChevronRight size={16} className="shrink-0 text-slate-400" />
            </button>
          );
        })}
      </div>
      {filtered.length > count && <button className="payment-secondary" onClick={() => setCount(count + 8)}>Show more</button>}
      {selected && ('status' in selected ? (
        <PaymentReceipt key={selectedId} payment={selected} title={selected.title}
          counterparty={selected.counterparty} events={events.filter((ev) => ev.paymentId === selectedId)}
          simulated={simulated} onClose={close} />
      ) : <DepositReceipt deposit={selected} onClose={close} />)}
    </div>
  );
}
