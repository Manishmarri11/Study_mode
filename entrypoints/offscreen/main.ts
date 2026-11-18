/**
 * Offscreen document: the only place audio plays (MV3 service workers have no audio).
 * Created on demand by lib/audio.ts and closed when idle.
 * Ambient noise (stretch milestone) will add a second player here.
 */
import { browser } from 'wxt/browser';
import { isObj, SOUND_IDS, type SoundId } from '../../lib/schema';
import { MAX_RING_MS, REPEAT_GAP_SEC, SOUNDS, soundLength, type Note } from '../../lib/sounds';

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let repeatTimer: ReturnType<typeof setInterval> | null = null;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
let capTimer: ReturnType<typeof setTimeout> | null = null;

function audio(): { ctx: AudioContext; master: GainNode } {
  if (!ctx || !master) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.connect(ctx.destination);
  }
  return { ctx, master };
}

function playNotes(notes: Note[]): void {
  const { ctx: c, master: out } = audio();
  const t0 = c.currentTime + 0.05;
  for (const n of notes) {
    const osc = c.createOscillator();
    const env = c.createGain();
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

function clearTimers(): void {
  for (const t of [repeatTimer, capTimer]) if (t) clearInterval(t);
  if (idleTimer) clearTimeout(idleTimer);
  repeatTimer = capTimer = idleTimer = null;
}

function stop(): void {
  clearTimers();
  if (ctx) void ctx.close();
  ctx = master = null;
}

function reportIdleAfter(ms: number): void {
  idleTimer = setTimeout(() => {
    stop();
    void browser.runtime.sendMessage({ type: 'audio/idle' });
  }, ms);
}

function play(sound: SoundId, volume: number, repeat: boolean): void {
  stop();
  const notes = SOUNDS[sound];
  const lenMs = soundLength(notes) * 1000;
  audio().master.gain.value = Math.max(0, Math.min(1, volume));
  playNotes(notes);
  if (repeat) {
    repeatTimer = setInterval(() => playNotes(notes), lenMs + REPEAT_GAP_SEC * 1000);
    capTimer = setTimeout(() => reportIdleAfter(0), MAX_RING_MS);
  } else {
    reportIdleAfter(lenMs + 300);
  }
}

browser.runtime.onMessage.addListener((msg: unknown) => {
  if (!isObj(msg) || msg.target !== 'offscreen') return;
  if (msg.type === 'audio/play') {
    const sound = SOUND_IDS.find((s) => s === msg.sound);
    const volume = typeof msg.volume === 'number' ? msg.volume : 0.6;
    if (sound) play(sound, volume, msg.repeat === true);
  } else if (msg.type === 'audio/stop') {
    stop();
  }
});
