import { test, expect } from './fixtures';
import { controlPage, findPage, getSession, sendFrom, waitForSession } from './helpers';
import type { Settings } from '../../lib/schema';

const settingsOf = (page: import('@playwright/test').Page) =>
  sendFrom(page, { type: 'session/get-state' }).then(
    (r) => (r as { state: { settings: Settings } }).state.settings,
  );

test('popup starts a session with one click and zero setup', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByRole('button', { name: 'Start' }).click();
  const s = await waitForSession(serviceWorker, (x) => x !== null);
  expect(s!.endMode).toBe('pomodoro');
  expect(s!.strictness).toBe('soft');
});

test('per-session overrides do not change saved defaults', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByLabel('What are you working on?').fill('Lab report');
  await popup.getByText('This session', { exact: true }).click();
  await popup.getByLabel('Hard (no way through)').check();
  await popup.getByLabel(/Allow only my list/).check();
  await popup.getByLabel('Open these tabs too').fill('study.example/notes');
  await popup.getByRole('button', { name: 'Start' }).click();

  const s = await waitForSession(serviceWorker, (x) => x !== null);
  expect(s).toMatchObject({ strictness: 'hard', ruleMode: 'allowlist', task: 'Lab report' });
  expect(s!.tabIds.length).toBe(2); // session tab + workspace tab

  const ctrl = await controlPage(context, extensionId);
  const st = await settingsOf(ctrl);
  expect(st.blocking.strictness).toBe('soft');
  expect(st.blocking.ruleMode).toBe('blocklist');
});

test('popup remembers the last length choice', async ({ context, extensionId }) => {
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await popup.getByLabel('Custom length in minutes').fill('40');
  await popup.getByRole('button', { name: 'Start' }).click();
  const ctrl = await controlPage(context, extensionId);
  await expect
    .poll(async () => (await settingsOf(ctrl)).lastChoice)
    .toEqual({
      endMode: 'custom',
      customMin: 40,
    });
});

test('options: preset, lengths and blocklist edits save', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await page.getByLabel(/Deep work/).click();
  await expect.poll(async () => (await settingsOf(page)).timer.focusMin).toBe(50);

  const focus = page.getByLabel('Focus length');
  await focus.fill('40');
  await focus.press('Enter');
  await expect
    .poll(async () => (await settingsOf(page)).timer)
    .toMatchObject({
      focusMin: 40,
      preset: 'custom',
    });

  await page
    .getByLabel('Blocked sites', { exact: true })
    .first()
    .fill('https://www.news.example/x');
  await page.getByRole('button', { name: 'Add' }).first().click();
  await expect(page.getByRole('button', { name: 'Remove news.example' })).toBeVisible();
  await expect
    .poll(async () => (await settingsOf(page)).blocking.blocklist)
    .toContain('news.example');

  await page.getByRole('button', { name: 'Remove news.example' }).click();
  await expect
    .poll(async () => (await settingsOf(page)).blocking.blocklist)
    .not.toContain('news.example');
});

test('options: invalid domain shows an error', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await page.getByLabel('Blocked sites', { exact: true }).first().fill('not a site');
  await page.getByRole('button', { name: 'Add' }).first().click();
  await expect(page.getByRole('alert')).toContainText('Enter a site');
});

test('options: export then import round-trips settings', async ({ context, extensionId }) => {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await sendFrom(page, { type: 'settings/update', patch: { timer: { focusMin: 33 } } });

  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export settings' }).click();
  const file = await (await downloadPromise).path();

  await sendFrom(page, { type: 'settings/reset' });
  await expect.poll(async () => (await settingsOf(page)).timer.focusMin).toBe(25);

  await page.getByLabel('Settings file to import').setInputFiles(file);
  await expect(page.getByText('Settings imported.')).toBeVisible();
  expect((await settingsOf(page)).timer.focusMin).toBe(33);
});

test('options: hard session locks loosening controls', async ({ context, extensionId }) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, {
    type: 'session/start',
    overrides: { endMode: 'pomodoro', strictness: 'hard' },
  });
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html`);
  await expect(page.getByText('A hard session is running.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Remove reddit.com' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Reset to defaults' })).toBeDisabled();
});

test('history lists finished sessions and can be cleared', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, {
    type: 'session/start',
    overrides: { endMode: 'pomodoro', task: 'Thesis' },
  });
  await sendFrom(ctrl, { type: 'session/finish' });
  await waitForSession(serviceWorker, (s) => s === null);

  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/options.html#history`);
  const log = page.getByRole('table', { name: 'Recent sessions, newest first' });
  await expect(log.getByRole('cell', { name: 'Thesis' })).toBeVisible();
  await expect(log.getByRole('cell', { name: 'Task finished' })).toBeVisible();

  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Clear history' }).click();
  await expect(page.getByText('No sessions yet.')).toBeVisible();
});

test('recent tasks are suggested in the popup', async ({ context, extensionId, serviceWorker }) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, {
    type: 'session/start',
    overrides: { endMode: 'pomodoro', task: 'Organic chem' },
  });
  await sendFrom(ctrl, { type: 'session/finish' });
  await waitForSession(serviceWorker, (s) => s === null);
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(popup.locator('datalist option[value="Organic chem"]')).toHaveCount(1);
});

test('break shows a break idea on the session page', async ({
  context,
  extensionId,
  serviceWorker,
}) => {
  const ctrl = await controlPage(context, extensionId);
  await sendFrom(ctrl, { type: 'session/start', overrides: { endMode: 'pomodoro' } });
  const page = await findPage(context, (u) => u.includes('/session.html'));
  await sendFrom(ctrl, { type: 'session/skip' });
  await waitForSession(serviceWorker, (s) => s?.phase === 'break');
  await expect(page.locator('.break-idea')).toBeVisible();
  expect((await getSession(serviceWorker))!.phase).toBe('break');
});
