import { Router } from 'express';
import { env } from '../../config/env';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { HttpError } from '../../utils/HttpError';
import type { RequestWithRawBody } from './payment.controller';
import { createCheckout, verifyCheckout, receiveCapture } from './razorpay.service';
import { checkoutBody, orderBody } from './razorpay.validation';

export const razorpayRouter = Router();

razorpayRouter.use(['/razorpay', '/webhooks/razorpay'], (_req, _res, next) => {
  next(env.PAYMENT_MODE === 'razorpay' ? undefined : new HttpError(404, 'Razorpay is disabled'));
});

razorpayRouter.post('/razorpay/orders', requireAuth, requireRole('client'),
  validate({ body: orderBody }), asyncHandler(async (req, res) => {
    const data = await createCheckout(req.user!, req.body.milestoneId);
    res.json({ success: true, data });
  }),
);

razorpayRouter.post('/razorpay/verify', requireAuth, requireRole('client'),
  validate({ body: checkoutBody }), asyncHandler(async (req, res) => {
    await verifyCheckout(req.user!, req.body);
    res.json({ success: true, data: { verified: true } });
  }),
);

razorpayRouter.post('/webhooks/razorpay', asyncHandler(async (req, res) => {
  await receiveCapture((req as RequestWithRawBody).rawBody, req.header('X-Razorpay-Signature'));
  res.json({ success: true });
}));
