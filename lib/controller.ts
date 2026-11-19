/**
 * Background-side orchestration. The ONLY module that mutates activeSession, alarms,
 * blocking rules and the badge. All mutations run through a single serial queue so that
 * concurrent events (tab created + message + alarm) never interleave.
 */
import { browser } from 'wxt/browser';
import {
  addTab,
  allowedActions,
  ambientWanted,
  breakAfterFocus,
  createSession,
  decideRecovery,
  enterPhase,
  extend,
  isBlockingActive,
  isTimerDue,
  onFocusLost,
  onFocusReturned,
  nextUnlockExpiry,
  onPhaseTimerEnd,
  pause,
  planFromSettings,
  pruneUnlocks,
  removeTab,
  resume,
  skip,
  toLogEntry,
  unlockDomain,
} from './session';
import {
  applySessionRules,
  blockedDomainFor,
  blockedPageUrl,
  buildSessionRules,
  clearSessionRules,
  getHostAccess,
  hostMatches,
  loosensRestrictions,
  missingAccess,
} from './blocking';
import { ALARM, badgeText, plannedAlarms, remainingMs } from './timer-math';
import {
  DEFAULT_SETTINGS,
  mergeSettings,
  migrateSettings,
  type ActiveSession,
  type EndedBy,
  type Settings,
} from './schema';
import {
  appendLog,
  clearLog,
  getActiveSession,
  getLastSummary,
  getSettings,
  resetSettings,
  setActiveSession,
  setLastSummary,
  setSettings,
  getRinging,
  setRinging,
  getAmbientState,
  setAmbientState,
} from './storage';
import type { AppState, Request, Response, StartOverrides } from './messaging';
import { closeOffscreen, playSound, startAmbient, stopAmbient, stopSound } from './audio';
import {
  clearNotification,
  NOTIFICATION_ID,
  phaseEndText,
  showNotification,
  warnText,
} from './notifications';
import type { PhaseEndEvent } from './session';
import type { FocusTarget } from './focus';
import {
  createSessionWindow,
  focusWindow,
  reopenSessionTab,
  tabsInWindow,
  windowExists,
} from './windows';

// ---------- serial queue ----------

let queue: Promise<unknown> = Promise.resolve();

export function serialize<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn, fn);
  queue = run.catch((e: unknown) => console.error('[focus-window]', e));
  return run;
}

// ---------- state ----------

export async function getState(): Promise<AppState> {
  const [session, settings, summary, access, ringing] = await Promise.all([
    getActiveSession(),
    getSettings(),
    getLastSummary(),
    getHostAccess(),
    getRinging(),
  ]);
  return { session, settings, summary, access, ringing };
}

async function commit(next: ActiveSession, settings: Settings): Promise<void> {
  await setActiveSession(next);
  await syncEffects(next, settings);
}

/** Brings rules, alarms and badge in line with the session. */
async function syncEffects(s: ActiveSession, settings: Settings): Promise<void> {
  await syncRules(s, settings);
  await Promise.all([syncAlarms(s, settings), updateBadge(s, settings)]);
  await syncAmbient(s, settings).catch((e: unknown) => console.warn('[ambient]', e));
}

/** Starts, adjusts or fades out background noise to match the session and settings. */
async function syncAmbient(s: ActiveSession, settings: Settings): Promise<void> {
  const m = settings.music;
  const want = ambientWanted(s, m) ? `${m.ambientType}|${m.volume}` : null;
  const current = await getAmbientState();
  if (want === current) return;
  if (want) await startAmbient(m.ambientType, m.volume, m.fadeSec);
  else await stopAmbient(m.fadeSec);
  await setAmbientState(want);
}

async function clearEffects(): Promise<void> {
  await clearSessionRules();
  await Promise.all(Object.values(ALARM).map((n) => browser.alarms.clear(n)));
  await browser.action.setBadgeText({ text: '' });
  await dismissAlarm();
  await clearNotification(NOTIFICATION_ID.warn);
  // Session over: stop all audio (alarm and ambient) and close the offscreen document.
  await setAmbientState(null);
  await closeOffscreen();
}

// ---------- alarm sound + notifications ----------

/** Rings for the end of a phase: sound, optional notification, ringing flag. */
async function ring(event: PhaseEndEvent, after: ActiveSession, settings: Settings): Promise<void> {
  const { sound, volume, repeatUntilDismissed, notify } = settings.alarm;
  const repeat = repeatUntilDismissed && sound !== 'none';
  await setRinging(repeat);
  await playSound(sound, volume, repeat).catch((e: unknown) => console.warn('[audio]', e));
  if (notify) {
    await showNotification(NOTIFICATION_ID.phaseEnd, phaseEndText(event, after), {
      requireInteraction: repeatUntilDismissed,
    });
  }
}

async function warn(s: ActiveSession, settings: Settings): Promise<void> {
  const min = settings.alarm.warnBeforeMin;
  if (min === null || s.phase !== 'focus' || s.pausedAt !== null || s.awaitingChoice) return;
  // A quieter, shorter cue than the end-of-phase alarm.
  if (settings.alarm.sound !== 'none') {
    await playSound('soft', settings.alarm.volume * 0.6, false).catch(() => {});
  }
  if (settings.alarm.notify) await showNotification(NOTIFICATION_ID.warn, warnText(min));
}

/** Stops a ringing alarm and clears its notification. Safe to call any time. */
async function dismissAlarm(): Promise<void> {
  if (await getRinging()) await setRinging(false);
  await stopSound().catch(() => {});
  await clearNotification(NOTIFICATION_ID.phaseEnd);
}

/** Any of these user actions also silences a ringing alarm. */
const DISMISSING: ReadonlySet<Request['type']> = new Set([
  'session/pause',
  'session/resume',
  'session/skip',
  'session/extend',
  'session/take-break',
  'session/start-focus',
  'session/finish',
  'alarm/dismiss',
]);

async function syncRules(s: ActiveSession, settings: Settings): Promise<void> {
  if (!isBlockingActive(s, settings.breaks.blockDuringBreak)) {
    await clearSessionRules();
    return;
  }
  const now = Date.now();
  const rules = buildSessionRules({
    tabIds: s.tabIds,
    ruleMode: s.ruleMode,
    blocklist: settings.blocking.blocklist,
    allowlist: settings.blocking.allowlist,
    unlocked: s.unlocked.filter((u) => u.until > now).map((u) => u.domain),
    access: await getHostAccess(),
    blockedPageUrl: blockedPageUrl(),
  });
  await applySessionRules(rules);
}

async function syncAlarms(s: ActiveSession, settings: Settings): Promise<void> {
  const planned = plannedAlarms(s, settings.alarm.warnBeforeMin);
  const names = new Set(planned.map((a) => a.name));
  await Promise.all(
    [ALARM.phaseEnd, ALARM.warn].filter((n) => !names.has(n)).map((n) => browser.alarms.clear(n)),
  );
  for (const a of planned) await browser.alarms.create(a.name, { when: a.when });

  // Fallback badge refresh once a minute while a timed session runs.
  const wantBadgeTick = settings.alarm.badgeCountdown && s.endsAt !== null;
  if (wantBadgeTick) {
    const existing = await browser.alarms.get(ALARM.badge);
    if (!existing) await browser.alarms.create(ALARM.badge, { periodInMinutes: 1 });
  } else {
    await browser.alarms.clear(ALARM.badge);
  }

  // Rebuild rules when the earliest "continue anyway" unlock expires.
  const expiry = nextUnlockExpiry(s);
  if (expiry !== null) await browser.alarms.create(ALARM.unlockExpiry, { when: expiry });
  else await browser.alarms.clear(ALARM.unlockExpiry);
}

const BADGE_COLORS = { focus: '#5b5bd6', break: '#2f9e6e' } as const;

export async function updateBadge(s: ActiveSession, settings: Settings): Promise<void> {
  let text = '';
  if (settings.alarm.badgeCountdown) {
    if (s.awaitingChoice) text = '!';
    else if (s.pausedAt !== null) text = '||';
    else text = badgeText(remainingMs(s, Date.now()));
  }
  await browser.action.setBadgeText({ text });
  await browser.action.setBadgeBackgroundColor({
    color: s.phase === 'focus' ? BADGE_COLORS.focus : BADGE_COLORS.break,
  });
}

// ---------- start / finish ----------

async function startSession(o: StartOverrides): Promise<Response> {
  const existing = await getActiveSession();
  if (existing) {
    if (await windowExists(existing.windowId)) {
      await focusWindow(existing.windowId);
      return { ok: false, error: 'already-active', state: await getState() };
    }
    await finalize(existing, 'windowClosed');
  }

  const settings = await getSettings();
  const id = crypto.randomUUID();
  const created = await createSessionWindow(id, o.workspaceUrls ?? []);
  const session = createSession({
    id,
    ...created,
    ...(o.task ? { task: o.task } : {}),
    endMode: o.endMode,
    plan: planFromSettings(settings.timer, o.endMode, o.customMin),
    strictness: o.strictness ?? settings.blocking.strictness,
    ruleMode: o.ruleMode ?? settings.blocking.ruleMode,
    now: Date.now(),
  });
  // Remember the length choice for next time; overrides never touch the saved defaults.
  const remembered = mergeSettings(settings, {
    lastChoice: {
      endMode: o.endMode,
      customMin: o.customMin ?? settings.lastChoice.customMin,
    },
  });
  await setSettings(remembered);
  await commit(session, remembered);
  return { ok: true, state: await getState() };
}

/** Ends the session: log it, store the summary, remove all effects. Window stays open. */
async function finalize(s: ActiveSession, endedBy: EndedBy): Promise<void> {
  const entry = toLogEntry(s, Date.now(), endedBy);
  await appendLog(entry);
  await setLastSummary({ sessionId: s.id, entry });
  await setActiveSession(null);
  await clearEffects();
}

// ---------- message handling ----------

type Mutator = (s: ActiveSession, settings: Settings, now: number) => ActiveSession | null;

/** Applies a pure transition if allowed. Returns an error response when not. */
async function mutate(fn: Mutator): Promise<Response> {
  const [s, settings] = await Promise.all([getActiveSession(), getSettings()]);
  if (!s) return { ok: false, error: 'no-session', state: await getState() };
  const next = fn(s, settings, Date.now());
  if (!next) return { ok: false, error: 'not-allowed', state: await getState() };
  if (next !== s) await commit(next, settings);
  return { ok: true, state: await getState() };
}

export function handleRequest(req: Request): Promise<Response> {
  return serialize(async () => {
    if (DISMISSING.has(req.type) && (await getRinging())) await dismissAlarm();
    return route(req);
  });
}

async function route(req: Request): Promise<Response> {
  switch (req.type) {
    case 'session/get-state':
      return { ok: true, state: await getState() };
    case 'session/start':
      return startSession(req.overrides);
    case 'session/pause':
      return mutate((s, st, now) =>
        allowedActions(s, st.timer).pause ? pause(s, now, 'user') : null,
      );
    case 'session/resume':
      return mutate((s, st, now) => (allowedActions(s, st.timer).resume ? resume(s, now) : null));
    case 'session/skip':
      return mutate((s, st, now) => (allowedActions(s, st.timer).skip ? skip(s, now) : null));
    case 'session/extend':
      return mutate((s, st, now) =>
        allowedActions(s, st.timer).extend ? extend(s, now, st.timer.extendMin) : null,
      );
    case 'session/take-break':
      return mutate((s, st, now) =>
        allowedActions(s, st.timer).takeBreak ? enterPhase(s, breakAfterFocus(s), now) : null,
      );
    case 'session/start-focus':
      return mutate((s, st, now) =>
        allowedActions(s, st.timer).startFocus ? enterPhase(s, 'focus', now) : null,
      );
    case 'session/finish': {
      const s = await getActiveSession();
      if (!s) return { ok: false, error: 'no-session', state: await getState() };
      await finalize(s, s.awaitingChoice ? 'timer' : 'finished');
      return { ok: true, state: await getState() };
    }
    case 'session/focus-window': {
      const s = await getActiveSession();
      if (s) await focusWindow(s.windowId);
      return { ok: true, state: await getState() };
    }
    case 'settings/update':
      return updateSettings({ kind: 'patch', patch: req.patch });
    case 'settings/reset':
      return updateSettings({ kind: 'reset' });
    case 'settings/import':
      return updateSettings({ kind: 'import', data: req.data });
    case 'alarm/preview': {
      const { volume } = (await getSettings()).alarm;
      await playSound(req.sound, volume, false);
      return { ok: true, state: await getState() };
    }
    case 'log/clear':
      await clearLog();
      return { ok: true, state: await getState() };
    case 'blocklist/unlock-domain':
      return mutate((s, st, now) =>
        canUnlock(s, st, req.domain)
          ? unlockDomain(s, req.domain, now, st.blocking.unlockMin)
          : null,
      );
    case 'alarm/dismiss':
      await dismissAlarm();
      return { ok: true, state: await getState() };
    case 'audio/idle':
      // The offscreen document finished playing: close it so it doesn't linger.
      await setRinging(false);
      // Don't close if ambient noise was (re)started after the document reported idle.
      if ((await getAmbientState()) === null) await closeOffscreen();
      return { ok: true, state: await getState() };
  }
}

/** "Continue anyway" is only for soft sessions, while blocking is on, for a blocked domain. */
function canUnlock(s: ActiveSession, settings: Settings, domain: string): boolean {
  if (s.strictness !== 'soft') return false;
  if (!isBlockingActive(s, settings.breaks.blockDuringBreak)) return false;
  if (s.ruleMode === 'allowlist') return true;
  return settings.blocking.blocklist.some((d) => hostMatches(domain, d));
}

type SettingsChange =
  { kind: 'patch'; patch: unknown } | { kind: 'import'; data: unknown } | { kind: 'reset' };

async function updateSettings(change: SettingsChange): Promise<Response> {
  const current = await getSettings();
  const s = await getActiveSession();
  const next =
    change.kind === 'patch'
      ? mergeSettings(current, change.patch)
      : change.kind === 'import'
        ? migrateSettings(change.data)
        : DEFAULT_SETTINGS;
  if (s?.strictness === 'hard') {
    // Hard mode: the blocklist/allowlist can only get stricter until the session ends.
    const reason = loosensRestrictions(current, next, s.ruleMode);
    if (reason) return { ok: false, error: reason, state: await getState() };
  }
  if (change.kind === 'reset') await resetSettings();
  else await setSettings(next);
  if (s) await syncEffects(s, await getSettings());
  return { ok: true, state: await getState() };
}

/** Host permissions changed (granted from the popup/options): rebuild rules. */
export function onPermissionsChanged(): Promise<void> {
  return serialize(async () => {
    const s = await getActiveSession();
    if (s) await syncRules(s, await getSettings());
  });
}

/**
 * Safety net for the new-tab race and for redirects Chrome declined: when a tab in the
 * session window commits a URL that should be blocked, send it to the block page.
 * `url` is only visible to us for hosts we have host access to, which is exactly the set
 * that should have been redirected by a rule.
 */
export function onTabUrlChanged(tabId: number, windowId: number, url: string): Promise<void> {
  return serialize(async () => {
    const s = await getActiveSession();
    if (!s || s.windowId !== windowId) return;
    const settings = await getSettings();
    if (!isBlockingActive(s, settings.breaks.blockDuringBreak)) return;
    const now = Date.now();
    const unlocked = s.unlocked.filter((u) => u.until > now).map((u) => u.domain);
    const { blocklist, allowlist } = settings.blocking;
    if (!blockedDomainFor(url, s.ruleMode, blocklist, allowlist, unlocked)) return;
    if (!s.tabIds.includes(tabId)) await commit(addTab(s, tabId), settings);
    await browser.tabs.update(tabId, { url: `${blockedPageUrl()}?url=${url}` });
  });
}

// ---------- browser events ----------

export function onAlarm(name: string): Promise<void> {
  return serialize(async () => {
    const [s, settings] = await Promise.all([getActiveSession(), getSettings()]);
    if (!s) return;
    if (name === ALARM.phaseEnd) await handlePhaseEnd(s, settings);
    else if (name === ALARM.badge) await updateBadge(s, settings);
    else if (name === ALARM.unlockExpiry) await commit(pruneUnlocks(s, Date.now()), settings);
    else if (name === ALARM.warn) await warn(s, settings);
  });
}

/** Clicking a notification brings the session window forward; closing it dismisses. */
export function onNotificationClicked(id: string): Promise<void> {
  return serialize(async () => {
    if (!id.startsWith('fw-')) return;
    await dismissAlarm();
    await clearNotification(id);
    const s = await getActiveSession();
    if (s) {
      await focusWindow(s.windowId);
      await browser.tabs.update(s.sessionTabId, { active: true }).catch(() => undefined);
    }
  });
}

export function onNotificationClosed(id: string, byUser: boolean): Promise<void> {
  return serialize(async () => {
    if (byUser && id === NOTIFICATION_ID.phaseEnd) await dismissAlarm();
  });
}

async function handlePhaseEnd(s: ActiveSession, settings: Settings): Promise<void> {
  if (!isTimerDue(s, Date.now())) {
    await syncEffects(s, settings); // stale or early alarm: just reschedule
    return;
  }
  const { session, event } = onPhaseTimerEnd(s, Date.now());
  await commit(session, settings);
  await ring(event, session, settings);
}

export function onWindowRemoved(windowId: number): Promise<void> {
  return serialize(async () => {
    const s = await getActiveSession();
    if (s && s.windowId === windowId) await finalize(s, 'windowClosed');
  });
}

/**
 * A new tab's first request can fire before its tab ID joins the rules (verified by the
 * E2E "new-tab race" tests: chrome.tabs.onCreated arrives after navigation starts).
 * - With host access, onTabUrlChanged sees the URL and redirects the tab.
 * - Without host access we can't see the URL, so when blocking needs that fallback we
 *   reload the new tab once its rules are in place; the reload then hits the block rule.
 */
export function onTabEnteredWindow(
  tabId: number,
  windowId: number,
  opts: { created: boolean } = { created: false },
): Promise<void> {
  return serialize(async () => {
    const s = await getActiveSession();
    if (!s || s.windowId !== windowId || s.tabIds.includes(tabId)) return;
    const settings = await getSettings();
    await commit(addTab(s, tabId), settings);
    if (opts.created && isBlockingActive(s, settings.breaks.blockDuringBreak)) {
      const access = await getHostAccess();
      const blind =
        s.ruleMode === 'allowlist'
          ? !access.all
          : missingAccess(access, settings.blocking.blocklist).length > 0;
      if (blind) await browser.tabs.reload(tabId).catch(() => undefined);
    }
  });
}

export function onTabLeftWindow(
  tabId: number,
  opts: { windowClosing: boolean; removed: boolean },
): Promise<void> {
  return serialize(async () => {
    const s = await getActiveSession();
    if (!s || !s.tabIds.includes(tabId)) return;
    if (opts.windowClosing) return; // onWindowRemoved finalizes
    let next = removeTab(s, tabId);
    if (opts.removed && tabId === s.sessionTabId && (await windowExists(s.windowId))) {
      // Keep the timer visible: the session tab comes back pinned.
      const newId = await reopenSessionTab(s.windowId, s.id);
      next = addTab({ ...next, sessionTabId: newId }, newId);
    }
    await commit(next, await getSettings());
  });
}

// ---------- recovery ----------

/** Runs on every service worker start, browser startup and install/update. */
export function recover(): Promise<void> {
  return serialize(async () => {
    const [s, settings] = await Promise.all([getActiveSession(), getSettings()]);
    const tabs = s ? await tabsInWindow(s.windowId) : null;
    const decision = decideRecovery(s, tabs !== null, Date.now());
    switch (decision.kind) {
      case 'cleanup':
        await clearEffects();
        return;
      case 'finalize':
        if (s) await finalize(s, decision.endedBy);
        return;
      case 'phaseEnd':
        if (s) await handlePhaseEnd(await reconcileTabs(s, tabs ?? []), settings);
        return;
      case 'restore':
        if (s) await commit(await reconcileTabs(s, tabs ?? []), settings);
        return;
    }
  });
}

/**
 * Tab IDs may have drifted while the worker slept: trust the live window.
 * If the pinned session tab is gone, bring it back so the timer stays visible.
 */
async function reconcileTabs(s: ActiveSession, live: number[]): Promise<ActiveSession> {
  if (live.includes(s.sessionTabId)) return { ...s, tabIds: live };
  const sessionTabId = await reopenSessionTab(s.windowId, s.id);
  return { ...s, sessionTabId, tabIds: [sessionTabId, ...live] };
}

// ---------- focus loss ----------

/**
 * Classifies a focus change for the FocusTracker: true = session window, false = elsewhere
 * (another window or another app), null = ignore (no session, or a DevTools window).
 */
export async function classifyFocus(windowId: number): Promise<FocusTarget> {
  const s = await getActiveSession();
  if (!s) return null;
  if (windowId === s.windowId) return true;
  if (windowId === browser.windows.WINDOW_ID_NONE) return false;
  const win = await browser.windows.get(windowId).catch(() => null);
  return win?.type === 'devtools' ? null : false;
}

export function onSessionFocusLost(): Promise<void> {
  return serialize(async () => {
    const [s, settings] = await Promise.all([getActiveSession(), getSettings()]);
    if (!s) return;
    const next = onFocusLost(s, Date.now(), settings.blocking.pauseWhenWindowLosesFocus);
    if (next === s) return;
    await commit(next, settings);
    if (next.pauseReason === 'focusLoss' && settings.alarm.notify) {
      await showNotification(NOTIFICATION_ID.focusLoss, {
        title: 'Timer paused',
        message: 'Come back to your focus window to keep going.',
      });
    }
  });
}

export function onSessionFocusReturned(): Promise<void> {
  return serialize(async () => {
    await clearNotification(NOTIFICATION_ID.focusLoss);
    const [s, settings] = await Promise.all([getActiveSession(), getSettings()]);
    if (!s) return;
    const next = onFocusReturned(s, Date.now());
    if (next !== s) await commit(next, settings);
  });
}
