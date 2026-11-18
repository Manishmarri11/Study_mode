import { test, expect } from './fixtures';

test('extension loads with a service worker', async ({ extensionId, context }) => {
  expect(extensionId).toMatch(/^[a-p]{32}$/);
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  await expect(page.locator('body')).toContainText('Focus Window');
});
