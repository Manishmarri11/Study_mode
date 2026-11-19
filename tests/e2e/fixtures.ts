import { test as base, chromium, type BrowserContext, type Worker } from '@playwright/test';
import path from 'node:path';

const extensionPath = path.resolve('.output-e2e/chrome-mv3');

/** Launches Chromium with the test build loaded. Pass a userDataDir to reuse a profile. */
export async function launchWithExtension(userDataDir = ''): Promise<BrowserContext> {
  const port = process.env.FW_SITE_PORT;
  return chromium.launchPersistentContext(userDataDir, {
    channel: 'chromium',
    headless: !!process.env.HEADLESS,
    args: [
      `--disable-extensions-except=${extensionPath}`,
      `--load-extension=${extensionPath}`,
      // Serve every *.example host from the local test server (see global-setup.ts).
      `--host-resolver-rules=MAP *.example 127.0.0.1:${port}`,
      // Plain http test sites: don't let Chrome try https first.
      '--disable-features=HttpsUpgrades,HttpsFirstBalancedModeAutoEnable',
      // Profile reuse (browser restart test): no first-run or "restore pages" UI.
      '--no-first-run',
      '--no-default-browser-check',
      '--hide-crash-restore-bubble',
    ],
  });
}

export async function getServiceWorker(context: BrowserContext): Promise<Worker> {
  const [worker] = context.serviceWorkers();
  return worker ?? context.waitForEvent('serviceworker');
}

type Fixtures = {
  context: BrowserContext;
  extensionId: string;
  serviceWorker: Worker;
};

export const test = base.extend<Fixtures>({
  // eslint-disable-next-line no-empty-pattern
  context: async ({}, use) => {
    const context = await launchWithExtension();
    await use(context);
    await context.close();
  },
  serviceWorker: async ({ context }, use) => {
    await use(await getServiceWorker(context));
  },
  extensionId: async ({ serviceWorker }, use) => {
    await use(new URL(serviceWorker.url()).host);
  },
});

export const expect = test.expect;

export const site = (hostPath: string) => `http://${hostPath}`;
