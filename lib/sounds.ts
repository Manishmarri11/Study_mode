/**
 * Alarm sounds, synthesized with Web Audio in the offscreen document.
 * No bundled audio files, so there is nothing to license (see LICENSES.md).
 * Pure data: the offscreen player turns notes into oscillators.
 */
import type { SoundId } from './schema';

export type Note = {
  freq: number; // Hz
  start: number; // seconds from sound start
  dur: number; // seconds until the note has faded out
  gain: number; // 0..1, relative to the master volume
  wave: 'sine' | 'triangle';
};

export const SOUNDS: Record<SoundId, Note[]> = {
  // Three rising bell-like notes.
  chime: [
    { freq: 880, start: 0, dur: 1.2, gain: 0.5, wave: 'sine' },
    { freq: 1318.5, start: 0.18, dur: 1.2, gain: 0.45, wave: 'sine' },
    { freq: 1760, start: 0.36, dur: 1.6, gain: 0.4, wave: 'sine' },
  ],
  // A single struck bell: fundamental plus soft overtones.
  bell: [
    { freq: 523.25, start: 0, dur: 2.4, gain: 0.55, wave: 'sine' },
    { freq: 1046.5, start: 0, dur: 1.6, gain: 0.25, wave: 'sine' },
    { freq: 1567.98, start: 0, dur: 1.0, gain: 0.12, wave: 'sine' },
  ],
  // Two gentle notes; also used for the "almost done" warning.
  soft: [
    { freq: 659.25, start: 0, dur: 0.7, gain: 0.4, wave: 'triangle' },
    { freq: 880, start: 0.28, dur: 0.9, gain: 0.35, wave: 'triangle' },
  ],
};

/** Seconds until the last note has faded out. */
export function soundLength(notes: Note[]): number {
  return notes.reduce((max, n) => Math.max(max, n.start + n.dur), 0);
}

/** Gap between repeats when "repeat until dismissed" is on. */
export const REPEAT_GAP_SEC = 1.5;

/** Safety cap so a forgotten alarm doesn't ring forever. */
export const MAX_RING_MS = 2 * 60_000;
