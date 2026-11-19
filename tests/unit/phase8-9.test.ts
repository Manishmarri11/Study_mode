import { describe, expect, it } from 'vitest';
import { applyPreset, detectPreset, DEFAULT_SETTINGS, type LogEntry } from '../../lib/schema';
import { dayKey, formatMinutes, summarizeLog } from '../../lib/stats';
import { recentTasks } from '../../lib/providers/local';
import { parseRequest, sanitizeWorkspaceUrl } from '../../lib/messaging';

describe('timer presets', () => {
  it('applies preset lengths', () => {
    const t = applyPreset(DEFAULT_SETTINGS.timer, 'deep-work');
    expect(t).toMatchObject({
      preset: 'deep-work',
      focusMin: 50,
      shortBreakMin: 10,
      longBreakMin: 30,
    });
  });

  it('custom keeps current lengths', () => {
    const t = applyPreset({ ...DEFAULT_SETTINGS.timer, focusMin: 33 }, 'custom');
    expect(t).toMatchObject({ preset: 'custom', focusMin: 33 });
  });

  it('detects presets from lengths', () => {
    expect(detectPreset({ focusMin: 25, shortBreakMin: 5, longBreakMin: 15 })).toBe('pomodoro');
    expect(detectPreset({ focusMin: 50, shortBreakMin: 10, longBreakMin: 30 })).toBe('deep-work');
    expect(detectPreset({ focusMin: 30, shortBreakMin: 5, longBreakMin: 15 })).toBe('custom');
  });
});

const entry = (
  date: Date,
  focusMinutes: number,
  task?: string,
  id = String(Math.random()),
): LogEntry => ({
  id,
  date: date.toISOString(),
  focusMinutes,
  endedBy: 'finished',
  focusLosses: 0,
  ...(task ? { task } : {}),
});

/** Local noon N days ago, so the date never crosses a day boundary in any timezone. */
const daysAgo = (n: number, base = new Date(2026, 10, 18, 12)) => {
  const d = new Date(base);
  d.setDate(d.getDate() - n);
  return d;
};
const NOW = new Date(2026, 10, 18, 18).getTime();

describe('summarizeLog', () => {
  it('handles an empty log', () => {
    const s = summarizeLog([], NOW);
    expect(s).toMatchObject({ todayMinutes: 0, weekMinutes: 0, totalSessions: 0, streakDays: 0 });
    expect(s.last7).toHaveLength(7);
    expect(s.last7[6]!.key).toBe(dayKey(new Date(NOW)));
  });

  it('totals today, the last 7 days and all time', () => {
    const log = [
      entry(daysAgo(0), 25),
      entry(daysAgo(0), 10),
      entry(daysAgo(3), 50),
      entry(daysAgo(10), 100),
    ];
    const s = summarizeLog(log, NOW);
    expect(s.todayMinutes).toBe(35);
    expect(s.weekMinutes).toBe(85);
    expect(s.totalMinutes).toBe(185);
    expect(s.totalSessions).toBe(4);
    expect(s.last7[3]!.minutes).toBe(50);
  });

  it('counts a streak ending today', () => {
    const log = [
      entry(daysAgo(0), 5),
      entry(daysAgo(1), 5),
      entry(daysAgo(2), 5),
      entry(daysAgo(4), 5),
    ];
    expect(summarizeLog(log, NOW).streakDays).toBe(3);
  });

  it('a streak can end yesterday if nothing yet today', () => {
    const log = [entry(daysAgo(1), 5), entry(daysAgo(2), 5)];
    expect(summarizeLog(log, NOW).streakDays).toBe(2);
  });

  it('zero-minute sessions do not count toward a streak', () => {
    expect(summarizeLog([entry(daysAgo(0), 0)], NOW).streakDays).toBe(0);
  });
});

describe('formatMinutes', () => {
  it.each([
    [0, '0 min'],
    [0.4, 'under a minute'],
    [25, '25 min'],
    [60, '1 h'],
    [65, '1 h 5 min'],
  ])('%s -> %s', (m, out) => expect(formatMinutes(m)).toBe(out));
});

describe('recentTasks (local provider)', () => {
  it('returns distinct tasks, newest first, case-insensitive', () => {
    const log = [
      entry(daysAgo(3), 5, 'Essay'),
      entry(daysAgo(2), 5, 'Math'),
      entry(daysAgo(1), 5, 'essay'),
      entry(daysAgo(0), 5),
    ];
    expect(recentTasks(log, 10).map((t) => t.title)).toEqual(['essay', 'Math']);
  });

  it('respects the limit', () => {
    const log = ['a', 'b', 'c'].map((t, i) => entry(daysAgo(i), 5, t));
    expect(recentTasks(log, 2)).toHaveLength(2);
  });
});

describe('message validation for settings import / preview / log', () => {
  it('accepts an object for import, rejects non-objects', () => {
    expect(parseRequest({ type: 'settings/import', data: { timer: {} } })).not.toBeNull();
    expect(parseRequest({ type: 'settings/import', data: 'x' })).toBeNull();
  });

  it('only previews known sounds', () => {
    expect(parseRequest({ type: 'alarm/preview', sound: 'bell' })).toEqual({
      type: 'alarm/preview',
      sound: 'bell',
    });
    expect(parseRequest({ type: 'alarm/preview', sound: 'none' })).toBeNull();
    expect(parseRequest({ type: 'alarm/preview', sound: '../x' })).toBeNull();
  });

  it('accepts log/clear and rejects unknown types', () => {
    expect(parseRequest({ type: 'log/clear' })).toEqual({ type: 'log/clear' });
    expect(parseRequest({ type: 'log/delete-everything' })).toBeNull();
  });

  it('start overrides are validated and workspace URLs sanitized', () => {
    const r = parseRequest({
      type: 'session/start',
      overrides: {
        endMode: 'pomodoro',
        strictness: 'hard',
        ruleMode: 'nope',
        workspaceUrls: ['wikipedia.org', 'javascript:alert(1)', 'file:///etc/passwd', 42],
      },
    });
    expect(r).toEqual({
      type: 'session/start',
      overrides: {
        endMode: 'pomodoro',
        strictness: 'hard',
        workspaceUrls: ['https://wikipedia.org/'],
      },
    });
  });

  it('custom length must be in range', () => {
    expect(
      parseRequest({ type: 'session/start', overrides: { endMode: 'custom', customMin: 0 } }),
    ).toBeNull();
    expect(
      parseRequest({ type: 'session/start', overrides: { endMode: 'custom', customMin: 45 } }),
    ).not.toBeNull();
  });

  it('sanitizeWorkspaceUrl', () => {
    expect(sanitizeWorkspaceUrl('docs.google.com/x')).toBe('https://docs.google.com/x');
    expect(sanitizeWorkspaceUrl('chrome://settings')).toBeNull();
  });
});
