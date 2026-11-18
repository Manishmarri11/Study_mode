import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 60_000,
  // Builds the test-only extension and starts the local site server.
  globalSetup: './tests/e2e/global-setup.ts',
  // Extensions share one persistent browser profile per test; run serially for stability.
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
});
