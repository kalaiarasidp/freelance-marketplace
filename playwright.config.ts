import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: false,
  workers: 1,
  retries: process.env['CI'] ? 1 : 0,
  timeout: 90_000,
  expect: {
    timeout: 15_000,
  },
  use: {
    baseURL: 'http://localhost:5184',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: [
    {
      command: 'npm exec --workspace=server -- ts-node-dev --transpile-only ../e2e/start-api.ts',
      env: { PORT: '4184', CLIENT_ORIGIN: 'http://localhost:5184' },
      url: 'http://127.0.0.1:4184/health/ready',
      reuseExistingServer: false,
      timeout: 180_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
    {
      command: 'npm run dev --workspace=client -- --port 5184 --strictPort',
      env: { DEV_API_TARGET: 'http://127.0.0.1:4184' },
      url: 'http://localhost:5184',
      reuseExistingServer: false,
      timeout: 60_000,
      stdout: 'pipe',
      stderr: 'pipe',
    },
  ],
});
