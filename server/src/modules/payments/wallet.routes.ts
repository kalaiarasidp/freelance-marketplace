import { Router } from 'express';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { depositBody, paymentIdParamSchema, resolveBody } from './payment.validation';
import { addFunds, paymentOverview, resolveDemoPayment } from './wallet.service';

export const walletRouter = Router();

walletRouter.get('/mine', requireAuth, requireRole('client', 'freelancer'),
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: await paymentOverview(req.user!) });
  }),
);

walletRouter.post('/deposits', requireAuth, requireRole('client'), validate({ body: depositBody }),
  asyncHandler(async (req, res) => {
    const deposit = await addFunds(req.user!.sub, req.body);
    res.json({ success: true, data: deposit });
  }),
);

walletRouter.post('/:id/resolve', requireAuth, requireRole('client'),
  validate({ params: paymentIdParamSchema, body: resolveBody }),
  asyncHandler(async (req, res) => {
    const data = await resolveDemoPayment(req.user!, String(req.params.id), req.body.outcome);
    res.json({ success: true, data });
  }),
);
