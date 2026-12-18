/**
 * Payment routes — simulated internal ledger (not escrow).
 * Note: `/reconcile` and `/webhooks/simulated` are registered BEFORE `/:id`
 * so Express does not treat `"reconcile"` as an `:id` parameter.
 */
import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { paymentController } from './payment.controller';
import { razorpayRouter } from './razorpay.routes';
import { walletRouter } from './wallet.routes';
import {
  createPaymentBodySchema,
  paymentContractIdParamSchema,
  paymentIdParamSchema,
  refundPaymentBodySchema,
} from './payment.validation';

const contractPaymentsRouter = Router({ mergeParams: true });

contractPaymentsRouter.get(
  '/',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: paymentContractIdParamSchema }),
  paymentController.listForContract,
);

const router = Router();
router.use(razorpayRouter);
router.use(walletRouter);

router.post(
  '/webhooks/simulated',
  paymentController.simulatedWebhook,
);

router.get(
  '/reconcile',
  requireAuth,
  requireRole('admin'),
  paymentController.reconcile,
);

router.post(
  '/',
  requireAuth,
  requireRole('client'),
  validate({ body: createPaymentBodySchema }),
  paymentController.create,
);

router.get(
  '/:id',
  requireAuth,
  requireRole('client', 'freelancer', 'admin'),
  validate({ params: paymentIdParamSchema }),
  paymentController.getOne,
);

router.post(
  '/:id/refund',
  requireAuth,
  requireRole('admin'),
  validate({ params: paymentIdParamSchema, body: refundPaymentBodySchema }),
  paymentController.refund,
);

export { contractPaymentsRouter, router as paymentRouter };
