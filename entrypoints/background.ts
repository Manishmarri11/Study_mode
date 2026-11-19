import { browser } from 'wxt/browser';
import { defineBackground } from 'wxt/utils/define-background';
import {
  classifyFocus,
  handleRequest,
  onSessionFocusLost,
  onSessionFocusReturned,
  onAlarm,
  onNotificationClicked,
  onNotificationClosed,
  onPermissionsChanged,
  onTabEnteredWindow,
  onTabLeftWindow,
  onTabUrlChanged,
  onWindowRemoved,
  recover,
} from '../lib/controller';
import { parseRequest, type Response } from '../lib/messaging';
import { FOCUS_LOSS_DELAY_MS, FocusTracker } from '../lib/focus';

export default defineBackground(() => {
  // All listeners are registered synchronously at top level so MV3 can wake us for them.

  browser.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    // Only our own extension pages may talk to the background.
    const fromUs =
      sender.id === browser.runtime.id &&
      typeof sender.url === 'string' &&
      sender.url.startsWith(browser.runtime.getURL('/'));
    const req = fromUs ? parseRequest(raw) : null;
    if (!req) {
      sendResponse({ ok: false, error: 'invalid-message' } satisfies Response);
      return false;
    }
    handleRequest(req).then(sendResponse, (e: unknown) =>
      sendResponse({ ok: false, error: e instanceof Error ? e.message : String(e) }),
    );
    return true; // async response
  });

  browser.alarms.onAlarm.addListener((alarm) => void onAlarm(alarm.name));

  browser.windows.onRemoved.addListener((windowId) => void onWindowRemoved(windowId));

  // Leaving the session window pauses the timer (if enabled), after a short debounce.
  const focus = new FocusTracker({
    delayMs: FOCUS_LOSS_DELAY_MS,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (t) => clearTimeout(t),
    onLost: () => void onSessionFocusLost(),
    onReturned: () => void onSessionFocusReturned(),
  });
  browser.windows.onFocusChanged.addListener((windowId) => {
    void classifyFocus(windowId).then((target) => focus.update(target));
  });

  browser.tabs.onCreated.addListener((tab) => {
    if (tab.id !== undefined) void onTabEnteredWindow(tab.id, tab.windowId, { created: true });
  });
  browser.tabs.onAttached.addListener(
    (tabId, info) => void onTabEnteredWindow(tabId, info.newWindowId),
  );
  browser.tabs.onRemoved.addListener(
    (tabId, info) =>
      void onTabLeftWindow(tabId, { windowClosing: info.isWindowClosing, removed: true }),
  );
  browser.tabs.onDetached.addListener(
    (tabId) => void onTabLeftWindow(tabId, { windowClosing: false, removed: false }),
  );

  // Blocking safety net (new-tab race / declined redirects). changeInfo.url is only
  // present for hosts we have access to, which is the set that should have redirected.
  browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.url) void onTabUrlChanged(tabId, tab.windowId, changeInfo.url);
  });

  // `notifications` is optional: the API object only exists once the permission is granted.
  let notificationListeners = false;
  const registerNotificationListeners = () => {
    if (notificationListeners || !browser.notifications) return;
    notificationListeners = true;
    browser.notifications.onClicked.addListener((id) => void onNotificationClicked(id));
    browser.notifications.onClosed.addListener(
      (id, byUser) => void onNotificationClosed(id, byUser),
    );
  };
  registerNotificationListeners();

  browser.permissions.onAdded.addListener(() => {
    registerNotificationListeners();
    void onPermissionsChanged();
  });
  browser.permissions.onRemoved.addListener(() => void onPermissionsChanged());

  browser.runtime.onStartup.addListener(() => void recover());
  browser.runtime.onInstalled.addListener(() => void recover());

  // The worker may have been killed mid-session; check state on every wake-up.
  void recover();
});
