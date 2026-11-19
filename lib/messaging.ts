/**
 * Typed message protocol between UI pages and the background service worker.
 * UI pages send requests; only the background mutates session state.
 * State changes reach the UI through chrome.storage.onChanged (see components/useAppState).
 */
import { browser } from 'wxt/browser';
import {
  isObj,
  normalizeDomain,
  LIMITS,
  SOUND_IDS,
  type SoundId,
  type ActiveSession,
  type EndMode,
  type RuleMode,
  type Settings,
  type Strictness,
} from './schema';
import type { SessionSummary } from './storage';
import type { HostAccess } from './blocking';

export type StartOverrides = {
  task?: string;
  endMode: EndMode;
  customMin?: number;
  strictness?: Strictness;
  ruleMode?: RuleMode;
  workspaceUrls?: string[];
};

export type Request =
  | { type: 'session/start'; overrides: StartOverrides }
  | { type: 'session/pause' }
  | { type: 'session/resume' }
  | { type: 'session/skip' }
  | { type: 'session/extend' }
  | { type: 'session/take-break' }
  | { type: 'session/start-focus' }
  | { type: 'session/finish' }
  | { type: 'session/focus-window' }
  | { type: 'session/get-state' }
  | { type: 'settings/update'; patch: unknown }
  | { type: 'settings/reset' }
  /** Replaces all settings with an imported (validated, migrated) object. */
  | { type: 'settings/import'; data: unknown }
  | { type: 'alarm/preview'; sound: SoundId }
  | { type: 'log/clear' }
  | { type: 'blocklist/unlock-domain'; domain: string }
  | { type: 'alarm/dismiss' }
  /** From the offscreen document: playback finished. */
  | { type: 'audio/idle' };

export type AppState = {
  session: ActiveSession | null;
  settings: Settings;
  summary: SessionSummary | null;
  /** Host permissions currently granted, so UI can request missing ones on a user gesture. */
  access: HostAccess;
  /** The end-of-phase alarm is repeating until dismissed. */
  ringing: boolean;
};

export type Response =
  { ok: true; state: AppState } | { ok: false; error: string; state?: AppState };

const SIMPLE_TYPES = new Set<Request['type']>([
  'session/pause',
  'session/resume',
  'session/skip',
  'session/extend',
  'session/take-break',
  'session/start-focus',
  'session/finish',
  'session/focus-window',
  'session/get-state',
  'settings/reset',
  'alarm/dismiss',
  'audio/idle',
  'log/clear',
]);

const MAX_WORKSPACE_TABS = 10;

/** Accepts only http(s) URLs for workspace tabs. */
export function sanitizeWorkspaceUrl(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  try {
    const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function parseOverrides(raw: unknown): StartOverrides | null {
  if (!isObj(raw)) return null;
  const endModes: EndMode[] = ['pomodoro', 'custom', 'untilFinished'];
  if (!endModes.includes(raw.endMode as EndMode)) return null;
  const o: StartOverrides = { endMode: raw.endMode as EndMode };
  if (typeof raw.task === 'string' && raw.task.trim()) {
    o.task = raw.task.trim().slice(0, LIMITS.maxTaskLength);
  }
  if (o.endMode === 'custom') {
    const m = raw.customMin;
    if (typeof m !== 'number' || !Number.isInteger(m)) return null;
    if (m < LIMITS.minutes.min || m > LIMITS.minutes.max) return null;
    o.customMin = m;
  }
  if (raw.strictness === 'soft' || raw.strictness === 'hard') o.strictness = raw.strictness;
  if (raw.ruleMode === 'blocklist' || raw.ruleMode === 'allowlist') o.ruleMode = raw.ruleMode;
  if (Array.isArray(raw.workspaceUrls)) {
    o.workspaceUrls = raw.workspaceUrls
      .filter((u): u is string => typeof u === 'string')
      .map(sanitizeWorkspaceUrl)
      .filter((u): u is string => u !== null)
      .slice(0, MAX_WORKSPACE_TABS);
  }
  return o;
}

/** Validates an incoming message. Returns null for anything malformed. */
export function parseRequest(raw: unknown): Request | null {
  if (!isObj(raw) || typeof raw.type !== 'string') return null;
  const type = raw.type as Request['type'];
  if (SIMPLE_TYPES.has(type)) return { type } as Request;
  switch (type) {
    case 'session/start': {
      const overrides = parseOverrides(raw.overrides);
      return overrides ? { type, overrides } : null;
    }
    case 'settings/update':
      return isObj(raw.patch) ? { type, patch: raw.patch } : null;
    case 'settings/import':
      return isObj(raw.data) ? { type, data: raw.data } : null;
    case 'alarm/preview': {
      const sound = SOUND_IDS.find((x) => x === raw.sound);
      return sound ? { type, sound } : null;
    }
    case 'blocklist/unlock-domain': {
      const domain = typeof raw.domain === 'string' ? normalizeDomain(raw.domain) : null;
      return domain ? { type, domain } : null;
    }
    default:
      return null;
  }
}

/** UI-side helper. */
export async function send(req: Request): Promise<Response> {
  try {
    const res = (await browser.runtime.sendMessage(req)) as Response | undefined;
    return res ?? { ok: false, error: 'No response from background' };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
