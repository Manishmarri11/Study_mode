import type { BrowserContext, Page, Worker } from '@playwright/test';
import { test, expect, launchWithExtension, getServiceWorker, site } from './fixtures';
import { controlPage, findPage, getSession, sendFrom, waitForSession } from './helpers';
import type { ActiveSession } from '../../lib/schema';

type Marked = { __marker?: string };

/**
 * Restarts the extension service worker, as Chrome does when it's idle: leaves an in-memory
 * marker, closes the worker's target over the browser-level DevTools Protocol (page-level
 * ServiceWorker.stopAllWorkers does not affect extension workers), wakes it with a message,
 * and checks the marker is gone. Playwright keeps the same Worker handle across restarts.
 */
async function restartWorker(
  context: BrowserContext,
  extensionId: string,
  page: Page,
  worker: Worker,
): Promise<void> {
  await worker.evaluate(() => ((globalThis as Marked).__marker = 'old'));
  const cdp = await context.browser()!.newBrowserCDPSession();
  const { targetInfos } = await cdp.send('Target.getTargets');
  const sw = targetInfos.find((t) => t.type === 'service_worker' && t.url.includes(extensionId));
  await cdp.send('Target.closeTarget', { targetId: sw!.targetId });
  await cdp.detach();
  await expect
    .poll(async () => {
      await sendFrom(page, { type: 'session/get-state' }); // any message wakes the worker
      return worker.evaluate(() => (globalThis as Marked).__marker).catch(() => 'stopping');
    })
    .toBeUndefined();
}

/** Edits activeSession from an extension page while the worker is stopped. */
async function patchSession(page: Page, patch: (s: ActiveSession) => ActiveSession) {
  const s = await page.evaluate(() =>
    chrome.storage.local.get('activeSession').then((d) => d.activeSession as ActiveSession),
  );
  await page.evaluate((v) => chrome.storage.local.set({ activeSession: v }), patch(s));
}

const rules = (w: Worker) => w.evaluate(() => chrome.declarativeNetRequest.getSessionRules());

test('restarting the service worker mid-session restores state, rules and alarms', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro', task: 'T' } });
  const before = await getSession(serviceWorker);
  const rulesBefore = await rules(serviceWorker);
  expect(rulesBefore.length).toBeGreaterThan(0);

  await restartWorker(context, extensionId, ctrl, serviceWorker);

  // It really restarted (in-memory marker gone); stored state, rules and alarms are intact.
  const after = await waitForSession(serviceWorker, (s) => s !== null);
  expect(after!.id).toBe(before!.id);
  expect(after!.endsAt).toBe(before!.endsAt);
  expect(await rules(serviceWorker)).toEqual(rulesBefore);
  const alarm = await serviceWorker.evaluate(() => chrome.alarms.get('phase-end'));
  expect(alarm!.scheduledTime).toBe(before!.endsAt);
});

test('timer that ended while the worker was asleep runs the end-of-phase transition', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });

  // The background holds no session state in memory, so editing storage and then
  // restarting is equivalent to the timer passing while the worker was asleep.
  await patchSession(ctrl, (s) => ({ ...s, endsAt: Date.now() - 5000 }));
  await restartWorker(context, extensionId, ctrl, serviceWorker);

  const s = await waitForSession(serviceWorker, (x) => x?.awaitingChoice === true);
  expect(s!.phase).toBe('focus');
});

test('a missing session tab is reopened on recovery', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  const before = await getSession(serviceWorker);

  // Simulate drift: storage points at a session tab that no longer exists.
  await patchSession(ctrl, (s) => ({ ...s, sessionTabId: 999_999, tabIds: [999_999] }));
  await restartWorker(context, extensionId, ctrl, serviceWorker);

  const after = await waitForSession(serviceWorker, (x) => !!x && x.sessionTabId !== 999_999);
  const tab = await serviceWorker.evaluate((id) => chrome.tabs.get(id), after!.sessionTabId);
  expect(tab.pinned).toBe(true);
  expect(tab.windowId).toBe(before!.windowId);
});

test('after a browser restart (window gone), recovery ends the session as windowClosed', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  // After a real restart, window and tab IDs from the old browser no longer exist.
  await patchSession(ctrl, (x) => ({
    ...x,
    windowId: 987_654,
    sessionTabId: 987_655,
    tabIds: [987_655],
  }));
  await restartWorker(context, extensionId, ctrl, serviceWorker);

  await waitForSession(serviceWorker, (x) => x === null);
  const log = await serviceWorker.evaluate(() =>
    chrome.storage.local.get('log').then((d) => d.log as { endedBy: string }[]),
  );
  expect(log.at(-1)!.endedBy).toBe('windowClosed');
  expect(await rules(serviceWorker)).toHaveLength(0);
});

/**
 * The same scenario with a REAL Chrome relaunch on a persistent profile. Opt-in
 * (FW_RELAUNCH_TEST=1): relaunching Playwright's Chromium on a reused profile can stall for
 * minutes on Windows, independent of the extension, which makes it too flaky for every run.
 */
// eslint-disable-next-line no-empty-pattern
test('real browser relaunch ends the session as windowClosed and clears rules', async ({}, testInfo) => {
  test.skip(!process.env.FW_RELAUNCH_TEST, 'set FW_RELAUNCH_TEST=1 to run a real relaunch');
  // Relaunching Chrome on an existing profile can be slow, especially on Windows.
  test.setTimeout(150_000);
  const profile = testInfo.outputPath('profile');

  let context = await launchWithExtension(profile);
  const worker = await getServiceWorker(context);
  const extensionId = new URL(worker.url()).host;
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  expect(await getSession(worker)).not.toBeNull();
  await context.close();
  // Let the first browser fully release the profile before relaunching on it.
  await new Promise((r) => setTimeout(r, 2000));

  // After relaunch the worker may start before Playwright attaches (no 'serviceworker'
  // event), so check everything from an extension page instead; opening it also wakes
  // the worker, whose startup recovery finalizes the stale session.
  context = await launchWithExtension(profile);
  try {
    const page = await controlPage(context, extensionId);
    await sendFrom(page, { type: 'session/get-state' });
    const read = () =>
      page.evaluate(async () => {
        const d = await chrome.storage.local.get(['activeSession', 'log']);
        const log = (d.log as { endedBy: string }[] | undefined) ?? [];
        return {
          active: d.activeSession !== undefined,
          lastEndedBy: log.at(-1)?.endedBy,
          rules: (await chrome.declarativeNetRequest.getSessionRules()).length,
        };
      });
    await expect.poll(read).toEqual({ active: false, lastEndedBy: 'windowClosed', rules: 0 });
  } finally {
    await context.close();
  }
});

test.describe('window focus (needs a headed browser)', () => {
  test.skip(!!process.env.HEADLESS, 'headless Chromium fires no window focus events');

  test('leaving the session window pauses the timer; returning resumes it', async ({
    context,
    extensionId,
    serviceWorker,
  }) => {
    const ctrl = await controlPage(context, extensionId);
    await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
    const s = await getSession(serviceWorker);
    const otherWindowId = await ctrl.evaluate(() => chrome.windows.getCurrent().then((w) => w.id!));

    await serviceWorker.evaluate(
      (id) => chrome.windows.update(id, { focused: true }),
      otherWindowId,
    );
    const paused = await waitForSession(serviceWorker, (x) => x?.pausedAt != null);
    expect(paused!.pauseReason).toBe('focusLoss');
    expect(paused!.focusLosses).toBe(1);

    await serviceWorker.evaluate((id) => chrome.windows.update(id, { focused: true }), s!.windowId);
    await waitForSession(serviceWorker, (x) => x?.pausedAt === null);
  });

  test('a brief focus blip does not pause', async ({ context, extensionId, serviceWorker }) => {
    const ctrl = await controlPage(context, extensionId);
    await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
    const s = await getSession(serviceWorker);
    const otherWindowId = await ctrl.evaluate(() => chrome.windows.getCurrent().then((w) => w.id!));
    await serviceWorker.evaluate(
      async ([other, session]) => {
        await chrome.windows.update(other, { focused: true });
        await new Promise((r) => setTimeout(r, 300));
        await chrome.windows.update(session, { focused: true });
      },
      [otherWindowId, s!.windowId] as const,
    );
    await new Promise((r) => setTimeout(r, 2500));
    const after = await getSession(serviceWorker);
    expect(after!.pausedAt).toBeNull();
    expect(after!.focusLosses).toBe(0);
  });

  test('focus loss is counted but does not pause when the setting is off', async ({
    context,
    extensionId,
    serviceWorker,
  }) => {
    const ctrl = await controlPage(context, extensionId);
    await sendFrom(ctrl, {
      type: 'settings/update',
      patch: { blocking: { pauseWhenWindowLosesFocus: false } },
    });
    await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
    const otherWindowId = await ctrl.evaluate(() => chrome.windows.getCurrent().then((w) => w.id!));
    await serviceWorker.evaluate(
      (id) => chrome.windows.update(id, { focused: true }),
      otherWindowId,
    );
    const s = await waitForSession(serviceWorker, (x) => (x?.focusLosses ?? 0) > 0);
    expect(s!.pausedAt).toBeNull();
  });
});

test('tabs moved out of / into the session window leave / join the blocking scope', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, {
    type: 'settings/update',
    patch: { blocking: { blocklist: ['blocked.example'] } },
  });
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  const s = (await getSession(serviceWorker))!;
  const otherWindowId = await ctrl.evaluate(() => chrome.windows.getCurrent().then((w) => w.id!));

  // A tab from the regular window dragged INTO the session window joins the scope.
  const ctrlTabId = await ctrl.evaluate(() => chrome.tabs.getCurrent().then((t) => t!.id!));
  await serviceWorker.evaluate(
    ([tab, win]) => chrome.tabs.move(tab, { windowId: win, index: -1 }),
    [ctrlTabId, s.windowId] as const,
  );
  await waitForSession(serviceWorker, (x) => !!x?.tabIds.includes(ctrlTabId));
  await ctrl.goto(site('blocked.example/moved-in'));
  await expect(ctrl).toHaveURL(/\/blocked\.html\?url=/);

  // ...and dragged back OUT leaves it.
  await serviceWorker.evaluate(
    ([tab, win]) => chrome.tabs.move(tab, { windowId: win, index: -1 }),
    [ctrlTabId, otherWindowId] as const,
  );
  await waitForSession(serviceWorker, (x) => !!x && !x.tabIds.includes(ctrlTabId));
  await ctrl.goto(site('blocked.example/moved-out'));
  await expect(ctrl.locator('#where')).toHaveText('blocked.example/moved-out');
});

test('the session page shows the summary after Finished from another window', async ({
  context,
  extensionId,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  const page = await findPage(context, (u) => u.includes('/session.html'));
  await sendFrom(ctrl, { type: 'session/finish' });
  await expect(page.getByRole('heading', { name: 'Session complete' })).toBeVisible();
});
