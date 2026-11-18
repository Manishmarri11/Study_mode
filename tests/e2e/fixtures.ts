import { test as base, chromium, type BrowserContext, type Worker } from '@playwright/test';
import path from 'node:path';

const extensionPath = path.resolve('.output-e2e/chrome-mv3');

type Fixtures = {
  context: BrowserContext;
  extensionId: string;
  serviceWorker: Worker;
};

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const port = process.env.FW_SITE_PORT;
    const context = await chromium.launchPersistentContext('', {
      channel: 'chromium',
      headless: !!process.env.HEADLESS,
      args: [
        `--disable-extensions-except=${extensionPath}`,
        `--load-extension=${extensionPath}`,
        // Serve every *.example host from the local test server (see global-setup.ts).
        `--host-resolver-rules=MAP *.example 127.0.0.1:${port}`,
        // Plain http test sites: don't let Chrome try https first.
        '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable',
      ],
    });
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    let [worker] = context.serviceWorkers();
    worker ??= await context.waitForEvent('serviceworker');
    await use(worker);
  },
  extensionId: async ({ serviceWorker }, use) => {
    await use(new URL(serviceWorker.url()).host);
  },
});

export const expect = test.expect;

export const site = (hostPath: string) => `http://${hostPath}`;
