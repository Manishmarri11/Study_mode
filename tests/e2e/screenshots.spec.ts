/**
 * Store screenshots at 1280x800. Not part of the normal test run:
 *   SCREENSHOTS=1 npx playwright test screenshots
 * Output: store/screenshots/*.png
 */
import type { Page } from '@playwright/test';
import { test, expect, site } from './fixtures';
import { controlPage, findPage, getSession, sendFrom } from './helpers';

test.skip(!process.env.SCREENSHOTS, 'set SCREENSHOTS=1 to generate store screenshots');

const OUT = 'store/screenshots';
const SIZE = { width: 1280, height: 800 };

async function shoot(page: Page, name: string) {
  await page.setViewportSize(SIZE);
  await page.waitForTimeout(1200); // let theme changes and transitions settle
  await page.screenshot({ path: `${OUT}/${name}.png` });
}

/** A believable week of history so the history view isn't empty. */
function sampleLog(now: number) {
  const tasks = [
    'Chapter 4 problems',
    'Lab report',
    'Essay outline',
    'Flashcards',
    'Reading notes',
  ];
  const out = [];
  for (let day = 6; day >= 0; day--) {
    const sessions = day === 2 ? 0 : 1 + (day % 3);
    for (let i = 0; i < sessions; i++) {
      const d = new Date(now);
      d.setDate(d.getDate() - day);
      d.setHours(9 + i * 3, 15, 0, 0);
      out.push({
        id: `sample-${day}-${i}`,
        date: d.toISOString(),
        task: tasks[(day + i) % tasks.length],
        focusMinutes: [25, 50, 45, 30][(day + i) % 4],
        endedBy: (['timer', 'finished', 'finished', 'windowClosed'] as const)[(day * 2 + i) % 4],
        focusLosses: (day + i) % 3,
      });
    }
  }
  return out;
}

test('store screenshots', async ({ context, extensionId, serviceWorker }) => {
  const ctrl = await controlPage(context, extensionId);
  await ctrl.evaluate((log) => chrome.storage.local.set({ log }), sampleLog(Date.now()));
  await sendFrom(ctrl, {
    type: 'settings/update',
    patch: { blocking: { blocklist: ['blocked.example', 'reddit.com', 'youtube.com'] } },
  });

  // 1. Focus session
  await sendFrom(ctrl, {
    type: 'session/start',
    overrides: { endMode: 'pomodoro', task: 'Chapter 4 problems' },
  });
  const session = await findPage(context, (u) => u.includes('/session.html'));
  await expect(session.getByRole('timer')).toBeVisible();
  await shoot(session, '1-focus-session');

  // 2. Soft block page
  const s = (await getSession(serviceWorker))!;
  const pagePromise = context.waitForEvent('page');
  await serviceWorker.evaluate(([w, u]) => chrome.tabs.create({ windowId: w, url: u }), [
    s.windowId,
    site('blocked.example/feed'),
  ] as const);
  const blocked = await pagePromise;
  await expect(blocked).toHaveURL(/blocked\.html/);
  await blocked.waitForTimeout(3000);
  await shoot(blocked, '2-block-page');

  // 3. Break, dark forest theme
  await sendFrom(ctrl, {
    type: 'settings/update',
    patch: { theme: { preset: 'forest', mode: 'dark' } },
  });
  await sendFrom(ctrl, { type: 'session/skip' });
  await expect(session.locator('.break-idea')).toBeVisible();
  await shoot(session, '3-break-dark');

  // 4. Settings
  await sendFrom(ctrl, {
    type: 'settings/update',
    patch: { theme: { preset: 'calm', mode: 'light' } },
  });
  await sendFrom(ctrl, { type: 'session/finish' });
  // Replace the screenshot session's own log entry with the clean sample week.
  await ctrl.evaluate((log) => chrome.storage.local.set({ log }), sampleLog(Date.now()));
  const options = await context.newPage();
  await options.goto(`chrome-extension://${extensionId}/options.html`);
  await shoot(options, '4-settings');

  // 5. History
  await options.locator('#history').scrollIntoViewIfNeeded();
  await options.evaluate(() => document.getElementById('history')!.scrollIntoView());
  await shoot(options, '5-history');
});
