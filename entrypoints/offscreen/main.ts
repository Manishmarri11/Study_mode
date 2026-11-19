/**
 * Offscreen document: the only place audio plays (MV3 service workers have no audio).
 * Created on demand by lib/audio.ts. Two independent players:
 *   - alarm: short synthesized notes, optionally repeating until dismissed
 *   - ambient: looping generated white/pink/brown noise with fades
 * When neither is playing, it reports 'audio/idle' and the background closes it.
 */
import { browser } from 'wxt/browser';
import { isObj, SOUND_IDS, type SoundId } from '../../lib/schema';
import {
  fillNoise,
  MAX_RING_MS,
  NOISE_LOOP_SEC,
  REPEAT_GAP_SEC,
  SOUNDS,
  soundLength,
  type NoiseKind,
  type Note,
} from '../../lib/sounds';

const clamp01 = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;

// ---------------- alarm ----------------

let alarmCtx: AudioContext | null = null;
let alarmActive = false;
let repeatTimer: ReturnType<typeof setInterval> | null = null;
let doneTimer: ReturnType<typeof setTimeout> | null = null;

function playNotes(ctx: AudioContext, out: AudioNode, notes: Note[]): void {
  const t0 = ctx.currentTime + 0.05;
  for (const n of notes) {
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    osc.type = n.wave;
    osc.frequency.value = n.freq;
    const start = t0 + n.start;
    // Quick attack, exponential decay: a soft struck sound with no clicks.
    env.gain.setValueAtTime(0.0001, start);
    env.gain.exponentialRampToValueAtTime(n.gain, start + 0.015);
    env.gain.exponentialRampToValueAtTime(0.0001, start + n.dur);
    osc.connect(env).connect(out);
    osc.start(start);
    osc.stop(start + n.dur + 0.05);
  }
}

function stopAlarm(): void {
  if (repeatTimer) clearInterval(repeatTimer);
  if (doneTimer) clearTimeout(doneTimer);
  repeatTimer = doneTimer = null;
  if (alarmCtx) void alarmCtx.close();
  alarmCtx = null;
  alarmActive = false;
}

function playAlarm(sound: SoundId, volume: number, repeat: boolean): void {
  stopAlarm();
  const ctx = new AudioContext();
  const master = ctx.createGain();
  master.gain.value = volume;
  master.connect(ctx.destination);
  alarmCtx = ctx;
  alarmActive = true;

  const notes = SOUNDS[sound];
  const lenMs = soundLength(notes) * 1000;
  playNotes(ctx, master, notes);
  if (repeat) {
    repeatTimer = setInterval(() => playNotes(ctx, master, notes), lenMs + REPEAT_GAP_SEC * 1000);
  }
  doneTimer = setTimeout(
    () => {
      stopAlarm();
      reportIfIdle();
    },
    repeat ? MAX_RING_MS : lenMs + 300,
  );
}

// ---------------- ambient ----------------

let ambientCtx: AudioContext | null = null;
let ambientGain: GainNode | null = null;
let ambientKind: NoiseKind | null = null;
let ambientStopTimer: ReturnType<typeof setTimeout> | null = null;

function startAmbient(kind: NoiseKind, volume: number, fadeSec: number): void {
  if (ambientStopTimer) clearTimeout(ambientStopTimer);
  ambientStopTimer = null;

  if (ambientCtx && ambientGain && ambientKind === kind) {
    // Same noise already playing: just move to the new volume.
    const now = ambientCtx.currentTime;
    ambientGain.gain.cancelScheduledValues(now);
    ambientGain.gain.setValueAtTime(ambientGain.gain.value, now);
    ambientGain.gain.linearRampToValueAtTime(volume, now + Math.max(0.05, fadeSec));
    return;
  }
  teardownAmbient();

  const ctx = new AudioContext();
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * NOISE_LOOP_SEC), ctx.sampleRate);
  fillNoise(kind, buffer.getChannelData(0));
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.loop = true;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, ctx.currentTime);
  gain.gain.linearRampToValueAtTime(volume, ctx.currentTime + Math.max(0.05, fadeSec));
  src.connect(gain).connect(ctx.destination);
  src.start();
  ambientCtx = ctx;
  ambientGain = gain;
  ambientKind = kind;
}

function stopAmbient(fadeSec: number): void {
  if (!ambientCtx || !ambientGain) return;
  const now = ambientCtx.currentTime;
  const fade = Math.max(0.05, fadeSec);
  ambientGain.gain.cancelScheduledValues(now);
  ambientGain.gain.setValueAtTime(ambientGain.gain.value, now);
  ambientGain.gain.linearRampToValueAtTime(0, now + fade);
  if (ambientStopTimer) clearTimeout(ambientStopTimer);
  ambientStopTimer = setTimeout(
    () => {
      teardownAmbient();
      reportIfIdle();
    },
    fade * 1000 + 50,
  );
}

function teardownAmbient(): void {
  if (ambientStopTimer) clearTimeout(ambientStopTimer);
  ambientStopTimer = null;
  if (ambientCtx) void ambientCtx.close();
  ambientCtx = ambientGain = null;
  ambientKind = null;
}

// ---------------- lifecycle ----------------

function reportIfIdle(): void {
  if (!alarmActive && !ambientCtx) void browser.runtime.sendMessage({ type: 'audio/idle' });
}

browser.runtime.onMessage.addListener((msg: unknown) => {
  if (!isObj(msg) || msg.target !== 'offscreen') return;
  switch (msg.type) {
    case 'audio/play': {
      const sound = SOUND_IDS.find((s) => s === msg.sound);
      if (sound) playAlarm(sound, clamp01(msg.volume, 0.6), msg.repeat === true);
      break;
    }
    case 'audio/stop':
      stopAlarm();
      reportIfIdle();
      break;
    case 'ambient/start': {
      const kind = (['white', 'pink', 'brown'] as const).find((k) => k === msg.kind);
      const fade = typeof msg.fadeSec === 'number' ? Math.min(30, Math.max(0, msg.fadeSec)) : 3;
      if (kind) startAmbient(kind, clamp01(msg.volume, 0.3), fade);
      break;
    }
    case 'ambient/stop': {
      const fade = typeof msg.fadeSec === 'number' ? Math.min(30, Math.max(0, msg.fadeSec)) : 3;
      stopAmbient(fade);
      break;
    }
  }
});
