import { describe, expect, it } from 'vitest';
import { MAX_RING_MS, SOUNDS, soundLength } from '../../lib/sounds';
import { phaseEndText, warnText } from '../../lib/notifications';
import { SOUND_IDS, type TimerPlan } from '../../lib/schema';
import { createSession, onPhaseTimerEnd } from '../../lib/session';

describe('sounds', () => {
  it('defines every selectable sound', () => {
    for (const id of SOUND_IDS) expect(SOUNDS[id].length).toBeGreaterThan(0);
  });

  it('keeps each sound short and gains in range', () => {
    for (const id of SOUND_IDS) {
      expect(soundLength(SOUNDS[id])).toBeLessThanOrEqual(3);
      for (const n of SOUNDS[id]) {
        expect(n.gain).toBeGreaterThan(0);
        expect(n.gain).toBeLessThanOrEqual(1);
        expect(n.freq).toBeGreaterThan(20);
      }
    }
  });

  it('caps repeating alarms', () => {
    expect(MAX_RING_MS).toBeLessThanOrEqual(5 * 60_000);
  });
});

describe('notification text', () => {
  const T0 = 1_700_000_000_000;
  const plan = (autoStartNext: boolean): TimerPlan => ({
    focusMin: 25,
    shortBreakMin: 5,
    longBreakMin: 15,
    sessionsBeforeLong: 4,
    autoStartNext,
  });
  const start = (autoStartNext: boolean, task?: string) =>
    createSession({
      id: 's',
      windowId: 1,
      sessionTabId: 2,
      tabIds: [],
      endMode: 'pomodoro',
      plan: plan(autoStartNext),
      strictness: 'soft',
      ruleMode: 'blocklist',
      now: T0,
      ...(task ? { task } : {}),
    });

  it('focus end, waiting for a choice, mentions the task', () => {
    const { session, event } = onPhaseTimerEnd(start(false, 'Essay'), T0 + 25 * 60_000);
    const t = phaseEndText(event, session);
    expect(t.title).toBe('Focus block done');
    expect(t.message).toContain('"Essay"');
    expect(t.message).toContain('Take a break');
  });

  it('focus end with auto-start names the next phase', () => {
    const { session, event } = onPhaseTimerEnd(start(true), T0 + 25 * 60_000);
    expect(phaseEndText(event, session).message).toBe('Time for a short break.');
  });

  it('break end', () => {
    const afterFocus = onPhaseTimerEnd(start(true), T0 + 25 * 60_000).session;
    const { session, event } = onPhaseTimerEnd(afterFocus, T0 + 30 * 60_000);
    expect(phaseEndText(event, session)).toEqual({
      title: 'Break is over',
      message: 'Back to focus.',
    });
  });

  it('warning text', () => {
    expect(warnText(2).title).toBe('2 min left');
  });
});
