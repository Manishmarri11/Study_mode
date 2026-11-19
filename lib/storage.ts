/**
 * Typed storage access. Settings live in chrome.storage.sync; session state and log in local.
 *
 * chrome.storage.sync caps each item at 8 KB, so the domain lists are stored under their own
 * keys instead of inside the settings object.
 */
import { browser } from 'wxt/browser';
import {
  migrateSettings,
  validateActiveSession,
  validateLog,
  validateLogEntry,
  MAX_LOG_ENTRIES,
  type ActiveSession,
  type LogEntry,
  type Settings,
} from './schema';

export const KEYS = {
  settings: 'settings',
  blocklist: 'blocklist',
  allowlist: 'allowlist',
  activeSession: 'activeSession',
  log: 'log',
  lastSummary: 'lastSummary',
} as const;

export type SessionSummary = { sessionId: string; entry: LogEntry };

// ---------- settings (sync) ----------

export async function getSettings(): Promise<Settings> {
  const data = await browser.storage.sync.get([KEYS.settings, KEYS.blocklist, KEYS.allowlist]);
  return settingsFromStorage(data);
}

/** Rebuilds Settings from the split sync keys. Exported for onChanged listeners. */
export function settingsFromStorage(data: Record<string, unknown>): Settings {
  const base = data[KEYS.settings];
  const raw = typeof base === 'object' && base !== null ? { ...base } : {};
  const blocking = (raw as { blocking?: Record<string, unknown> }).blocking ?? {};
  const merged = {
    ...raw,
    blocking: {
      ...blocking,
      ...(data[KEYS.blocklist] !== undefined ? { blocklist: data[KEYS.blocklist] } : {}),
      ...(data[KEYS.allowlist] !== undefined ? { allowlist: data[KEYS.allowlist] } : {}),
    },
  };
  return migrateSettings(merged);
}

export async function setSettings(settings: Settings): Promise<void> {
  const { blocklist, allowlist, ...blockingRest } = settings.blocking;
  await browser.storage.sync.set({
    [KEYS.settings]: { ...settings, blocking: blockingRest },
    [KEYS.blocklist]: blocklist,
    [KEYS.allowlist]: allowlist,
  });
}

export async function resetSettings(): Promise<void> {
  await browser.storage.sync.remove([KEYS.settings, KEYS.blocklist, KEYS.allowlist]);
}

// ---------- active session (local) ----------

export async function getActiveSession(): Promise<ActiveSession | null> {
  const data = await browser.storage.local.get(KEYS.activeSession);
  return validateActiveSession(data[KEYS.activeSession]);
}

export async function setActiveSession(session: ActiveSession | null): Promise<void> {
  if (session === null) await browser.storage.local.remove(KEYS.activeSession);
  else await browser.storage.local.set({ [KEYS.activeSession]: session });
}

// ---------- log (local) ----------

export async function getLog(): Promise<LogEntry[]> {
  const data = await browser.storage.local.get(KEYS.log);
  return validateLog(data[KEYS.log]);
}

export async function appendLog(entry: LogEntry): Promise<void> {
  const valid = validateLogEntry(entry);
  if (!valid) return;
  const log = await getLog();
  if (log.some((e) => e.id === valid.id)) return; // idempotent: recovery may finalize twice
  await browser.storage.local.set({ [KEYS.log]: [...log, valid].slice(-MAX_LOG_ENTRIES) });
}

export async function clearLog(): Promise<void> {
  await browser.storage.local.remove(KEYS.log);
}

// ---------- end-of-session summary (local) ----------

export async function getLastSummary(): Promise<SessionSummary | null> {
  const data = await browser.storage.local.get(KEYS.lastSummary);
  const raw = data[KEYS.lastSummary] as Partial<SessionSummary> | undefined;
  const entry = validateLogEntry(raw?.entry);
  return raw && typeof raw.sessionId === 'string' && entry
    ? { sessionId: raw.sessionId, entry }
    : null;
}

export async function setLastSummary(summary: SessionSummary): Promise<void> {
  await browser.storage.local.set({ [KEYS.lastSummary]: summary });
}

// ---------- alarm ringing flag (session storage: survives worker restarts, not browser restarts) ----------

const RINGING_KEY = 'ringing';

export async function getRinging(): Promise<boolean> {
  const data = await browser.storage.session.get(RINGING_KEY);
  return data[RINGING_KEY] === true;
}

export async function setRinging(ringing: boolean): Promise<void> {
  if (ringing) await browser.storage.session.set({ [RINGING_KEY]: true });
  else await browser.storage.session.remove(RINGING_KEY);
}

// ---------- ambient playback state (session storage) ----------

const AMBIENT_KEY = 'ambient';

/** "kind|volume" of the noise currently playing, or null. */
export async function getAmbientState(): Promise<string | null> {
  const data = await browser.storage.session.get(AMBIENT_KEY);
  return typeof data[AMBIENT_KEY] === 'string' ? (data[AMBIENT_KEY] as string) : null;
}

export async function setAmbientState(state: string | null): Promise<void> {
  if (state) await browser.storage.session.set({ [AMBIENT_KEY]: state });
  else await browser.storage.session.remove(AMBIENT_KEY);
}
