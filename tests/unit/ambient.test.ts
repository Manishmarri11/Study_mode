import { describe, expect, it } from 'vitest';
import { fillNoise, type NoiseKind } from '../../lib/sounds';
import {
  ambientWanted,
  createSession,
  enterPhase,
  onPhaseTimerEnd,
  pause,
} from '../../lib/session';
import { DEFAULT_SETTINGS, type Settings } from '../../lib/schema';

/** Deterministic PRNG so the tests are stable. */
function lcg(seed = 42) {
  let x = seed;
  return () => (x = (x * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32;
}

const rms = (a: Float32Array) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
/** Mean absolute difference between neighbours: high for hiss, low for deep noise. */
const roughness = (a: Float32Array) => {
  let d = 0;
  for (let i = 1; i < a.length; i++) d += Math.abs(a[i]! - a[i - 1]!);
  return d / (a.length - 1);
};

describe('fillNoise', () => {
  const gen = (kind: NoiseKind) => {
    const a = new Float32Array(48_000);
    fillNoise(kind, a, lcg());
    return a;
  };

  it.each(['white', 'pink', 'brown'] as const)('%s stays in [-1, 1] and is audible', (kind) => {
    const a = gen(kind);
    expect(Math.max(...a.map(Math.abs))).toBeLessThanOrEqual(1);
    expect(rms(a)).toBeGreaterThan(0.02);
    expect(a.every(Number.isFinite)).toBe(true);
  });

  it('white is rougher than pink, which is rougher than brown', () => {
    const [w, p, b] = (['white', 'pink', 'brown'] as const).map((k) => roughness(gen(k)));
    expect(w).toBeGreaterThan(p!);
    expect(p).toBeGreaterThan(b!);
  });
});

describe('ambientWanted', () => {
  const T0 = 1_700_000_000_000;
  const s = createSession({
    id: 's',
    windowId: 1,
    sessionTabId: 2,
    tabIds: [],
    endMode: 'pomodoro',
    plan: {
      focusMin: 25,
      shortBreakMin: 5,
      longBreakMin: 15,
      sessionsBeforeLong: 4,
      autoStartNext: false,
    },
    strictness: 'soft',
    ruleMode: 'blocklist',
    now: T0,
  });
  const on: Settings['music'] = { ...DEFAULT_SETTINGS.music, source: 'ambient' };

  it('is off by default', () => {
    expect(ambientWanted(s, DEFAULT_SETTINGS.music)).toBe(false);
  });

  it('plays during focus when enabled', () => {
    expect(ambientWanted(s, on)).toBe(true);
  });

  it('follows playDuring for breaks', () => {
    const br = enterPhase(s, 'break', T0);
    expect(ambientWanted(br, on)).toBe(false);
    expect(ambientWanted(br, { ...on, playDuring: { focus: true, break: true } })).toBe(true);
  });

  it('is silent while paused or waiting for a choice', () => {
    expect(ambientWanted(pause(s, T0, 'user'), on)).toBe(false);
    expect(ambientWanted(onPhaseTimerEnd(s, T0 + 25 * 60_000).session, on)).toBe(false);
  });

  it('is silent at zero volume', () => {
    expect(ambientWanted(s, { ...on, volume: 0 })).toBe(false);
  });
});
