import type { BrowserContext, Page, Worker } from '@playwright/test';
import { test, expect, site } from './fixtures';
import { controlPage, getSession, sendFrom, waitForSession } from './helpers';
import type { StartOverrides } from '../../lib/messaging';

const BLOCKED_URL = /\/blocked\.html\?url=http:\/\/blocked\.example/;

async function setup(
  context: BrowserContext,
  extensionId: string,
  worker: Worker,
  overrides: Partial<StartOverrides> = {},
  settingsPatch: Record<string, unknown> = {},
) {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, {
    type: 'settings/update',
    patch: {
      blocking: {
        blocklist: ['blocked.example'],
        allowlist: ['study.example'],
        softDelaySec: 1,
        ...((settingsPatch.blocking as object) ?? {}),
      },
      ...settingsPatch,
    },
  });
  const res = await sendFrom(ctrl, {
    type: 'session/start',
    overrides: { endMode: 'pomodoro', task: 'Essay', ...overrides },
  });
  expect(res.ok).toBe(true);
  const s = (await getSession(worker))!;
  return { ctrl, s };
}

/** Opens `url` in a new tab of the given window and returns its Page. */
async function openInWindow(
  context: BrowserContext,
  worker: Worker,
  windowId: number,
  url: string,
): Promise<Page> {
  const pagePromise = context.waitForEvent('page');
  await worker.evaluate(([w, u]) => chrome.tabs.create({ windowId: w, url: u }), [
    windowId,
    url,
  ] as const);
  return pagePromise;
}

/** The test server log, read directly (Node cannot resolve the fake *.example hosts). */
const server = (p: string) => fetch(`http://127.0.0.1:${process.env.FW_SITE_PORT}${p}`);
async function serverHits(): Promise<string[]> {
  return (await (await server('/__hits')).json()) as string[];
}

test('blocked site redirects inside the session window', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const { s } = await setup(context, extensionId, serviceWorker);
  const page = await openInWindow(context, serviceWorker, s.windowId, site('blocked.example/a'));
  await expect(page).toHaveURL(BLOCKED_URL);
  await expect(page.getByRole('heading', { name: 'blocked.example can wait' })).toBeVisible();
  await expect(page.getByText('Essay')).toBeVisible();
});

test('the same site loads normally in a regular window', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const { ctrl } = await setup(context, extensionId, serviceWorker);
  // ctrl lives in the original (non-session) window.
  await ctrl.goto(site('blocked.example/regular'));
  await expect(ctrl.locator('#where')).toHaveText('blocked.example/regular');
});

test('non-blocked sites load in the session window', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const { s } = await setup(context, extensionId, serviceWorker);
  const page = await openInWindow(context, serviceWorker, s.windowId, site('study.example/ok'));
  await expect(page.locator('#where')).toHaveText('study.example/ok');
});

for (const how of ['target=_blank', 'window.open'] as const) {
  test(`links opened with ${how} are blocked`, async ({ context, extensionId, serviceWorker }) => {
    const { s } = await setup(context, extensionId, serviceWorker);
    const page = await openInWindow(
      context,
      serviceWorker,
      s.windowId,
      site('study.example/links'),
    );
    await server('/__reset');

    const popupPromise = context.waitForEvent('page');
    await page.locator(how === 'window.open' ? '#open' : '#blank').click();
    const popup = await popupPromise;
    await expect(popup).toHaveURL(BLOCKED_URL);

    // Did the blocked URL ever reach the network (new-tab race)? Record it for the report;
    // the safety net in onTabUrlChanged still lands the tab on the block page either way.
    const leaked = (await serverHits()).filter((h) => h.startsWith('blocked.example'));
    test.info().annotations.push({
      type: 'new-tab race',
      description: leaked.length ? `leaked: ${leaked.join(', ')}` : 'no leak',
    });
  });
}

test('a same-tab link to a blocked site is blocked', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const { s } = await setup(context, extensionId, serviceWorker);
  const page = await openInWindow(context, serviceWorker, s.windowId, site('study.example/links'));
  await page.locator('#same').click();
  await expect(page).toHaveURL(BLOCKED_URL);
});

test('Task finished removes the rules', async ({ context, extensionId, serviceWorker }) => {
  const { ctrl, s } = await setup(context, extensionId, serviceWorker);
  expect(
    await serviceWorker.evaluate(() => chrome.declarativeNetRequest.getSessionRules()),
  ).not.toHaveLength(0);
  await sendFrom(ctrl, { type: 'session/finish' });
  await waitForSession(serviceWorker, (x) => x === null);
  expect(
    await serviceWorker.evaluate(() => chrome.declarativeNetRequest.getSessionRules()),
  ).toHaveLength(0);
  const page = await openInWindow(
    context,
    serviceWorker,
    s.windowId,
    site('blocked.example/after'),
  );
  await expect(page.locator('#where')).toHaveText('blocked.example/after');
});

test('hard mode hides the continue button', async ({ context, extensionId, serviceWorker }) => {
  const { s } = await setup(context, extensionId, serviceWorker, { strictness: 'hard' });
  const page = await openInWindow(context, serviceWorker, s.windowId, site('blocked.example/h'));
  await expect(page).toHaveURL(BLOCKED_URL);
  await expect(page.getByText(/This is a hard session/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Continue anyway/ })).toHaveCount(0);
});

test('hard mode refuses removing sites from the blocklist', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const { ctrl } = await setup(context, extensionId, serviceWorker, { strictness: 'hard' });
  const res = await sendFrom(ctrl, {
    type: 'settings/update',
    patch: { blocking: { blocklist: [] } },
  });
  expect(res.ok).toBe(false);
  const more = await sendFrom(ctrl, {
    type: 'settings/update',
    patch: { blocking: { blocklist: ['blocked.example', 'more.example'] } },
  });
  expect(more.ok).toBe(true);
});

test('soft mode unlocks the domain after the delay', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const { s } = await setup(context, extensionId, serviceWorker);
  const page = await openInWindow(context, serviceWorker, s.windowId, site('blocked.example/soft'));
  await expect(page).toHaveURL(BLOCKED_URL);
  const btn = page.getByRole('button', { name: /Continue anyway/ });
  await expect(btn).toBeDisabled();
  await expect(btn).toBeEnabled({ timeout: 5000 });
  await btn.click();
  await expect(page.locator('#where')).toHaveText('blocked.example/soft');
  const after = await getSession(serviceWorker);
  expect(after!.unlocked.map((u) => u.domain)).toEqual(['blocked.example']);
});

test('allowlist mode allows only listed sites', async ({ context, extensionId, serviceWorker }) => {
  const { s } = await setup(context, extensionId, serviceWorker, { ruleMode: 'allowlist' });
  const ok = await openInWindow(context, serviceWorker, s.windowId, site('study.example/a'));
  await expect(ok.locator('#where')).toHaveText('study.example/a');
  const blocked = await openInWindow(context, serviceWorker, s.windowId, site('blocked.example/b'));
  await expect(blocked).toHaveURL(BLOCKED_URL);
});
