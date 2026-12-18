import { Router } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/requireAuth';
import { requireRole } from '../../middleware/requireRole';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { HttpError } from '../../utils/HttpError';
import { Contract } from '../contracts/contract.model';
import { User } from '../users/user.model';
import { Gig } from './gig.model';
import { placeOrder } from './order.service';
import { gigInput, gigParams, gigQuery, gigUpdate, orderInput } from './gig.validation';

export const gigRouter = Router();
export const orderRouter = Router();
gigRouter.use(requireAuth);
orderRouter.use(requireAuth);

gigRouter.get('/', validate({ query: gigQuery }), asyncHandler(async (req, res) => {
  const query = req.query as unknown as z.infer<typeof gigQuery>;
  const pageSize = 12;
  const filter = {
    ...(query.mine ? { freelancerId: req.user!.sub } : { active: true }),
    ...(query.q && { $text: { $search: query.q } }),
    ...(query.category && { category: query.category }),
  };
  const sorts = {
    price: { pricePaise: 1, _id: 1 },
    delivery: { deliveryDays: 1, _id: 1 },
    newest: { createdAt: -1, _id: -1 },
  } as const;
  const gigs = await Gig.find(filter).sort(sorts[query.sort ?? 'newest'])
    .skip(((query.page ?? 1) - 1) * pageSize).limit(pageSize + 1);
  res.json({ success: true, data: { gigs: gigs.slice(0, pageSize), hasNext: gigs.length > pageSize } });
}));

gigRouter.post('/', requireRole('freelancer'), validate({ body: gigInput }),
  asyncHandler(async (req, res) => {
    const seller = await User.findById(req.user!.sub).select('name');
    if (!seller) throw new HttpError(404, 'Freelancer account unavailable');
    const gig = await Gig.create({ ...req.body, freelancerId: seller._id, seller: seller.name });
    res.status(201).json({ success: true, data: gig });
  }),
);

gigRouter.patch('/:id', requireRole('freelancer'), validate({ params: gigParams, body: gigUpdate }),
  asyncHandler(async (req, res) => {
    const { revision, ...changes } = req.body as z.infer<typeof gigUpdate>;
    const gig = await Gig.findOneAndUpdate(
      { _id: req.params.id, freelancerId: req.user!.sub, revision },
      { $set: changes, $inc: { revision: 1 } },
      { new: true, runValidators: true },
    );
    if (!gig) throw new HttpError(409, 'Listing unavailable or changed. Refresh your listings.');
    res.json({ success: true, data: gig });
  }),
);

orderRouter.post('/', requireRole('client'), validate({ body: orderInput }),
  asyncHandler(async (req, res) => {
    const contract = await placeOrder(req.user!.sub, req.body);
    res.json({ success: true, data: contract });
  }),
);

orderRouter.get('/', requireRole('client', 'freelancer'), asyncHandler(async (req, res) => {
  const party = req.user!.role === 'client' ? 'clientId' : 'freelancerId';
  const contracts = await Contract.find({ [party]: req.user!.sub, gigOrder: { $exists: true } })
    .sort({ createdAt: -1, _id: -1 });
  res.json({ success: true, data: { contracts } });
}));
