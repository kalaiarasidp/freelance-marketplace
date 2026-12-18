/**
 * vitest-setup.ts — runs before any test file is imported.
 */
process.env['NODE_ENV'] = 'test';
process.env['PAYMENT_MODE'] = 'simulated';
process.env['PORT'] = '4001';
process.env['MONGODB_URI'] = 'mongodb://127.0.0.1:27017/skillbridge-test';
process.env['JWT_SECRET'] = 'test-secret-at-least-16-chars';
process.env['JWT_ACCESS_EXPIRES_IN'] = '15m';
process.env['JWT_REFRESH_EXPIRES_DAYS'] = '7';
process.env['WEBHOOK_SECRET'] = 'test-webhook-secret-at-least-16';
process.env['RUN_WORKER_IN_PROCESS'] = 'false';
process.env['WORKER_POLL_INTERVAL_MS'] = '100';
process.env['UPLOAD_DIR'] = './uploads-test';
process.env['MAX_UPLOAD_BYTES'] = String(1024 * 1024); // 1 MB in tests
process.env['CLIENT_ORIGIN'] = 'http://localhost:5173';
