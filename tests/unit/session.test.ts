import { describe, expect, it } from 'vitest';
import {
  addTab,
  allowedActions,
  breakAfterFocus,
  createSession,
  decideRecovery,
  enterPhase,
  extend,
  isTimerDue,
  onFocusLost,
  onFocusReturned,
  onPhaseTimerEnd,
  pause,
  planFromSettings,
  removeTab,
  resume,
  skip,
  toLogEntry,
  unlockDomain,
  pruneUnlocks,
} from '../../lib/session';
import { MINUTE, totalFocusMs } from '../../lib/timer-math';
import { DEFAULT_SETTINGS, type ActiveSession, type TimerPlan } from '../../lib/schema';

const T0 = 1_700_000_000_000;
const plan: TimerPlan = {
  focusMin: 25,
  shortBreakMin: 5,
  longBreakMin: 15,
  sessionsBeforeLong: 4,
  autoStartNext: false,
};

function start(over: Partial<Parameters<typeof createSession>[0]> = {}): ActiveSession {
  return createSession({
    id: 's1',
    windowId: 1,
    sessionTabId: 10,
    tabIds: [11],
    endMode: 'pomodoro',
    plan,
    strictness: 'soft',
    ruleMode: 'blocklist',
    now: T0,
    ...over,
  });
}

describe('createSession', () => {
  it('starts in focus with endsAt and the session tab in scope', () => {
    const s = start({ task: '  Read ch. 3 ' });
    expect(s.phase).toBe('focus');
    expect(s.endsAt).toBe(T0 + 25 * MINUTE);
    expect(s.tabIds).toEqual([10, 11]);
    expect(s.task).toBe('Read ch. 3');
  });

  it('untilFinished has no end time', () => {
    expect(start({ endMode: 'untilFinished' }).endsAt).toBeNull();
  });

  it('omits empty task', () => {
    expect(start({ task: '   ' })).not.toHaveProperty('task');
  });
});

describe('planFromSettings', () => {
  it('uses custom minutes only in custom mode', () => {
    expect(planFromSettings(DEFAULT_SETTINGS.timer, 'custom', 40).focusMin).toBe(40);
    expect(planFromSettings(DEFAULT_SETTINGS.timer, 'pomodoro', 40).focusMin).toBe(25);
  });

  it('disables auto-start outside pomodoro', () => {
    const timer = { ...DEFAULT_SETTINGS.timer, autoStartNext: true };
    expect(planFromSettings(timer, 'pomodoro').autoStartNext).toBe(true);
    expect(planFromSettings(timer, 'custom', 30).autoStartNext).toBe(false);
  });
});

describe('phase transitions and long-break cadence', () => {
  it('long break every Nth focus', () => {
    let s = start();
    const breaks: string[] = [];
    for (let i = 0; i < 8; i++) {
      s = skip(s, T0); // focus -> break
      breaks.push(s.phase);
      s = skip(s, T0); // break -> focus
    }
    expect(breaks).toEqual([
      'break',
      'break',
      'break',
      'longBreak',
      'break',
      'break',
      'break',
      'longBreak',
    ]);
  });

  it('respects sessionsBeforeLong = 1', () => {
    const s = start({ plan: { ...plan, sessionsBeforeLong: 1 } });
    expect(breakAfterFocus(s)).toBe('longBreak');
  });

  it('leaving focus banks focus time and increments the round', () => {
    const s = enterPhase(start(), 'break', T0 + 10 * MINUTE);
    expect(s.focusMsBanked).toBe(10 * MINUTE);
    expect(s.roundIndex).toBe(1);
    expect(s.endsAt).toBe(T0 + 15 * MINUTE);
  });

  it('leaving a break does not bank focus time', () => {
    let s = enterPhase(start(), 'break', T0 + 25 * MINUTE);
    s = enterPhase(s, 'focus', T0 + 30 * MINUTE);
    expect(s.focusMsBanked).toBe(25 * MINUTE);
    expect(s.roundIndex).toBe(1);
  });

  it('entering a phase clears pause, choice and unlocks', () => {
    let s = unlockDomain(start(), 'x.com', T0, 5);
    s = pause(s, T0 + MINUTE, 'user');
    s = enterPhase(s, 'break', T0 + 2 * MINUTE);
    expect(s.pausedAt).toBeNull();
    expect(s.unlocked).toEqual([]);
  });
});

describe('onPhaseTimerEnd', () => {
  it('waits for a choice when auto-start is off', () => {
    const { session, event } = onPhaseTimerEnd(start(), T0 + 25 * MINUTE);
    expect(event).toBe('focusEnded');
    expect(session.awaitingChoice).toBe(true);
    expect(session.phase).toBe('focus');
  });

  it('moves straight to the next phase when auto-start is on', () => {
    const s = start({ plan: { ...plan, autoStartNext: true } });
    const { session } = onPhaseTimerEnd(s, T0 + 25 * MINUTE);
    expect(session.phase).toBe('break');
    expect(session.awaitingChoice).toBe(false);
    expect(session.focusMsBanked).toBe(25 * MINUTE);
  });

  it('reports breakEnded for breaks', () => {
    const s = enterPhase(start(), 'break', T0);
    expect(onPhaseTimerEnd(s, T0 + 5 * MINUTE).event).toBe('breakEnded');
  });

  it('"Keep going" restarts the clock from now and excludes the waiting gap', () => {
    const ended = onPhaseTimerEnd(start(), T0 + 25 * MINUTE).session;
    const kept = extend(ended, T0 + 30 * MINUTE, 5); // user waited 5 min before choosing
    expect(kept.awaitingChoice).toBe(false);
    expect(kept.endsAt).toBe(T0 + 35 * MINUTE);
    expect(totalFocusMs(kept, T0 + 35 * MINUTE)).toBe(30 * MINUTE);
  });
});

describe('isTimerDue', () => {
  it('is due only when running and past endsAt', () => {
    const s = start();
    expect(isTimerDue(s, T0 + 24 * MINUTE)).toBe(false);
    expect(isTimerDue(s, T0 + 25 * MINUTE)).toBe(true);
    expect(isTimerDue(pause(s, T0, 'user'), T0 + 99 * MINUTE)).toBe(false);
    expect(isTimerDue({ ...s, awaitingChoice: true }, T0 + 99 * MINUTE)).toBe(false);
    expect(isTimerDue(start({ endMode: 'untilFinished' }), T0 + 999 * MINUTE)).toBe(false);
  });
});

describe('pause reasons', () => {
  it('a user pause upgrades a focus-loss pause', () => {
    let s = pause(start(), T0, 'focusLoss');
    s = pause(s, T0 + 1, 'user');
    expect(s.pauseReason).toBe('user');
    expect(s.pausedAt).toBe(T0);
  });

  it('does not pause while awaiting a choice', () => {
    const s = { ...start(), awaitingChoice: true };
    expect(pause(s, T0, 'user')).toBe(s);
  });

  it('resume on a running session is a no-op', () => {
    const s = start();
    expect(resume(s, T0)).toBe(s);
  });
});

describe('focus loss', () => {
  it('counts the loss and pauses when enabled', () => {
    const s = onFocusLost(start(), T0 + MINUTE, true);
    expect(s.focusLosses).toBe(1);
    expect(s.pauseReason).toBe('focusLoss');
  });

  it('counts but does not pause when disabled', () => {
    const s = onFocusLost(start(), T0 + MINUTE, false);
    expect(s.focusLosses).toBe(1);
    expect(s.pausedAt).toBeNull();
  });

  it('does not double count while already paused', () => {
    let s = onFocusLost(start(), T0, true);
    s = onFocusLost(s, T0 + 1, true);
    expect(s.focusLosses).toBe(1);
  });

  it('ignores focus loss during breaks', () => {
    const s = enterPhase(start(), 'break', T0);
    expect(onFocusLost(s, T0 + 1, true)).toBe(s);
  });

  it('returning resumes only a focus-loss pause', () => {
    const lost = onFocusLost(start(), T0, true);
    expect(onFocusReturned(lost, T0 + MINUTE).pausedAt).toBeNull();
    const userPaused = pause(start(), T0, 'user');
    expect(onFocusReturned(userPaused, T0 + MINUTE).pausedAt).toBe(T0);
  });
});

describe('tabs and unlocks', () => {
  it('adds and removes tab ids without duplicates', () => {
    let s = addTab(start(), 12);
    s = addTab(s, 12);
    expect(s.tabIds).toEqual([10, 11, 12]);
    expect(removeTab(s, 11).tabIds).toEqual([10, 12]);
  });

  it('unlock replaces an existing unlock and prunes expired', () => {
    let s = unlockDomain(start(), 'a.com', T0, 5);
    s = unlockDomain(s, 'b.com', T0 + 10 * MINUTE, 5); // a.com expired
    s = unlockDomain(s, 'b.com', T0 + 11 * MINUTE, 5);
    expect(s.unlocked).toEqual([{ domain: 'b.com', until: T0 + 16 * MINUTE }]);
  });

  it('hard mode never unlocks', () => {
    const s = start({ strictness: 'hard' });
    expect(unlockDomain(s, 'a.com', T0, 5).unlocked).toEqual([]);
  });

  it('pruneUnlocks returns the same object when nothing expired', () => {
    const s = unlockDomain(start(), 'a.com', T0, 5);
    expect(pruneUnlocks(s, T0)).toBe(s);
    expect(pruneUnlocks(s, T0 + 6 * MINUTE).unlocked).toEqual([]);
  });
});

describe('allowedActions', () => {
  const timer = DEFAULT_SETTINGS.timer;

  it('running focus: pause, skip, extend', () => {
    const a = allowedActions(start(), timer);
    expect(a).toMatchObject({ pause: true, resume: false, skip: true, extend: true });
    expect(a.takeBreak).toBe(false);
  });

  it('respects disabled settings', () => {
    const a = allowedActions(start(), {
      ...timer,
      allowPause: false,
      allowSkip: false,
      allowExtend: false,
    });
    expect(a).toMatchObject({ pause: false, skip: false, extend: false, finish: true });
  });

  it('after focus ends: keep going and take a break', () => {
    const s = onPhaseTimerEnd(start(), T0 + 25 * MINUTE).session;
    const a = allowedActions(s, { ...timer, allowExtend: false });
    expect(a).toMatchObject({ extend: true, takeBreak: true, pause: false, skip: false });
  });

  it('untilFinished: take a break is available, no skip or extend', () => {
    const a = allowedActions(start({ endMode: 'untilFinished' }), timer);
    expect(a).toMatchObject({ takeBreak: true, skip: false, extend: false });
  });
});

describe('toLogEntry', () => {
  it('reports focus minutes including the running phase', () => {
    let s = enterPhase(start({ task: 'Essay' }), 'break', T0 + 25 * MINUTE);
    s = enterPhase(s, 'focus', T0 + 30 * MINUTE);
    const e = toLogEntry(s, T0 + 40 * MINUTE, 'finished');
    expect(e).toEqual({
      id: 's1',
      date: new Date(T0).toISOString(),
      task: 'Essay',
      focusMinutes: 35,
      endedBy: 'finished',
      focusLosses: 0,
    });
  });
});

describe('decideRecovery', () => {
  it('no session -> cleanup', () => {
    expect(decideRecovery(null, true, T0)).toEqual({ kind: 'cleanup' });
  });

  it('window gone -> finalize as windowClosed', () => {
    expect(decideRecovery(start(), false, T0)).toEqual({
      kind: 'finalize',
      endedBy: 'windowClosed',
    });
  });

  it('endsAt passed -> phaseEnd', () => {
    expect(decideRecovery(start(), true, T0 + 26 * MINUTE)).toEqual({ kind: 'phaseEnd' });
  });

  it('paused past endsAt -> restore, not phaseEnd', () => {
    const s = pause(start(), T0 + MINUTE, 'user');
    expect(decideRecovery(s, true, T0 + 99 * MINUTE)).toEqual({ kind: 'restore' });
  });

  it('still running -> restore', () => {
    expect(decideRecovery(start(), true, T0 + MINUTE)).toEqual({ kind: 'restore' });
  });

  it('window gone takes priority over a due timer', () => {
    expect(decideRecovery(start(), false, T0 + 99 * MINUTE).kind).toBe('finalize');
  });
});
