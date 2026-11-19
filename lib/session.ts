/**
 * Pure session engine. Every function takes a session and `now`, and returns a new session
 * (never mutates). The background service worker is the only caller that persists results.
 */
import type {
  ActiveSession,
  EndedBy,
  EndMode,
  LogEntry,
  Phase,
  RuleMode,
  Settings,
  Strictness,
  TimerPlan,
} from './schema';
import { MINUTE, phaseElapsedMs, phaseEndsAt, totalFocusMs } from './timer-math';

export type StartParams = {
  id: string;
  windowId: number;
  sessionTabId: number;
  tabIds: number[];
  task?: string;
  endMode: EndMode;
  plan: TimerPlan;
  strictness: Strictness;
  ruleMode: RuleMode;
  now: number;
};

export function createSession(p: StartParams): ActiveSession {
  const task = p.task?.trim();
  return {
    id: p.id,
    windowId: p.windowId,
    sessionTabId: p.sessionTabId,
    tabIds: [...new Set([p.sessionTabId, ...p.tabIds])],
    ...(task ? { task } : {}),
    endMode: p.endMode,
    phase: 'focus',
    roundIndex: 0,
    startedAt: p.now,
    endsAt: phaseEndsAt(p.plan, p.endMode, 'focus', p.now),
    pausedAt: null,
    strictness: p.strictness,
    ruleMode: p.ruleMode,
    focusLosses: 0,
    unlocked: [],
    plan: p.plan,
    phaseStartedAt: p.now,
    phasePausedMs: 0,
    pauseReason: null,
    awaitingChoice: false,
    focusMsBanked: 0,
  };
}

/** Builds the frozen timer plan from settings plus the popup's length choice. */
export function planFromSettings(
  timer: Settings['timer'],
  endMode: EndMode,
  customMin?: number,
): TimerPlan {
  return {
    focusMin: endMode === 'custom' && customMin ? customMin : timer.focusMin,
    shortBreakMin: timer.shortBreakMin,
    longBreakMin: timer.longBreakMin,
    sessionsBeforeLong: timer.sessionsBeforeLong,
    // Auto-start only makes sense for the Pomodoro cycle.
    autoStartNext: endMode === 'pomodoro' && timer.autoStartNext,
  };
}

// ---------- pause / resume / extend ----------

export function pause(s: ActiveSession, now: number, reason: 'user' | 'focusLoss'): ActiveSession {
  if (s.awaitingChoice) return s;
  if (s.pausedAt !== null) {
    // An explicit user pause wins over a focus-loss pause, so returning focus won't resume it.
    return reason === 'user' && s.pauseReason === 'focusLoss' ? { ...s, pauseReason: 'user' } : s;
  }
  return { ...s, pausedAt: now, pauseReason: reason };
}

export function resume(s: ActiveSession, now: number): ActiveSession {
  if (s.pausedAt === null) return s;
  const pausedFor = Math.max(0, now - s.pausedAt);
  return {
    ...s,
    pausedAt: null,
    pauseReason: null,
    phasePausedMs: s.phasePausedMs + pausedFor,
    endsAt: s.endsAt === null ? null : s.endsAt + pausedFor,
  };
}

/**
 * Adds time to the current phase. When the timer already hit zero ("Keep going"),
 * the new end is counted from now, and the waiting gap is excluded from focus time.
 */
export function extend(s: ActiveSession, now: number, minutes: number): ActiveSession {
  if (s.endsAt === null) return s;
  const add = minutes * MINUTE;
  if (s.awaitingChoice) {
    const gap = Math.max(0, now - s.endsAt);
    return {
      ...s,
      awaitingChoice: false,
      phasePausedMs: s.phasePausedMs + gap,
      endsAt: now + add,
    };
  }
  return { ...s, endsAt: s.endsAt + add };
}

// ---------- phase transitions ----------

/** Which break follows the focus phase that is just completing. */
export function breakAfterFocus(s: Pick<ActiveSession, 'roundIndex' | 'plan'>): Phase {
  const completed = s.roundIndex + 1;
  return completed % s.plan.sessionsBeforeLong === 0 ? 'longBreak' : 'break';
}

/** Starts `phase` now. Leaving a focus phase banks its time and counts the round. */
export function enterPhase(s: ActiveSession, phase: Phase, now: number): ActiveSession {
  const leavingFocus = s.phase === 'focus';
  return {
    ...s,
    focusMsBanked: s.focusMsBanked + (leavingFocus ? phaseElapsedMs(s, now) : 0),
    roundIndex: s.roundIndex + (leavingFocus ? 1 : 0),
    phase,
    phaseStartedAt: now,
    phasePausedMs: 0,
    pausedAt: null,
    pauseReason: null,
    awaitingChoice: false,
    endsAt: phaseEndsAt(s.plan, s.endMode, phase, now),
    // Unlocks are a focus-time concession; a new phase starts clean.
    unlocked: [],
  };
}

export function nextPhase(s: ActiveSession): Phase {
  return s.phase === 'focus' ? breakAfterFocus(s) : 'focus';
}

export function skip(s: ActiveSession, now: number): ActiveSession {
  return enterPhase(s, nextPhase(s), now);
}

export type PhaseEndEvent = 'focusEnded' | 'breakEnded';

/** Called when the phase timer reaches zero. */
export function onPhaseTimerEnd(
  s: ActiveSession,
  now: number,
): { session: ActiveSession; event: PhaseEndEvent } {
  const event: PhaseEndEvent = s.phase === 'focus' ? 'focusEnded' : 'breakEnded';
  if (s.plan.autoStartNext) return { session: enterPhase(s, nextPhase(s), now), event };
  return { session: { ...s, awaitingChoice: true, pausedAt: null, pauseReason: null }, event };
}

export function isTimerDue(s: ActiveSession, now: number): boolean {
  return s.endsAt !== null && s.pausedAt === null && !s.awaitingChoice && now >= s.endsAt;
}

// ---------- focus loss ----------

export function onFocusLost(s: ActiveSession, now: number, pauseOnLoss: boolean): ActiveSession {
  if (s.phase !== 'focus' || s.awaitingChoice || s.pausedAt !== null) return s;
  const counted = { ...s, focusLosses: s.focusLosses + 1 };
  return pauseOnLoss ? pause(counted, now, 'focusLoss') : counted;
}

export function onFocusReturned(s: ActiveSession, now: number): ActiveSession {
  return s.pauseReason === 'focusLoss' ? resume(s, now) : s;
}

// ---------- tabs and unlocks ----------

export function addTab(s: ActiveSession, tabId: number): ActiveSession {
  return s.tabIds.includes(tabId) ? s : { ...s, tabIds: [...s.tabIds, tabId] };
}

export function removeTab(s: ActiveSession, tabId: number): ActiveSession {
  return s.tabIds.includes(tabId) ? { ...s, tabIds: s.tabIds.filter((t) => t !== tabId) } : s;
}

export function pruneUnlocks(s: ActiveSession, now: number): ActiveSession {
  const unlocked = s.unlocked.filter((u) => u.until > now);
  return unlocked.length === s.unlocked.length ? s : { ...s, unlocked };
}

export function unlockDomain(
  s: ActiveSession,
  domain: string,
  now: number,
  unlockMin: number,
): ActiveSession {
  if (s.strictness === 'hard') return s;
  const rest = pruneUnlocks(s, now).unlocked.filter((u) => u.domain !== domain);
  return { ...s, unlocked: [...rest, { domain, until: now + unlockMin * MINUTE }] };
}

/** Earliest unlock expiry, so the background can schedule a rule rebuild. */
export function nextUnlockExpiry(s: ActiveSession): number | null {
  return s.unlocked.length ? Math.min(...s.unlocked.map((u) => u.until)) : null;
}

// ---------- blocking state ----------

export function isBlockingActive(s: ActiveSession, blockDuringBreak: boolean): boolean {
  return s.phase === 'focus' || blockDuringBreak;
}

// ---------- allowed actions (shared by background validation and UI rendering) ----------

export type Actions = {
  pause: boolean;
  resume: boolean;
  skip: boolean;
  extend: boolean;
  takeBreak: boolean;
  startFocus: boolean;
  finish: true;
};

export function allowedActions(s: ActiveSession, timer: Settings['timer']): Actions {
  const timed = s.endsAt !== null;
  const running = s.pausedAt === null && !s.awaitingChoice;
  const inFocus = s.phase === 'focus';
  return {
    pause: timer.allowPause && running,
    resume: s.pausedAt !== null,
    skip: timer.allowSkip && timed && !s.awaitingChoice,
    // "Keep going" after a focus end is always allowed; mid-phase extend follows the setting.
    extend: timed && (s.awaitingChoice ? inFocus : timer.allowExtend && s.pausedAt === null),
    takeBreak: inFocus && (s.awaitingChoice || !timed),
    startFocus: !inFocus && (s.awaitingChoice || timer.allowSkip),
    finish: true,
  };
}

// ---------- finishing ----------

export function toLogEntry(s: ActiveSession, now: number, endedBy: EndedBy): LogEntry {
  return {
    id: s.id,
    date: new Date(s.startedAt).toISOString(),
    ...(s.task ? { task: s.task } : {}),
    focusMinutes: Math.round((totalFocusMs(s, now) / MINUTE) * 10) / 10,
    endedBy,
    focusLosses: s.focusLosses,
  };
}

// ---------- recovery ----------

export type RecoveryDecision =
  | { kind: 'cleanup' } // no session: make sure no leftover rules/alarms exist
  | { kind: 'finalize'; endedBy: 'windowClosed' }
  | { kind: 'phaseEnd' } // timer passed while the worker was asleep
  | { kind: 'restore' }; // re-create alarms, rebuild rules for current tabs

export function decideRecovery(
  s: ActiveSession | null,
  windowExists: boolean,
  now: number,
): RecoveryDecision {
  if (!s) return { kind: 'cleanup' };
  if (!windowExists) return { kind: 'finalize', endedBy: 'windowClosed' };
  if (isTimerDue(s, now)) return { kind: 'phaseEnd' };
  return { kind: 'restore' };
}

// ---------- ambient noise ----------

/** Whether background noise should be playing right now. Silent while paused or waiting. */
export function ambientWanted(s: ActiveSession, music: Settings['music']): boolean {
  if (music.source !== 'ambient' || music.volume <= 0) return false;
  if (s.pausedAt !== null || s.awaitingChoice) return false;
  return s.phase === 'focus' ? music.playDuring.focus : music.playDuring.break;
}
