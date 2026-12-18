/**
 * config/openapi.ts — Single OpenAPI registry for the whole app.
 *
 * Design decisions:
 *
 * 1. Registry pattern: every module registers its schemas and paths here via
 *    `registry`. We import the registry in each module's validation file so
 *    the registration happens at module-load time (before the server starts).
 *
 * 2. generateSpec() is called once at startup and cached. It's a pure
 *    function over the registry — no overhead per request.
 *
 * 3. We deliberately do NOT use express-openapi-validator for route validation
 *    because Zod is already doing that job. The spec is for documentation only.
 *
 * Usage — in a validation file:
 *   import { registry } from '../../config/openapi';
 *   registry.registerPath({ method: 'post', path: '/api/users/register', ... });
 */
import { OpenAPIRegistry, OpenApiGeneratorV3 } from '@asteasolutions/zod-to-openapi';
import { OpenAPIObjectConfig } from '@asteasolutions/zod-to-openapi/dist/v3.0/openapi-generator';

export const registry = new OpenAPIRegistry();

// Register the JWT Bearer security scheme once; individual route registrations
// reference it by name ("bearerAuth").
registry.registerComponent('securitySchemes', 'bearerAuth', {
  type: 'http',
  scheme: 'bearer',
  bearerFormat: 'JWT',
});

export function generateSpec(): ReturnType<OpenApiGeneratorV3['generateDocument']> {
  const config: OpenAPIObjectConfig = {
    openapi: '3.0.0',
    info: {
      title: 'SkillBridge API',
      version: '1.0.0',
      description:
        'Freelance marketplace REST API. All money amounts are integer **paise** (₹1 = 100 paise).',
    },
    servers: [{ url: '/api', description: 'Current server' }],
  };
  const generator = new OpenApiGeneratorV3(registry.definitions);
  return generator.generateDocument(config);
}
