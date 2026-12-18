import { z } from '../../lib/zod';
import { registry } from '../../config/openapi';
import { ALLOWED_CATEGORIES } from '../../constants/skills';
import { contractDtoSchema } from '../contracts/contract.validation';

const id = z.string().regex(/^[a-f0-9]{24}$/);
export const gigParams = z.object({ id });
export const gigInput = z.object({
  title: z.string().trim().min(5).max(120),
  description: z.string().trim().min(20).max(1000),
  category: z.enum(ALLOWED_CATEGORIES),
  pricePaise: z.number().int().min(100).max(100000000),
  deliveryDays: z.number().int().min(1).max(365),
}).strict().openapi('GigInput');

export const gigUpdate = z.object(gigInput.shape).partial().extend({
  active: z.boolean().optional(),
  revision: z.number().int().positive(),
}).strict();

export const gigQuery = z.object({
  q: z.string().trim().min(1).max(100).optional(),
  category: z.enum(ALLOWED_CATEGORIES).optional(),
  mine: z.literal('true').optional(),
  sort: z.enum(['newest', 'price', 'delivery']).optional(),
  page: z.coerce.number().int().min(1).max(100000).optional(),
});

export const orderInput = z.object({
  gigId: id,
  revision: z.number().int().positive(),
  expectedPaise: z.number().int().positive(),
  brief: z.string().trim().min(5).max(900),
  requestId: z.string().uuid(),
}).strict();

const gig = gigInput.extend({
  _id: id, seller: z.string(), freelancerId: id, active: z.boolean(),
  revision: z.number().int(), orderCount: z.number().int(),
}).openapi('Gig');

function response(data: z.ZodTypeAny) {
  return {
    description: 'Success',
    content: { 'application/json': { schema: z.object({ success: z.literal(true), data }) } },
  };
}

function body(schema: z.ZodTypeAny) {
  return { required: true, content: { 'application/json': { schema } } };
}

const auth = { security: [{ bearerAuth: [] }], tags: ['Gigs and orders'] };
registry.registerPath({
  ...auth, method: 'get', path: '/gigs', summary: 'Browse services or manage your listings',
  request: { query: gigQuery },
  responses: { 200: response(z.object({ gigs: z.array(gig), hasNext: z.boolean() })) },
});
registry.registerPath({
  ...auth, method: 'post', path: '/gigs', summary: 'Publish a service',
  request: { body: body(gigInput) }, responses: { 201: response(gig) },
});
registry.registerPath({
  ...auth, method: 'patch', path: '/gigs/{id}', summary: 'Edit, pause or resume a service',
  request: { params: gigParams, body: body(gigUpdate) }, responses: { 200: response(gig) },
});
registry.registerPath({
  ...auth, method: 'post', path: '/orders', summary: 'Order a fixed-price service',
  request: { body: body(orderInput) }, responses: { 200: response(contractDtoSchema) },
});
registry.registerPath({
  ...auth, method: 'get', path: '/orders', summary: 'List my purchases and sales',
  responses: { 200: response(z.object({ contracts: z.array(contractDtoSchema) })) },
});
