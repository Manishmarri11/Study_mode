import type { Worker } from '@playwright/test';
import { test, expect } from './fixtures';
import { controlPage, findPage, getSession, sendFrom, waitForSession } from './helpers';

/** Moves endsAt into the past and fires the phase-end alarm now (unpacked: no 30 s minimum). */
async function expirePhase(worker: Worker): Promise<void> {
  await worker.evaluate(async () => {
    const d = await chrome.storage.local.get('activeSession');
    const s = d.activeSession as { endsAt: number; phaseStartedAt: number };
    const shift = s.endsAt - Date.now() + 1000;
    await chrome.storage.local.set({
      activeSession: { ...s, endsAt: s.endsAt - shift, phaseStartedAt: s.phaseStartedAt - shift },
    });
    await chrome.alarms.create('phase-end', { when: Date.now() });
  });
}

async function offscreenOpen(worker: Worker): Promise<boolean> {
  return worker.evaluate(async () => {
    const ctx = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    });
    return ctx.length > 0;
  });
}

async function ringing(worker: Worker): Promise<boolean> {
  return worker.evaluate(() =>
    chrome.storage.session.get('ringing').then((d) => d.ringing === true),
  );
}

test('timer end asks what next, plays the alarm, then closes the audio document', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  const page = await findPage(context, (u) => u.includes('/session.html'));

  await expirePhase(serviceWorker);
  await waitForSession(serviceWorker, (s) => s?.awaitingChoice === true);
  await expect(page.getByRole('heading', { name: /Focus block done/ })).toBeVisible();
  await expect.poll(() => offscreenOpen(serviceWorker)).toBe(true);
  // Non-repeating chime: the offscreen document reports idle and is closed.
  await expect.poll(() => offscreenOpen(serviceWorker), { timeout: 10_000 }).toBe(false);
  expect(await ringing(serviceWorker)).toBe(false);
});

test('repeat until dismissed keeps ringing until Stop alarm', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, {
    type: 'settings/update',
    patch: { alarm: { repeatUntilDismissed: true } },
  });
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  const page = await findPage(context, (u) => u.includes('/session.html'));

  await expirePhase(serviceWorker);
  await expect.poll(() => ringing(serviceWorker)).toBe(true);
  // Still ringing after the first chime would have ended.
  await page.waitForTimeout(3500);
  expect(await offscreenOpen(serviceWorker)).toBe(true);

  await page.getByRole('button', { name: 'Stop alarm' }).click();
  await expect.poll(() => ringing(serviceWorker)).toBe(false);
  await expect.poll(() => offscreenOpen(serviceWorker)).toBe(false);
});

test('taking a break also silences a ringing alarm', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, {
    type: 'settings/update',
    patch: { alarm: { repeatUntilDismissed: true } },
  });
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  await expirePhase(serviceWorker);
  await expect.poll(() => ringing(serviceWorker)).toBe(true);

  await sendFrom(ctrl, { type: 'session/take-break' });
  expect(await ringing(serviceWorker)).toBe(false);
  const s = await getSession(serviceWorker);
  expect(s!.phase).toBe('break');
});

test('sound "none" never opens the audio document', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'settings/update', patch: { alarm: { sound: 'none' } } });
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  await expirePhase(serviceWorker);
  await waitForSession(serviceWorker, (s) => s?.awaitingChoice === true);
  expect(await offscreenOpen(serviceWorker)).toBe(false);
});

test('warning alarm is scheduled before the end of focus', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'settings/update', patch: { alarm: { warnBeforeMin: 2 } } });
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  const s = await getSession(serviceWorker);
  const warn = await serviceWorker.evaluate(() => chrome.alarms.get('phase-warn'));
  expect(warn!.scheduledTime).toBe(s!.endsAt! - 2 * 60_000);
});

test('badge shows minutes left', async ({ context, extensionId, serviceWorker }) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'custom', customMin: 10 } });
  await expect
    .poll(() => serviceWorker.evaluate(() => chrome.action.getBadgeText({})))
    .toMatch(/^(10|9)m$/);
});
