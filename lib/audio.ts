/**
 * Background-side wrapper around the offscreen audio document.
 * The document is created on demand. It plays the alarm and ambient noise independently, and
 * reports 'audio/idle' when neither is playing; the background then closes it.
 */
import { browser } from 'wxt/browser';
import type { SoundId } from './schema';
import type { NoiseKind } from './sounds';

const OFFSCREEN_PATH = '/offscreen.html';
let creating: Promise<void> | null = null;

export async function hasOffscreen(): Promise<boolean> {
  const contexts = await browser.runtime.getContexts({
    contextTypes: [browser.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [browser.runtime.getURL(OFFSCREEN_PATH)],
  });
  return contexts.length > 0;
}

async function ensureOffscreen(): Promise<void> {
  if (await hasOffscreen()) return;
  // Only one offscreen document may exist; guard concurrent creation.
  creating ??= browser.offscreen
    .createDocument({
      url: OFFSCREEN_PATH,
      reasons: [browser.offscreen.Reason.AUDIO_PLAYBACK],
      justification: 'Play the focus timer alarm and optional background noise.',
    })
    .finally(() => {
      creating = null;
    });
  await creating;
}

function post(msg: Record<string, unknown>): Promise<unknown> {
  return browser.runtime.sendMessage({ target: 'offscreen', ...msg });
}

export async function playSound(
  sound: SoundId | 'none',
  volume: number,
  repeat: boolean,
): Promise<void> {
  if (sound === 'none' || volume <= 0) return;
  await ensureOffscreen();
  await post({ type: 'audio/play', sound, volume, repeat });
}

/** Stops the alarm only. Ambient noise keeps playing; the document reports idle if empty. */
export async function stopSound(): Promise<void> {
  if (await hasOffscreen()) await post({ type: 'audio/stop' }).catch(() => {});
}

export async function startAmbient(
  kind: NoiseKind,
  volume: number,
  fadeSec: number,
): Promise<void> {
  await ensureOffscreen();
  await post({ type: 'ambient/start', kind, volume, fadeSec });
}

export async function stopAmbient(fadeSec: number): Promise<void> {
  if (await hasOffscreen()) await post({ type: 'ambient/stop', fadeSec }).catch(() => {});
}

/** Stops everything immediately and closes the document (session ended). */
export async function closeOffscreen(): Promise<void> {
  if (await hasOffscreen()) await browser.offscreen.closeDocument().catch(() => {});
}
