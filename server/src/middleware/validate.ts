/**
 * middleware/validate.ts — Reusable Zod validation middleware.
 *
 * Design decisions:
 *
 * 1. Accepts separate schemas for body, params, and query. Routes declare only
 *    what they need; unused slots default to undefined (no-op).
 *
 * 2. Calls .parse() (throws on failure) rather than .safeParse() because
 *    asyncHandler already catches errors and forwards them to errorMiddleware,
 *    which handles ZodError → 400 VALIDATION_ERROR. No duplication needed.
 *
 * 3. Writes parsed data back to req.body / req.params / req.query so that
 *    Zod's transforms and defaults take effect for the downstream controller.
 *    Example: z.string().trim() actually trims the value.
 *
 * 4. TypeScript limitation: req.body is typed `any` by Express; we keep that
 *    rather than adding a generic RequestHandler<Params, ResBody, Body, Query>
 *    to every route. Runtime safety is guaranteed by the parse() call.
 *
 * Usage:
 *   router.post('/register',
 *     validate({ body: registerBodySchema }),
 *     userController.register,
 *   );
 */
import { Request, Response, NextFunction } from 'express';
import { ZodSchema } from 'zod';

interface ValidationSchemas {
  body?: ZodSchema;
  params?: ZodSchema;
  query?: ZodSchema;
}

export function validate(schemas: ValidationSchemas) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (schemas.body) req.body = schemas.body.parse(req.body);
      if (schemas.params) req.params = schemas.params.parse(req.params) as typeof req.params;
      if (schemas.query) req.query = schemas.query.parse(req.query) as typeof req.query;
      next();
    } catch (err) {
      next(err); // ZodError → errorMiddleware → 400 VALIDATION_ERROR
    }
  };
}
