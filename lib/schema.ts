/**
 * Data model, defaults, validation and migration.
 * Pure module: no browser APIs. Every validator falls back field-by-field to defaults,
 * so a missing or corrupt value can never break a session.
 */

export const SCHEMA_VERSION = 1;

export const SOUND_IDS = ['chime', 'bell', 'soft'] as const;
export type SoundId = (typeof SOUND_IDS)[number];

export const THEME_PRESETS = ['calm', 'forest', 'dusk', 'paper'] as const;
export type ThemePreset = (typeof THEME_PRESETS)[number];

export type TimerPreset = 'pomodoro' | 'deep-work' | 'custom';
export type EndMode = 'pomodoro' | 'custom' | 'untilFinished';
export type Phase = 'focus' | 'break' | 'longBreak';
export type Strictness = 'soft' | 'hard';
export type RuleMode = 'blocklist' | 'allowlist';

export type Settings = {
  schemaVersion: number;
  timer: {
    preset: TimerPreset;
    focusMin: number;
    shortBreakMin: number;
    longBreakMin: number;
    sessionsBeforeLong: number;
    autoStartNext: boolean;
    allowPause: boolean;
    allowSkip: boolean;
    allowExtend: boolean;
    extendMin: number;
  };
  alarm: {
    sound: SoundId | 'none';
    volume: number;
    notify: boolean;
    warnBeforeMin: number | null;
    repeatUntilDismissed: boolean;
    badgeCountdown: boolean;
  };
  breaks: {
    blockDuringBreak: boolean;
    suggestions: boolean;
  };
  blocking: {
    ruleMode: RuleMode;
    blocklist: string[];
    allowlist: string[];
    strictness: Strictness;
    softDelaySec: number;
    unlockMin: number;
    pauseWhenWindowLosesFocus: boolean;
  };
  theme: {
    preset: ThemePreset;
    mode: 'light' | 'dark' | 'system';
    textScale: number;
    minimal: boolean;
  };
  /** Optional generated background noise (white/pink/brown), played from the offscreen document. */
  music: {
    source: 'off' | 'ambient';
    ambientType: 'white' | 'pink' | 'brown';
    volume: number;
    fadeSec: number;
    playDuring: { focus: boolean; break: boolean };
  };
  /** Remembers the popup's last length choice. */
  lastChoice: { endMode: EndMode; customMin: number };
};

/** Timer values frozen at session start, so editing settings mid-session is predictable. */
export type TimerPlan = {
  focusMin: number;
  shortBreakMin: number;
  longBreakMin: number;
  sessionsBeforeLong: number;
  autoStartNext: boolean;
};

export type ActiveSession = {
  id: string;
  windowId: number;
  sessionTabId: number;
  tabIds: number[];
  task?: string;
  endMode: EndMode;
  phase: Phase;
  roundIndex: number;
  startedAt: number;
  endsAt: number | null;
  pausedAt: number | null;
  strictness: Strictness;
  ruleMode: RuleMode;
  focusLosses: number;
  unlocked: { domain: string; until: number }[];
  // --- Additions beyond the spec's sketch, needed by the engine ---
  plan: TimerPlan;
  /** When the current phase started (wall clock). */
  phaseStartedAt: number;
  /** Total paused time inside the current phase. */
  phasePausedMs: number;
  /** Why we are paused; focus-return only auto-resumes 'focusLoss' pauses. */
  pauseReason: 'user' | 'focusLoss' | null;
  /** The phase timer hit zero and we are waiting for the user to choose what's next. */
  awaitingChoice: boolean;
  /** Focus time from completed focus phases. */
  focusMsBanked: number;
};

export type EndedBy = 'timer' | 'finished' | 'windowClosed';

export type LogEntry = {
  id: string;
  date: string; // ISO timestamp of session start
  task?: string;
  focusMinutes: number;
  endedBy: EndedBy;
  focusLosses: number;
};

export const PRESETS: Record<Exclude<TimerPreset, 'custom'>, Partial<Settings['timer']>> = {
  pomodoro: { focusMin: 25, shortBreakMin: 5, longBreakMin: 15 },
  'deep-work': { focusMin: 50, shortBreakMin: 10, longBreakMin: 30 },
};

export const DEFAULT_BLOCKLIST = [
  'instagram.com',
  'tiktok.com',
  'facebook.com',
  'x.com',
  'twitter.com',
  'reddit.com',
  'youtube.com',
  'netflix.com',
];

export const DEFAULT_SETTINGS: Settings = {
  schemaVersion: SCHEMA_VERSION,
  timer: {
    preset: 'pomodoro',
    focusMin: 25,
    shortBreakMin: 5,
    longBreakMin: 15,
    sessionsBeforeLong: 4,
    autoStartNext: false,
    allowPause: true,
    allowSkip: true,
    allowExtend: true,
    extendMin: 5,
  },
  alarm: {
    sound: 'chime',
    volume: 0.6,
    notify: false, // needs an optional permission; the user turns it on
    warnBeforeMin: null,
    repeatUntilDismissed: false,
    badgeCountdown: true,
  },
  breaks: { blockDuringBreak: false, suggestions: true },
  blocking: {
    ruleMode: 'blocklist',
    blocklist: DEFAULT_BLOCKLIST,
    allowlist: [],
    strictness: 'soft',
    softDelaySec: 15,
    unlockMin: 5,
    pauseWhenWindowLosesFocus: true,
  },
  theme: { preset: 'calm', mode: 'system', textScale: 1, minimal: false },
  music: {
    source: 'off',
    ambientType: 'brown',
    volume: 0.3,
    fadeSec: 3,
    playDuring: { focus: true, break: false },
  },
  lastChoice: { endMode: 'pomodoro', customMin: 45 },
};

export const LIMITS = {
  minutes: { min: 1, max: 600 },
  sessionsBeforeLong: { min: 1, max: 12 },
  softDelaySec: { min: 0, max: 300 },
  unlockMin: { min: 1, max: 120 },
  textScale: { min: 0.8, max: 1.6 },
  maxDomains: 500,
  maxTaskLength: 200,
} as const;

// ---------- primitive validators ----------

type Obj = Record<string, unknown>;

export function isObj(v: unknown): v is Obj {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function obj(v: unknown): Obj {
  return isObj(v) ? v : {};
}

export function num(v: unknown, fallback: number, min: number, max: number): number {
  return typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;
}

export function int(v: unknown, fallback: number, min: number, max: number): number {
  return Math.round(num(v, fallback, min, max));
}

export function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === 'boolean' ? v : fallback;
}

export function oneOf<T extends string>(v: unknown, options: readonly T[], fallback: T): T {
  return typeof v === 'string' && (options as readonly string[]).includes(v) ? (v as T) : fallback;
}

// ---------- domains ----------

const DOMAIN_RE = /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/**
 * Turns user input like "https://www.Instagram.com/explore" into "instagram.com".
 * Returns null when the input is not a plausible domain.
 */
export function normalizeDomain(input: string): string | null {
  let s = input.trim().toLowerCase();
  if (!s) return null;
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, ''); // scheme
  s = s.split(/[/?#]/)[0] ?? ''; // path, query, hash
  s = s.replace(/^[^@]*@/, ''); // userinfo
  s = s.replace(/:\d+$/, ''); // port
  s = s
    .replace(/^\*\./, '')
    .replace(/^www\./, '')
    .replace(/\.$/, '');
  return DOMAIN_RE.test(s) ? s : null;
}

export function domainList(v: unknown, fallback: string[]): string[] {
  if (!Array.isArray(v)) return fallback;
  const out = new Set<string>();
  for (const item of v) {
    if (typeof item !== 'string') continue;
    const d = normalizeDomain(item);
    if (d) out.add(d);
    if (out.size >= LIMITS.maxDomains) break;
  }
  return [...out];
}

// ---------- settings ----------

export function validateSettings(input: unknown): Settings {
  const raw = obj(input);
  const d = DEFAULT_SETTINGS;
  const t = obj(raw.timer);
  const a = obj(raw.alarm);
  const br = obj(raw.breaks);
  const b = obj(raw.blocking);
  const th = obj(raw.theme);
  const m = obj(raw.music);
  const pd = obj(m.playDuring);
  const lc = obj(raw.lastChoice);
  const mins = LIMITS.minutes;

  const warn = a.warnBeforeMin === null ? null : int(a.warnBeforeMin, -1, 1, 60);

  return {
    schemaVersion: SCHEMA_VERSION,
    timer: {
      preset: oneOf(t.preset, ['pomodoro', 'deep-work', 'custom'], d.timer.preset),
      focusMin: int(t.focusMin, d.timer.focusMin, mins.min, mins.max),
      shortBreakMin: int(t.shortBreakMin, d.timer.shortBreakMin, mins.min, mins.max),
      longBreakMin: int(t.longBreakMin, d.timer.longBreakMin, mins.min, mins.max),
      sessionsBeforeLong: int(
        t.sessionsBeforeLong,
        d.timer.sessionsBeforeLong,
        LIMITS.sessionsBeforeLong.min,
        LIMITS.sessionsBeforeLong.max,
      ),
      autoStartNext: bool(t.autoStartNext, d.timer.autoStartNext),
      allowPause: bool(t.allowPause, d.timer.allowPause),
      allowSkip: bool(t.allowSkip, d.timer.allowSkip),
      allowExtend: bool(t.allowExtend, d.timer.allowExtend),
      extendMin: int(t.extendMin, d.timer.extendMin, 1, 60),
    },
    alarm: {
      sound: oneOf(a.sound, [...SOUND_IDS, 'none'] as const, d.alarm.sound),
      volume: num(a.volume, d.alarm.volume, 0, 1),
      notify: bool(a.notify, d.alarm.notify),
      warnBeforeMin: warn === -1 ? d.alarm.warnBeforeMin : warn,
      repeatUntilDismissed: bool(a.repeatUntilDismissed, d.alarm.repeatUntilDismissed),
      badgeCountdown: bool(a.badgeCountdown, d.alarm.badgeCountdown),
    },
    breaks: {
      blockDuringBreak: bool(br.blockDuringBreak, d.breaks.blockDuringBreak),
      suggestions: bool(br.suggestions, d.breaks.suggestions),
    },
    blocking: {
      ruleMode: oneOf(b.ruleMode, ['blocklist', 'allowlist'], d.blocking.ruleMode),
      blocklist: domainList(b.blocklist, d.blocking.blocklist),
      allowlist: domainList(b.allowlist, d.blocking.allowlist),
      strictness: oneOf(b.strictness, ['soft', 'hard'], d.blocking.strictness),
      softDelaySec: int(
        b.softDelaySec,
        d.blocking.softDelaySec,
        LIMITS.softDelaySec.min,
        LIMITS.softDelaySec.max,
      ),
      unlockMin: int(b.unlockMin, d.blocking.unlockMin, LIMITS.unlockMin.min, LIMITS.unlockMin.max),
      pauseWhenWindowLosesFocus: bool(
        b.pauseWhenWindowLosesFocus,
        d.blocking.pauseWhenWindowLosesFocus,
      ),
    },
    theme: {
      preset: oneOf(th.preset, THEME_PRESETS, d.theme.preset),
      mode: oneOf(th.mode, ['light', 'dark', 'system'], d.theme.mode),
      textScale: num(th.textScale, d.theme.textScale, LIMITS.textScale.min, LIMITS.textScale.max),
      minimal: bool(th.minimal, d.theme.minimal),
    },
    music: {
      source: oneOf(m.source, ['off', 'ambient'], d.music.source),
      ambientType: oneOf(m.ambientType, ['white', 'pink', 'brown'], d.music.ambientType),
      volume: num(m.volume, d.music.volume, 0, 1),
      fadeSec: num(m.fadeSec, d.music.fadeSec, 0, 30),
      playDuring: {
        focus: bool(pd.focus, d.music.playDuring.focus),
        break: bool(pd.break, d.music.playDuring.break),
      },
    },
    lastChoice: {
      endMode: oneOf(lc.endMode, ['pomodoro', 'custom', 'untilFinished'], d.lastChoice.endMode),
      customMin: int(lc.customMin, d.lastChoice.customMin, mins.min, mins.max),
    },
  };
}

/**
 * Upgrades stored settings from any older schemaVersion to the current one, then validates.
 * v0 = anything without a schemaVersion (pre-release); fields are compatible, so validate only.
 */
export function migrateSettings(input: unknown): Settings {
  const raw = obj(input);
  const version = typeof raw.schemaVersion === 'number' ? raw.schemaVersion : 0;
  let data: Obj = { ...raw };
  if (version < 1) {
    // Example of a real migration step: early builds stored a flat `focusMinutes`.
    if (typeof data.focusMinutes === 'number') {
      data = { ...data, timer: { ...obj(data.timer), focusMin: data.focusMinutes } };
      delete data.focusMinutes;
    }
  }
  return validateSettings(data);
}

/** Deep-merges a partial settings patch onto current settings, then validates. */
export function mergeSettings(current: Settings, patch: unknown): Settings {
  return validateSettings(deepMerge(current, obj(patch)));
}

function deepMerge(base: Obj, patch: Obj): Obj {
  const out: Obj = { ...base };
  for (const [k, v] of Object.entries(patch)) {
    out[k] = isObj(v) && isObj(base[k]) ? deepMerge(base[k] as Obj, v) : v;
  }
  return out;
}

// ---------- active session ----------

function finiteInt(v: unknown): number | null {
  return typeof v === 'number' && Number.isInteger(v) ? v : null;
}

/** Returns null if the core identity of the session is unusable (no window, no id). */
export function validateActiveSession(input: unknown): ActiveSession | null {
  if (!isObj(input)) return null;
  const id = typeof input.id === 'string' && input.id ? input.id : null;
  const windowId = finiteInt(input.windowId);
  const sessionTabId = finiteInt(input.sessionTabId);
  const startedAt = num(input.startedAt, NaN, 0, Number.MAX_SAFE_INTEGER);
  if (id === null || windowId === null || sessionTabId === null || Number.isNaN(startedAt)) {
    return null;
  }
  const dt = DEFAULT_SETTINGS.timer;
  const p = obj(input.plan);
  const mins = LIMITS.minutes;
  const tabIds = Array.isArray(input.tabIds)
    ? input.tabIds.filter((x): x is number => Number.isInteger(x))
    : [];
  const unlocked = Array.isArray(input.unlocked)
    ? input.unlocked.flatMap((u) => {
        const o = obj(u);
        const domain = typeof o.domain === 'string' ? normalizeDomain(o.domain) : null;
        return domain && typeof o.until === 'number' ? [{ domain, until: o.until }] : [];
      })
    : [];
  const endsAt =
    typeof input.endsAt === 'number' && Number.isFinite(input.endsAt) ? input.endsAt : null;
  const pausedAt =
    typeof input.pausedAt === 'number' && Number.isFinite(input.pausedAt) ? input.pausedAt : null;
  const endMode = oneOf(input.endMode, ['pomodoro', 'custom', 'untilFinished'], 'pomodoro');
  const task =
    typeof input.task === 'string' && input.task.trim()
      ? input.task.trim().slice(0, LIMITS.maxTaskLength)
      : undefined;

  return {
    id,
    windowId,
    sessionTabId,
    tabIds: tabIds.includes(sessionTabId) ? tabIds : [sessionTabId, ...tabIds],
    ...(task ? { task } : {}),
    endMode,
    phase: oneOf(input.phase, ['focus', 'break', 'longBreak'], 'focus'),
    roundIndex: int(input.roundIndex, 0, 0, 10_000),
    startedAt,
    endsAt: endMode === 'untilFinished' ? null : endsAt,
    pausedAt,
    strictness: oneOf(input.strictness, ['soft', 'hard'], 'soft'),
    ruleMode: oneOf(input.ruleMode, ['blocklist', 'allowlist'], 'blocklist'),
    focusLosses: int(input.focusLosses, 0, 0, 1_000_000),
    unlocked,
    plan: {
      focusMin: int(p.focusMin, dt.focusMin, mins.min, mins.max),
      shortBreakMin: int(p.shortBreakMin, dt.shortBreakMin, mins.min, mins.max),
      longBreakMin: int(p.longBreakMin, dt.longBreakMin, mins.min, mins.max),
      sessionsBeforeLong: int(p.sessionsBeforeLong, dt.sessionsBeforeLong, 1, 12),
      autoStartNext: bool(p.autoStartNext, dt.autoStartNext),
    },
    phaseStartedAt: num(input.phaseStartedAt, startedAt, 0, Number.MAX_SAFE_INTEGER),
    phasePausedMs: num(input.phasePausedMs, 0, 0, Number.MAX_SAFE_INTEGER),
    pauseReason:
      pausedAt === null
        ? null
        : oneOf<'user' | 'focusLoss'>(input.pauseReason, ['user', 'focusLoss'], 'user'),
    awaitingChoice: bool(input.awaitingChoice, false),
    focusMsBanked: num(input.focusMsBanked, 0, 0, Number.MAX_SAFE_INTEGER),
  };
}

// ---------- log ----------

export const MAX_LOG_ENTRIES = 1000;

export function validateLogEntry(input: unknown): LogEntry | null {
  if (!isObj(input)) return null;
  if (typeof input.id !== 'string' || typeof input.date !== 'string') return null;
  if (Number.isNaN(Date.parse(input.date))) return null;
  const task = typeof input.task === 'string' && input.task ? input.task : undefined;
  return {
    id: input.id,
    date: input.date,
    ...(task ? { task } : {}),
    focusMinutes: num(input.focusMinutes, 0, 0, 100_000),
    endedBy: oneOf(input.endedBy, ['timer', 'finished', 'windowClosed'], 'finished'),
    focusLosses: int(input.focusLosses, 0, 0, 1_000_000),
  };
}

export function validateLog(input: unknown): LogEntry[] {
  if (!Array.isArray(input)) return [];
  return input
    .map(validateLogEntry)
    .filter((e): e is LogEntry => e !== null)
    .slice(-MAX_LOG_ENTRIES);
}

// ---------- timer presets ----------

/** Applies a preset's lengths. "custom" keeps the current lengths. */
export function applyPreset(timer: Settings['timer'], preset: TimerPreset): Settings['timer'] {
  return preset === 'custom' ? { ...timer, preset } : { ...timer, ...PRESETS[preset], preset };
}

/** Which preset the given lengths match, or "custom". */
export function detectPreset(
  timer: Pick<Settings['timer'], 'focusMin' | 'shortBreakMin' | 'longBreakMin'>,
): TimerPreset {
  for (const [name, p] of Object.entries(PRESETS) as [
    Exclude<TimerPreset, 'custom'>,
    Partial<Settings['timer']>,
  ][]) {
    if (
      p.focusMin === timer.focusMin &&
      p.shortBreakMin === timer.shortBreakMin &&
      p.longBreakMin === timer.longBreakMin
    ) {
      return name;
    }
  }
  return 'custom';
}
