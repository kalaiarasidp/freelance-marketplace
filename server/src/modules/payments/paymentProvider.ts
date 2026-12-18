/**
 * PaymentProvider abstraction + MockPaymentProvider.
 *
 * IMPORTANT: Everything in this module models a SIMULATED INTERNAL LEDGER,
 * NOT real money movement or legal escrow.
 */
import { randomUUID } from 'crypto';

export type MockSimulationMode =
  | 'success'
  | 'failure'
  | 'pending'
  | 'delayed'
  | 'timeout';

export type MockRefundMode = 'success' | 'failure' | 'timeout';

export interface ProviderChargeInput {
  paymentId: string;
  amountPaise: number;
  simulationMode?: MockSimulationMode;
}

export interface ProviderChargeResult {
  providerRef: string;
  outcome: 'succeeded' | 'failed' | 'pending' | 'delayed_pending' | 'timed_out';
  reason?: string;
}

export interface ProviderRefundInput {
  paymentId: string;
  providerRef: string;
  amountPaise: number;
  simulationMode?: MockRefundMode;
}

export interface ProviderRefundResult {
  refundRef: string;
  outcome: 'refunded' | 'failed' | 'timed_out';
  reason?: string;
}

export interface PaymentProvider {
  readonly name: string;
  readonly ledgerMode: 'SIMULATED_INTERNAL_LEDGER' | 'RAZORPAY';
  charge(input: ProviderChargeInput): Promise<ProviderChargeResult>;
  refund(input: ProviderRefundInput): Promise<ProviderRefundResult>;
}

export class MockPaymentProvider implements PaymentProvider {
  public readonly name = 'mock_internal_ledger';
  public readonly ledgerMode = 'SIMULATED_INTERNAL_LEDGER' as const;
  private readonly delayedJobs = new Map<string, Promise<ProviderChargeResult>>();

  constructor(private readonly delayMs: number = 30) {}

  async charge(input: ProviderChargeInput): Promise<ProviderChargeResult> {
    const mode = input.simulationMode ?? 'success';
    const providerRef = `sim_chg_${randomUUID().slice(0, 12)}`;

    if (mode === 'success') {
      return { providerRef, outcome: 'succeeded' };
    }

    if (mode === 'failure') {
      return {
        providerRef,
        outcome: 'failed',
        reason: 'Simulated internal ledger provider declined the transfer',
      };
    }

    if (mode === 'pending') {
      return {
        providerRef,
        outcome: 'pending',
        reason: 'Simulated pending confirmation',
      };
    }

    if (mode === 'timeout') {
      return {
        providerRef,
        outcome: 'timed_out',
        reason: 'Simulated provider network timeout',
      };
    }

    // Delayed confirmation: returns immediately as delayed_pending, and settles
    // asynchronously after `delayMs` when awaited via `awaitDelayedConfirmation`.
    const delayedPromise = new Promise<ProviderChargeResult>((resolve) => {
      const timer = setTimeout(() => {
        resolve({ providerRef, outcome: 'succeeded' });
      }, this.delayMs);
      timer.unref();
    });
    this.delayedJobs.set(providerRef, delayedPromise);

    return {
      providerRef,
      outcome: 'delayed_pending',
      reason: 'Simulated delayed confirmation scheduled',
    };
  }

  /** Resolves once a simulated delayed charge completes. */
  async awaitDelayedConfirmation(providerRef: string): Promise<ProviderChargeResult | null> {
    const job = this.delayedJobs.get(providerRef);
    if (!job) return null;
    const result = await job;
    this.delayedJobs.delete(providerRef);
    return result;
  }

  async refund(input: ProviderRefundInput): Promise<ProviderRefundResult> {
    const mode = input.simulationMode ?? 'success';
    const refundRef = `sim_ref_${randomUUID().slice(0, 12)}`;

    if (mode === 'failure') {
      return {
        refundRef,
        outcome: 'failed',
        reason: 'Simulated refund rejection',
      };
    }

    if (mode === 'timeout') {
      return {
        refundRef,
        outcome: 'timed_out',
        reason: 'Simulated refund timeout',
      };
    }

    return { refundRef, outcome: 'refunded' };
  }
}
