import type { BrowserContext, Page, Worker } from '@playwright/test';
import type { ActiveSession } from '../../lib/schema';
import type { Request, Response } from '../../lib/messaging';

/** An extension page we can send messages from (the background only accepts our own pages). */
export async function controlPage(context: BrowserContext, extensionId: string): Promise<Page> {
  const page = await context.newPage();
  await page.goto(`chrome-extension://${extensionId}/popup.html`);
  return page;
}

export async function sendFrom(page: Page, req: Request): Promise<Response> {
  return page.evaluate((r) => chrome.runtime.sendMessage(r) as Promise<Response>, req);
}

export async function getSession(worker: Worker): Promise<ActiveSession | null> {
  return worker.evaluate(async () => {
    const d = await chrome.storage.local.get('activeSession');
    return (d.activeSession as ActiveSession | undefined) ?? null;
  });
}

export async function waitForSession(
  worker: Worker,
  predicate: (s: ActiveSession | null) => boolean,
  timeout = 10_000,
): Promise<ActiveSession | null> {
  const start = Date.now();
  for (;;) {
    const s = await getSession(worker);
    if (predicate(s)) return s;
    if (Date.now() - start > timeout) throw new Error('Timed out waiting for session state');
    await new Promise((r) => setTimeout(r, 100));
  }
}

export async function findPage(
  context: BrowserContext,
  match: (url: string) => boolean,
  timeout = 10_000,
): Promise<Page> {
  const existing = context.pages().find((p) => match(p.url()));
  if (existing) return existing;
  return context.waitForEvent('page', { predicate: (p) => match(p.url()), timeout });
}
