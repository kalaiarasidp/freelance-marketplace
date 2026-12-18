/** Apply the OpenAPI extension before defining API schemas. */
import { z } from 'zod';
import { extendZodWithOpenApi } from '@asteasolutions/zod-to-openapi';

extendZodWithOpenApi(z);

export { z };
// Re-export everything else from zod (ZodError, ZodSchema, etc.) unchanged.
export * from 'zod';
