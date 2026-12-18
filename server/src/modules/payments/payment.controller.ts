/**
 * Payment controller — HTTP only.
 */
import { Request, Response } from 'express';
import { ApiResponse } from '../../types';
import { asyncHandler } from '../../utils/asyncHandler';
import { paymentService } from './payment.service';
import {
  CreatePaymentInput,
  PaymentContractIdParam,
  PaymentIdParam,
  RefundPaymentInput,
} from './payment.validation';

export interface RequestWithRawBody extends Request {
  rawBody?: Buffer;
}

export const paymentController = {
  listForContract: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { contractId } = req.params as unknown as PaymentContractIdParam;
    const data = await paymentService.listForContract(contractId, req.user!);
    const response: ApiResponse = { success: true, data };
    res.status(200).json(response);
  }),

  create: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const idempotencyKey = req.header('Idempotency-Key');
    const result = await paymentService.createForMilestone({
      actor: req.user!,
      idempotencyKey,
      input: req.body as CreatePaymentInput,
    });
    res.status(result.statusCode).json(result.body);
  }),

  getOne: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as PaymentIdParam;
    const { payment, derivedStatus, events } = await paymentService.getById(id, req.user!);
    const response: ApiResponse = {
      success: true,
      data: {
        payment,
        derivedStatus,
        events,
        ledgerMode: payment.ledgerMode,
      },
    };
    res.status(200).json(response);
  }),

  refund: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const { id } = req.params as unknown as PaymentIdParam;
    const { payment, event } = await paymentService.refund(
      id,
      req.user!,
      req.body as RefundPaymentInput,
    );
    const response: ApiResponse = {
      success: true,
      data: { payment, event, ledgerMode: 'SIMULATED_INTERNAL_LEDGER' },
      message: 'Payment refunded on simulated internal ledger',
    };
    res.status(200).json(response);
  }),

  reconcile: asyncHandler(async (_req: Request, res: Response): Promise<void> => {
    const report = await paymentService.reconcilePayments();
    const response: ApiResponse = { success: true, data: report };
    res.status(200).json(response);
  }),

  simulatedWebhook: asyncHandler(async (req: Request, res: Response): Promise<void> => {
    const reqWithRaw = req as RequestWithRawBody;
    const result = await paymentService.processSimulatedWebhook({
      rawBody: reqWithRaw.rawBody,
      signatureHeader: req.header('X-Webhook-Signature'),
      timestampHeader: req.header('X-Webhook-Timestamp'),
    });
    const response: ApiResponse = {
      success: true,
      data: result,
      message: result.duplicate ? 'Duplicate webhook event ignored' : 'Webhook processed',
    };
    res.status(200).json(response);
  }),
};
