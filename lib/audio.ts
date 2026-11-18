/**
 * Background-side wrapper around the offscreen audio document.
 * The document is created on demand and closed when playback ends (it reports
 * 'audio/idle'), when the alarm is dismissed, or when the session ends.
 */
import { browser } from 'wxt/browser';
import type { SoundId } from './schema';

const OFFSCREEN_PATH = '/offscreen.html';
let creating: Promise<void> | null = null;

async function hasOffscreen(): Promise<boolean> {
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
      justification: 'Play the focus timer alarm sound.',
    })
    .finally(() => {
      creating = null;
    });
  await creating;
}

export async function playSound(
  sound: SoundId | 'none',
  volume: number,
  repeat: boolean,
): Promise<void> {
  if (sound === 'none' || volume <= 0) return;
  await ensureOffscreen();
  await browser.runtime.sendMessage({
    target: 'offscreen',
    type: 'audio/play',
    sound,
    volume,
    repeat,
  });
}

export async function stopSound(): Promise<void> {
  if (!(await hasOffscreen())) return;
  await browser.runtime.sendMessage({ target: 'offscreen', type: 'audio/stop' }).catch(() => {});
  await closeOffscreen();
}

export async function closeOffscreen(): Promise<void> {
  if (await hasOffscreen()) await browser.offscreen.closeDocument().catch(() => {});
}
