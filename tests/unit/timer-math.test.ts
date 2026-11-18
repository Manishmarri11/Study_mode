import { describe, expect, it } from 'vitest';
import {
  ALARM,
  MINUTE,
  badgeText,
  formatClock,
  phaseElapsedMs,
  plannedAlarms,
  remainingMs,
} from '../../lib/timer-math';
import { createSession, extend, pause, resume } from '../../lib/session';
import type { TimerPlan } from '../../lib/schema';

const plan: TimerPlan = {
  focusMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  sessionsBeforeLong: 4,
  autoStartNext: false,
};
const T0 = 1_700_000_000_000;
const start = (endMode: 'pomodoro' | 'untilFinished' = 'pomodoro') =>
  createSession({
    id: 's',
    windowId: 1,
    sessionTabId: 2,
    tabIds: [],
    endMode,
    plan,
    strictness: 'soft',
    ruleMode: 'blocklist',
    now: T0,
  });

describe('remainingMs', () => {
  it('counts down from endsAt', () => {
    const s = start();
    expect(remainingMs(s, T0)).toBe(25 * MINUTE);
    expect(remainingMs(s, T0 + 10 * MINUTE)).toBe(15 * MINUTE);
  });

  it('never goes negative', () => {
    expect(remainingMs(start(), T0 + 99 * MINUTE)).toBe(0);
  });

  it('is frozen while paused', () => {
    const s = pause(start(), T0 + 5 * MINUTE, 'user');
    expect(remainingMs(s, T0 + 50 * MINUTE)).toBe(20 * MINUTE);
  });

  it('is null for untilFinished', () => {
    expect(remainingMs(start('untilFinished'), T0)).toBeNull();
  });
});

describe('pause/resume/extend math', () => {
  it('resume shifts endsAt by the paused duration', () => {
    let s = pause(start(), T0 + 5 * MINUTE, 'user');
    s = resume(s, T0 + 8 * MINUTE);
    expect(s.endsAt).toBe(T0 + 28 * MINUTE);
    expect(s.phasePausedMs).toBe(3 * MINUTE);
    expect(remainingMs(s, T0 + 8 * MINUTE)).toBe(20 * MINUTE);
  });

  it('elapsed excludes paused time', () => {
    let s = pause(start(), T0 + 5 * MINUTE, 'user');
    s = resume(s, T0 + 8 * MINUTE);
    expect(phaseElapsedMs(s, T0 + 10 * MINUTE)).toBe(7 * MINUTE);
  });

  it('elapsed is capped at the phase end', () => {
    expect(phaseElapsedMs(start(), T0 + 60 * MINUTE)).toBe(25 * MINUTE);
  });

  it('extend adds minutes to a running phase', () => {
    expect(extend(start(), T0, 5).endsAt).toBe(T0 + 30 * MINUTE);
  });

  it('extend is a no-op for untilFinished', () => {
    const s = start('untilFinished');
    expect(extend(s, T0, 5)).toBe(s);
  });
});

describe('formatClock', () => {
  it.each([
    [0, '00:00'],
    [999, '00:01'],
    [65_000, '01:05'],
    [25 * MINUTE, '25:00'],
    [61 * MINUTE + 5000, '1:01:05'],
  ])('%i ms -> %s', (ms, out) => expect(formatClock(ms)).toBe(out));
});

describe('badgeText', () => {
  it.each([
    [null, ''],
    [0, '0'],
    [30_000, '30s'],
    [MINUTE + 1, '2m'],
    [25 * MINUTE, '25m'],
    [2000 * MINUTE, '999+'],
  ])('%s -> %s', (ms, out) => expect(badgeText(ms)).toBe(out));
});

describe('plannedAlarms', () => {
  it('schedules only the phase end by default', () => {
    expect(plannedAlarms(start(), null)).toEqual([
      { name: ALARM.phaseEnd, when: T0 + 25 * MINUTE },
    ]);
  });

  it('adds a warning before the end of focus', () => {
    expect(plannedAlarms(start(), 2)).toContainEqual({
      name: ALARM.warn,
      when: T0 + 23 * MINUTE,
    });
  });

  it('skips a warning longer than the phase', () => {
    expect(plannedAlarms(start(), 30).map((a) => a.name)).toEqual([ALARM.phaseEnd]);
  });

  it('schedules nothing while paused or untimed', () => {
    expect(plannedAlarms(pause(start(), T0, 'user'), 2)).toEqual([]);
    expect(plannedAlarms(start('untilFinished'), 2)).toEqual([]);
  });
});
