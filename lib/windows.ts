/**
 * Creating and inspecting the session window. Uses only tab/window IDs and bounds,
 * which do not require the "tabs" permission.
 */
import { browser } from 'wxt/browser';

export function sessionPageUrl(sessionId: string): string {
  return browser.runtime.getURL(`/session.html?session=${encodeURIComponent(sessionId)}`);
}

export type CreatedWindow = { windowId: number; sessionTabId: number; tabIds: number[] };

/**
 * Opens a normal window sized like the user's current one, with session.html pinned first
 * and optional workspace tabs beside it.
 */
export async function createSessionWindow(
  sessionId: string,
  workspaceUrls: string[],
): Promise<CreatedWindow> {
  const bounds = await currentWindowBounds();
  const win = await browser.windows.create({
    url: [sessionPageUrl(sessionId), ...workspaceUrls],
    type: 'normal',
    focused: true,
    ...bounds,
  });
  if (win?.id === undefined) throw new Error('Could not create the session window');
  const tabIds = (win.tabs ?? []).map((t) => t.id).filter((id): id is number => id !== undefined);
  const sessionTabId = tabIds[0];
  if (sessionTabId === undefined) throw new Error('Session window has no tabs');
  await browser.tabs.update(sessionTabId, { pinned: true });
  return { windowId: win.id, sessionTabId, tabIds };
}

type Bounds =
  | { state: 'maximized' }
  | { left?: number; top?: number; width?: number; height?: number }
  | Record<string, never>;

async function currentWindowBounds(): Promise<Bounds> {
  try {
    const w = await browser.windows.getLastFocused();
    if (w.state === 'maximized' || w.state === 'fullscreen') return { state: 'maximized' };
    return { left: w.left, top: w.top, width: w.width, height: w.height };
  } catch {
    return {};
  }
}

export async function windowExists(windowId: number): Promise<boolean> {
  try {
    await browser.windows.get(windowId);
    return true;
  } catch {
    return false;
  }
}

/** Tab IDs currently in the window, or null if the window is gone. */
export async function tabsInWindow(windowId: number): Promise<number[] | null> {
  try {
    const w = await browser.windows.get(windowId, { populate: true });
    return (w.tabs ?? []).map((t) => t.id).filter((id): id is number => id !== undefined);
  } catch {
    return null;
  }
}

export async function focusWindow(windowId: number): Promise<void> {
  await browser.windows.update(windowId, { focused: true });
}

/** Re-opens the pinned session tab if the user closed it. Returns the new tab id. */
export async function reopenSessionTab(windowId: number, sessionId: string): Promise<number> {
  const tab = await browser.tabs.create({
    windowId,
    url: sessionPageUrl(sessionId),
    pinned: true,
    index: 0,
    active: false,
  });
  if (tab.id === undefined) throw new Error('Could not reopen the session tab');
  return tab.id;
}
