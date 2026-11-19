import type { Worker } from '@playwright/test';
import { test, expect } from './fixtures';
import { controlPage, sendFrom, waitForSession } from './helpers';

const offscreenOpen = (w: Worker) =>
  w.evaluate(async () => {
    const ctx = await chrome.runtime.getContexts({
      contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    });
    return ctx.length > 0;
  });

const ambientState = (w: Worker) =>
  w.evaluate(() => chrome.storage.session.get('ambient').then((d) => d.ambient ?? null));

test('background noise plays during focus, stops on pause, resumes, and ends with the session', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, {
    type: 'settings/update',
    patch: { music: { source: 'ambient', ambientType: 'pink', volume: 0.2, fadeSec: 0 } },
  });
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });

  await expect.poll(() => ambientState(serviceWorker)).toBe('pink|0.2');
  expect(await offscreenOpen(serviceWorker)).toBe(true);

  await sendFrom(ctrl, { type: 'session/pause' });
  await expect.poll(() => ambientState(serviceWorker)).toBeNull();
  // Faded out with nothing else playing: the audio document closes itself.
  await expect.poll(() => offscreenOpen(serviceWorker)).toBe(false);

  await sendFrom(ctrl, { type: 'session/resume' });
  await expect.poll(() => ambientState(serviceWorker)).toBe('pink|0.2');

  await sendFrom(ctrl, { type: 'session/finish' });
  await waitForSession(serviceWorker, (s) => s === null);
  await expect.poll(() => offscreenOpen(serviceWorker)).toBe(false);
  expect(await ambientState(serviceWorker)).toBeNull();
});

test('changing noise type mid-session switches the sound', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, {
    type: 'settings/update',
    patch: { music: { source: 'ambient', ambientType: 'brown', volume: 0.3, fadeSec: 0 } },
  });
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  await expect.poll(() => ambientState(serviceWorker)).toBe('brown|0.3');
  await sendFrom(ctrl, { type: 'settings/update', patch: { music: { ambientType: 'white' } } });
  await expect.poll(() => ambientState(serviceWorker)).toBe('white|0.3');
});

test('alarm ending does not cut off background noise', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, {
    type: 'settings/update',
    patch: {
      music: {
        source: 'ambient',
        volume: 0.2,
        fadeSec: 0,
        playDuring: { focus: true, break: true },
      },
      timer: { autoStartNext: true },
    },
  });
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  await expect.poll(() => ambientState(serviceWorker)).not.toBeNull();

  // End the focus phase: auto-start moves to a break (noise continues) and the chime plays.
  await serviceWorker.evaluate(async () => {
    const d = await chrome.storage.local.get('activeSession');
    const s = d.activeSession as { endsAt: number };
    await chrome.storage.local.set({ activeSession: { ...s, endsAt: Date.now() - 1000 } });
    await chrome.alarms.create('phase-end', { when: Date.now() });
  });
  await waitForSession(serviceWorker, (s) => s?.phase === 'break');
  // Well after the chime finished, the document is still open for the noise.
  await new Promise((r) => setTimeout(r, 4000));
  expect(await offscreenOpen(serviceWorker)).toBe(true);
  expect(await ambientState(serviceWorker)).not.toBeNull();
});
