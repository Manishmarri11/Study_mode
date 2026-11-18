import { test, expect } from './fixtures';
import { controlPage, findPage, getSession, sendFrom, waitForSession } from './helpers';

test('start opens a new window with the pinned session tab', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  const res = await sendFrom(ctrl, {
    type: 'session/start',
    overrides: { endMode: 'custom', customMin: 10, task: 'Read chapter 3' },
  });
  expect(res.ok).toBe(true);

  const s = await getSession(serviceWorker);
  expect(s).not.toBeNull();
  expect(s!.task).toBe('Read chapter 3');
  expect(s!.endsAt! - s!.startedAt).toBe(10 * 60_000);

  const info = await serviceWorker.evaluate(
    async ({ windowId, tabId }) => {
      const tab = await chrome.tabs.get(tabId);
      const ctrlTabs = await chrome.windows.getAll();
      return { pinned: tab.pinned, tabWindow: tab.windowId, windows: ctrlTabs.length, windowId };
    },
    { windowId: s!.windowId, tabId: s!.sessionTabId },
  );
  expect(info.pinned).toBe(true);
  expect(info.tabWindow).toBe(s!.windowId);
  expect(info.windows).toBeGreaterThanOrEqual(2); // the original window is untouched

  const sessionPage = await findPage(context, (u) => u.includes('/session.html'));
  await expect(sessionPage.getByRole('timer')).toHaveText(/^(10:00|09:5\d)$/);
  await expect(sessionPage.getByText('Read chapter 3')).toBeVisible();
});

test('a second start focuses the existing session instead', async ({ context, extensionId }) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  const again = await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  expect(again).toMatchObject({ ok: false, error: 'already-active' });
});

test('Task finished ends the session, shows a summary and leaves the window open', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  const s = await getSession(serviceWorker);
  const sessionPage = await findPage(context, (u) => u.includes('/session.html'));

  await sessionPage.getByRole('button', { name: 'Task finished' }).click();
  await waitForSession(serviceWorker, (x) => x === null);
  await expect(sessionPage.getByRole('heading', { name: 'Session complete' })).toBeVisible();

  const stillOpen = await serviceWorker.evaluate(
    (id) =>
      chrome.windows.get(id).then(
        () => true,
        () => false,
      ),
    s!.windowId,
  );
  expect(stillOpen).toBe(true);

  const log = await serviceWorker.evaluate(() =>
    chrome.storage.local.get('log').then((d) => d.log as { endedBy: string }[]),
  );
  expect(log.at(-1)!.endedBy).toBe('finished');
});

test('closing the session window ends the session as windowClosed', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'untilFinished' } });
  const s = await getSession(serviceWorker);
  await serviceWorker.evaluate((id) => chrome.windows.remove(id), s!.windowId);
  await waitForSession(serviceWorker, (x) => x === null);
  const log = await serviceWorker.evaluate(() =>
    chrome.storage.local.get('log').then((d) => d.log as { endedBy: string }[]),
  );
  expect(log.at(-1)!.endedBy).toBe('windowClosed');
});

test('pause freezes the timer and resume continues it', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  const sessionPage = await findPage(context, (u) => u.includes('/session.html'));
  await sessionPage.getByRole('button', { name: 'Pause' }).click();
  const paused = await waitForSession(serviceWorker, (x) => x?.pausedAt != null);
  expect(paused!.pauseReason).toBe('user');
  await sessionPage.getByRole('button', { name: 'Resume' }).click();
  await waitForSession(serviceWorker, (x) => x?.pausedAt === null);
});
