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

// ---------- ambient noise ----------

export type NoiseKind = 'white' | 'pink' | 'brown';

/** Length of the looped noise buffer. Long enough that the loop point isn't noticeable. */
export const NOISE_LOOP_SEC = 6;

/**
 * Fills `out` with noise in roughly [-1, 1]. Pure apart from `random` (injectable for tests).
 * - white: flat spectrum (hiss)
 * - pink: -3 dB/octave (Paul Kellet's filter), softer, like rain
 * - brown: -6 dB/octave (leaky integrated white noise), deep, like a waterfall
 */
export function fillNoise(
  kind: NoiseKind,
  out: Float32Array,
  random: () => number = Math.random,
): void {
  let b0 = 0,
    b1 = 0,
    b2 = 0,
    b3 = 0,
    b4 = 0,
    b5 = 0,
    b6 = 0;
  let last = 0;
  for (let i = 0; i < out.length; i++) {
    const white = random() * 2 - 1;
    if (kind === 'white') {
      out[i] = white * 0.5;
    } else if (kind === 'pink') {
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      b3 = 0.8665 * b3 + white * 0.3104856;
      b4 = 0.55 * b4 + white * 0.5329522;
      b5 = -0.7616 * b5 - white * 0.016898;
      out[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.11;
      b6 = white * 0.115926;
    } else {
      last = (last + 0.02 * white) / 1.02;
      out[i] = last * 3.5;
    }
  }
}
