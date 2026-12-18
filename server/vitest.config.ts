import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // This setup file sets process.env BEFORE any app module is imported,
    // which prevents env.ts from calling process.exit(1) during tests.
    setupFiles: ['./src/vitest-setup.ts'],
    // Run test files serially — each spins up its own in-memory Mongoose.
    pool: 'forks',
    poolOptions: { forks: { singleFork: true } },
    globals: false,
    environment: 'node',
  },
});
