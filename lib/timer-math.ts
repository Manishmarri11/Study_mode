/**
 * End-time based timer math. Pure: every function takes `now` explicitly.
 * We never count ticks; remaining time is always endsAt - now.
 */
import type { ActiveSession, EndMode, Phase, TimerPlan } from './schema';

export const MINUTE = 60_000;

export const ALARM = {
  phaseEnd: 'phase-end',
  warn: 'phase-warn',
  badge: 'badge-tick',
  unlockExpiry: 'unlock-expiry',
} as const;

export function phaseDurationMs(plan: TimerPlan, phase: Phase): number {
  const min =
    phase === 'focus' ? plan.focusMin : phase === 'break' ? plan.shortBreakMin : plan.longBreakMin;
  return min * MINUTE;
}

/** Phase end timestamp, or null when the session has no timer (untilFinished focus). */
export function phaseEndsAt(
  plan: TimerPlan,
  endMode: EndMode,
  phase: Phase,
  now: number,
): number | null {
  if (endMode === 'untilFinished' && phase === 'focus') return null;
  return now + phaseDurationMs(plan, phase);
}

/** Milliseconds left in the current phase, frozen while paused. null = no timer. */
export function remainingMs(
  s: Pick<ActiveSession, 'endsAt' | 'pausedAt'>,
  now: number,
): number | null {
  if (s.endsAt === null) return null;
  const ref = s.pausedAt ?? now;
  return Math.max(0, s.endsAt - ref);
}

/** Active (unpaused) time spent in the current phase, capped at the phase end. */
export function phaseElapsedMs(
  s: Pick<ActiveSession, 'endsAt' | 'pausedAt' | 'phaseStartedAt' | 'phasePausedMs'>,
  now: number,
): number {
  let ref = s.pausedAt ?? now;
  if (s.endsAt !== null) ref = Math.min(ref, s.endsAt);
  return Math.max(0, ref - s.phaseStartedAt - s.phasePausedMs);
}

/** Total focus time so far, including the running focus phase. */
export function totalFocusMs(s: ActiveSession, now: number): number {
  return s.focusMsBanked + (s.phase === 'focus' ? phaseElapsedMs(s, now) : 0);
}

/** "mm:ss", or "h:mm:ss" past an hour. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, '0');
  const ss = String(s).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm.padStart(2, '0')}:${ss}`;
}

/** Badge text: whole minutes ("25m"), seconds under a minute ("45s"). Max 4 chars. */
export function badgeText(ms: number | null): string {
  if (ms === null) return '';
  if (ms <= 0) return '0';
  if (ms < MINUTE) return `${Math.ceil(ms / 1000)}s`;
  const min = Math.ceil(ms / MINUTE);
  return min >= 1000 ? '999+' : `${min}m`;
}

export type PlannedAlarm = { name: string; when: number };

/** Alarms the background should hold for this session state. Empty when paused or untimed. */
export function plannedAlarms(s: ActiveSession, warnBeforeMin: number | null): PlannedAlarm[] {
  if (s.endsAt === null || s.pausedAt !== null || s.awaitingChoice) return [];
  const alarms: PlannedAlarm[] = [{ name: ALARM.phaseEnd, when: s.endsAt }];
  if (warnBeforeMin !== null && s.phase === 'focus') {
    const when = s.endsAt - warnBeforeMin * MINUTE;
    // Only warn if the warning point is meaningfully before the end and still in the future.
    if (when > s.phaseStartedAt + s.phasePausedMs) alarms.push({ name: ALARM.warn, when });
  }
  return alarms;
}
