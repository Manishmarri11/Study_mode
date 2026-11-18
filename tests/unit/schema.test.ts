import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SETTINGS,
  migrateSettings,
  mergeSettings,
  normalizeDomain,
  validateActiveSession,
  validateLog,
  validateSettings,
  SCHEMA_VERSION,
} from '../../lib/schema';

describe('validateSettings', () => {
  it('returns defaults for empty or garbage input', () => {
    expect(validateSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(validateSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(validateSettings('nope')).toEqual(DEFAULT_SETTINGS);
    expect(validateSettings([1, 2])).toEqual(DEFAULT_SETTINGS);
  });

  it('keeps valid fields and replaces only corrupt ones', () => {
    const s = validateSettings({
      timer: { focusMin: 40, shortBreakMin: 'x', autoStartNext: 'yes' },
      alarm: { volume: 0.2 },
    });
    expect(s.timer.focusMin).toBe(40);
    expect(s.timer.shortBreakMin).toBe(DEFAULT_SETTINGS.timer.shortBreakMin);
    expect(s.timer.autoStartNext).toBe(false);
    expect(s.alarm.volume).toBe(0.2);
  });

  it('clamps numbers into range', () => {
    const s = validateSettings({ timer: { focusMin: -5 }, alarm: { volume: 7 } });
    expect(s.timer.focusMin).toBe(1);
    expect(s.alarm.volume).toBe(1);
  });

  it('rejects NaN and Infinity', () => {
    const s = validateSettings({ timer: { focusMin: NaN, longBreakMin: Infinity } });
    expect(s.timer.focusMin).toBe(25);
    expect(s.timer.longBreakMin).toBe(15);
  });

  it('accepts null warnBeforeMin (off) and falls back on junk', () => {
    expect(validateSettings({ alarm: { warnBeforeMin: null } }).alarm.warnBeforeMin).toBeNull();
    expect(validateSettings({ alarm: { warnBeforeMin: 2 } }).alarm.warnBeforeMin).toBe(2);
    expect(validateSettings({ alarm: { warnBeforeMin: 'x' } }).alarm.warnBeforeMin).toBeNull();
  });

  it('rejects unknown enum values', () => {
    const s = validateSettings({ blocking: { ruleMode: 'everything' }, theme: { preset: 'neon' } });
    expect(s.blocking.ruleMode).toBe('blocklist');
    expect(s.theme.preset).toBe('calm');
  });

  it('normalizes and dedupes domain lists', () => {
    const s = validateSettings({
      blocking: { blocklist: ['https://www.Reddit.com/r/x', 'reddit.com', 42, 'not a domain'] },
    });
    expect(s.blocking.blocklist).toEqual(['reddit.com']);
  });

  it('always writes the current schemaVersion', () => {
    expect(validateSettings({ schemaVersion: 0 }).schemaVersion).toBe(SCHEMA_VERSION);
  });
});

describe('migrateSettings', () => {
  it('migrates v0 flat focusMinutes into timer.focusMin', () => {
    const s = migrateSettings({ focusMinutes: 30 });
    expect(s.timer.focusMin).toBe(30);
    expect(s).not.toHaveProperty('focusMinutes');
  });

  it('is a no-op for current-version data', () => {
    expect(migrateSettings(DEFAULT_SETTINGS)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('mergeSettings', () => {
  it('deep-merges a partial patch', () => {
    const s = mergeSettings(DEFAULT_SETTINGS, { timer: { focusMin: 50 } });
    expect(s.timer.focusMin).toBe(50);
    expect(s.timer.shortBreakMin).toBe(5);
  });

  it('replaces arrays rather than merging them', () => {
    const s = mergeSettings(DEFAULT_SETTINGS, { blocking: { blocklist: ['a.com'] } });
    expect(s.blocking.blocklist).toEqual(['a.com']);
  });
});

describe('normalizeDomain', () => {
  it.each([
    ['instagram.com', 'instagram.com'],
    ['https://www.instagram.com/explore?x=1', 'instagram.com'],
    ['  YouTube.COM  ', 'youtube.com'],
    ['*.reddit.com', 'reddit.com'],
    ['m.facebook.com:443', 'm.facebook.com'],
    ['user@news.ycombinator.com', 'news.ycombinator.com'],
  ])('%s -> %s', (input, out) => expect(normalizeDomain(input)).toBe(out));

  it.each(['', 'localhost', 'not a domain', 'http://', 'a..com', '-bad.com'])(
    'rejects %j',
    (input) => expect(normalizeDomain(input)).toBeNull(),
  );
});

describe('validateActiveSession', () => {
  const base = { id: 's1', windowId: 3, sessionTabId: 10, startedAt: 1000 };

  it('returns null when identity fields are missing', () => {
    expect(validateActiveSession(null)).toBeNull();
    expect(validateActiveSession({ ...base, windowId: 'x' })).toBeNull();
    expect(validateActiveSession({ ...base, id: '' })).toBeNull();
  });

  it('fills defaults for everything else', () => {
    const s = validateActiveSession(base)!;
    expect(s.phase).toBe('focus');
    expect(s.tabIds).toEqual([10]);
    expect(s.plan.focusMin).toBe(25);
    expect(s.pauseReason).toBeNull();
    expect(s.phaseStartedAt).toBe(1000);
  });

  it('forces endsAt null for untilFinished', () => {
    const s = validateActiveSession({ ...base, endMode: 'untilFinished', endsAt: 5 })!;
    expect(s.endsAt).toBeNull();
  });

  it('drops malformed unlocks and tab ids', () => {
    const s = validateActiveSession({
      ...base,
      tabIds: [10, 'x', 11.5, 12],
      unlocked: [{ domain: 'x.com', until: 5 }, { domain: 3 }, 'bad'],
    })!;
    expect(s.tabIds).toEqual([10, 12]);
    expect(s.unlocked).toEqual([{ domain: 'x.com', until: 5 }]);
  });
});

describe('validateLog', () => {
  it('filters invalid entries', () => {
    const log = validateLog([
      { id: 'a', date: '2026-01-01T00:00:00Z', focusMinutes: 25, endedBy: 'timer', focusLosses: 0 },
      { id: 'b', date: 'not a date' },
      null,
    ]);
    expect(log).toHaveLength(1);
    expect(log[0]!.id).toBe('a');
  });

  it('returns [] for non-arrays', () => {
    expect(validateLog({})).toEqual([]);
  });
});
