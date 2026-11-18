import { beforeEach, describe, expect, it } from 'vitest';
import { fakeBrowser } from 'wxt/testing/fake-browser';
import { browser } from 'wxt/browser';
import {
  appendLog,
  getActiveSession,
  getLog,
  getSettings,
  setActiveSession,
  setSettings,
  KEYS,
} from '../../lib/storage';
import { DEFAULT_SETTINGS, mergeSettings } from '../../lib/schema';

beforeEach(() => fakeBrowser.reset());

describe('settings storage', () => {
  it('returns defaults when nothing is stored', async () => {
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });

  it('round-trips and splits domain lists into their own sync keys', async () => {
    const s = mergeSettings(DEFAULT_SETTINGS, {
      timer: { focusMin: 42 },
      blocking: { blocklist: ['a.com'], allowlist: ['b.com'] },
    });
    await setSettings(s);
    const raw = await browser.storage.sync.get(null);
    expect(raw[KEYS.blocklist]).toEqual(['a.com']);
    expect((raw[KEYS.settings] as { blocking: object }).blocking).not.toHaveProperty('blocklist');
    expect(await getSettings()).toEqual(s);
  });

  it('survives corrupt stored settings', async () => {
    await browser.storage.sync.set({ [KEYS.settings]: 'garbage', [KEYS.blocklist]: 7 });
    expect(await getSettings()).toEqual(DEFAULT_SETTINGS);
  });
});

describe('active session storage', () => {
  it('returns null for missing or corrupt sessions', async () => {
    expect(await getActiveSession()).toBeNull();
    await browser.storage.local.set({ [KEYS.activeSession]: { id: 1 } });
    expect(await getActiveSession()).toBeNull();
  });

  it('clears with null', async () => {
    await browser.storage.local.set({
      [KEYS.activeSession]: { id: 's', windowId: 1, sessionTabId: 2, startedAt: 0 },
    });
    expect(await getActiveSession()).not.toBeNull();
    await setActiveSession(null);
    expect(await getActiveSession()).toBeNull();
  });
});

describe('log storage', () => {
  const entry = {
    id: 'e1',
    date: '2026-01-01T00:00:00.000Z',
    focusMinutes: 25,
    endedBy: 'timer' as const,
    focusLosses: 1,
  };

  it('appends and is idempotent per id', async () => {
    await appendLog(entry);
    await appendLog(entry);
    expect(await getLog()).toEqual([entry]);
  });
});
