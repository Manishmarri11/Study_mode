import { useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { useAppState } from '../../components/hooks';
import { useTheme } from '../../components/theme';
import { NotifyToggle } from '../../components/NotifyToggle';
import { CheckField, DomainListEditor, NumberField, SelectField } from '../../components/fields';
import { send, type AppState } from '../../lib/messaging';
import { originPattern } from '../../lib/blocking';
import {
  applyPreset,
  detectPreset,
  LIMITS,
  THEME_PRESETS,
  type Settings,
  type SoundId,
  type TimerPreset,
} from '../../lib/schema';
import { History } from './History';

type Patch = Record<string, unknown>;

const SOUND_OPTIONS = [
  { value: 'chime', label: 'Chime' },
  { value: 'bell', label: 'Bell' },
  { value: 'soft', label: 'Soft' },
  { value: 'none', label: 'No sound' },
] as const;

const THEME_LABELS: Record<(typeof THEME_PRESETS)[number], string> = {
  calm: 'Calm (indigo)',
  forest: 'Forest (green)',
  dusk: 'Dusk (warm)',
  paper: 'Paper (monochrome)',
};

export function OptionsApp() {
  const state = useAppState();
  useTheme(state?.settings.theme);
  if (!state) return <main className="options" aria-busy="true" />;
  return <Options state={state} />;
}

function Options({ state }: { state: AppState }) {
  const { settings: st, session } = state;
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const hard = session?.strictness === 'hard';
  const sessionMode = session?.ruleMode ?? st.blocking.ruleMode;

  const update = async (patch: Patch) => {
    setError(null);
    const res = await send({ type: 'settings/update', patch });
    if (!res.ok) setError(res.error);
  };

  const setTimer = (patch: Partial<Settings['timer']>) => {
    const next = { ...st.timer, ...patch };
    return update({ timer: { ...patch, preset: detectPreset(next) } });
  };

  /** Adding a blocked site also offers the friendlier block page for it (needs a click). */
  const changeBlocklist = async (next: string[], added?: string) => {
    if (added) {
      await browser.permissions.request({ origins: [originPattern(added)] }).catch(() => false);
    }
    await update({ blocking: { blocklist: next } });
  };

  const changeRuleMode = async (mode: Settings['blocking']['ruleMode']) => {
    if (mode === 'allowlist') {
      await browser.permissions.request({ origins: ['<all_urls>'] }).catch(() => false);
    }
    await update({ blocking: { ruleMode: mode } });
  };

  return (
    <main className="options">
      <header className="page-head">
        <h1>Focus Window settings</h1>
        <p className="muted">
          Changes save automatically. Everything stays in this browser; nothing is sent anywhere.
        </p>
      </header>

      {hard && (
        <p className="banner card" role="status">
          A hard session is running. Until it ends you can make blocking stricter, but not looser.
        </p>
      )}
      <div aria-live="polite">
        {error && (
          <p className="error banner card" role="alert">
            {error}
          </p>
        )}
        {notice && <p className="banner card">{notice}</p>}
      </div>

      {/* ---------------- Basic ---------------- */}
      <section className="card section" aria-labelledby="basic-h">
        <h2 id="basic-h">Basics</h2>

        <fieldset className="field">
          <legend>Timer</legend>
          {(
            [
              ['pomodoro', 'Pomodoro (25 min focus, 5 min break)'],
              ['deep-work', 'Deep work (50 min focus, 10 min break)'],
              ['custom', 'Custom'],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="check">
              <input
                type="radio"
                name="preset"
                checked={st.timer.preset === value}
                onChange={() => void update({ timer: applyPreset(st.timer, value as TimerPreset) })}
              />
              {label}
            </label>
          ))}
        </fieldset>
        <div className="grid2">
          <NumberField
            label="Focus length"
            suffix="min"
            value={st.timer.focusMin}
            min={LIMITS.minutes.min}
            max={LIMITS.minutes.max}
            onCommit={(v) => void setTimer({ focusMin: v })}
          />
          <NumberField
            label="Break length"
            suffix="min"
            value={st.timer.shortBreakMin}
            min={LIMITS.minutes.min}
            max={LIMITS.minutes.max}
            onCommit={(v) => void setTimer({ shortBreakMin: v })}
          />
        </div>

        <div className="grid2">
          <div className="field">
            <SelectField
              label="Alarm sound"
              value={st.alarm.sound}
              options={SOUND_OPTIONS}
              onChange={(v) => void update({ alarm: { sound: v } })}
            />
            <button
              type="button"
              className="btn"
              disabled={st.alarm.sound === 'none'}
              onClick={() => void send({ type: 'alarm/preview', sound: st.alarm.sound as SoundId })}
            >
              Play sound
            </button>
          </div>
          <div className="field">
            <label htmlFor="volume">Volume</label>
            <input
              id="volume"
              type="range"
              min={0}
              max={1}
              step={0.05}
              defaultValue={st.alarm.volume}
              key={st.alarm.volume}
              aria-valuetext={`${Math.round(st.alarm.volume * 100)}%`}
              onPointerUp={(e) => void update({ alarm: { volume: Number(e.currentTarget.value) } })}
              onKeyUp={(e) => void update({ alarm: { volume: Number(e.currentTarget.value) } })}
            />
          </div>
        </div>
        <NotifyToggle enabled={st.alarm.notify} />

        <DomainListEditor
          label="Blocked sites"
          hint="Blocked only inside the focus window, including subdomains."
          domains={st.blocking.blocklist}
          canRemove={!(hard && sessionMode === 'blocklist')}
          lockedReason={
            hard && sessionMode === 'blocklist'
              ? 'Sites can be removed after the hard session ends.'
              : undefined
          }
          onChange={changeBlocklist}
        />

        <div className="grid2">
          <SelectField
            label="Theme"
            value={st.theme.preset}
            options={THEME_PRESETS.map((t) => ({ value: t, label: THEME_LABELS[t] }))}
            onChange={(v) => void update({ theme: { preset: v } })}
          />
          <SelectField
            label="Appearance"
            value={st.theme.mode}
            options={[
              { value: 'system', label: 'Match system' },
              { value: 'light', label: 'Light' },
              { value: 'dark', label: 'Dark' },
            ]}
            onChange={(v) => void update({ theme: { mode: v } })}
          />
        </div>
      </section>

      {/* ---------------- Advanced ---------------- */}
      <details className="card section">
        <summary>
          <h2>Advanced</h2>
        </summary>

        <h3>Timer</h3>
        <div className="grid2">
          <NumberField
            label="Long break"
            suffix="min"
            value={st.timer.longBreakMin}
            min={LIMITS.minutes.min}
            max={LIMITS.minutes.max}
            onCommit={(v) => void setTimer({ longBreakMin: v })}
          />
          <NumberField
            label="Focus blocks before a long break"
            value={st.timer.sessionsBeforeLong}
            min={LIMITS.sessionsBeforeLong.min}
            max={LIMITS.sessionsBeforeLong.max}
            onCommit={(v) => void update({ timer: { sessionsBeforeLong: v } })}
          />
          <NumberField
            label='"+" button adds'
            suffix="min"
            value={st.timer.extendMin}
            min={1}
            max={60}
            onCommit={(v) => void update({ timer: { extendMin: v } })}
          />
        </div>
        <CheckField
          label="Start the next phase automatically (Pomodoro only)"
          checked={st.timer.autoStartNext}
          onChange={(v) => void update({ timer: { autoStartNext: v } })}
        />
        <CheckField
          label="Allow pausing"
          checked={st.timer.allowPause}
          onChange={(v) => void update({ timer: { allowPause: v } })}
        />
        <CheckField
          label="Allow skipping a phase"
          checked={st.timer.allowSkip}
          onChange={(v) => void update({ timer: { allowSkip: v } })}
        />
        <CheckField
          label="Allow adding time mid-phase"
          checked={st.timer.allowExtend}
          onChange={(v) => void update({ timer: { allowExtend: v } })}
        />

        <h3>Alarm</h3>
        <SelectField
          label="Warn before focus ends"
          value={String(st.alarm.warnBeforeMin ?? 'off')}
          options={[
            { value: 'off', label: 'Off' },
            { value: '1', label: '1 minute before' },
            { value: '2', label: '2 minutes before' },
            { value: '5', label: '5 minutes before' },
          ]}
          onChange={(v) =>
            void update({ alarm: { warnBeforeMin: v === 'off' ? null : Number(v) } })
          }
        />
        <CheckField
          label="Repeat the alarm until I respond (stops after 2 minutes)"
          checked={st.alarm.repeatUntilDismissed}
          onChange={(v) => void update({ alarm: { repeatUntilDismissed: v } })}
        />
        <CheckField
          label="Show the countdown on the toolbar icon"
          checked={st.alarm.badgeCountdown}
          onChange={(v) => void update({ alarm: { badgeCountdown: v } })}
        />

        <h3>Breaks</h3>
        <CheckField
          label="Keep blocking during breaks"
          checked={st.breaks.blockDuringBreak}
          disabled={hard && st.breaks.blockDuringBreak}
          onChange={(v) => void update({ breaks: { blockDuringBreak: v } })}
        />
        <CheckField
          label="Show break ideas (stretch, water, rest your eyes)"
          checked={st.breaks.suggestions}
          onChange={(v) => void update({ breaks: { suggestions: v } })}
        />

        <h3>Blocking</h3>
        <SelectField
          label="Blocking mode"
          value={st.blocking.ruleMode}
          options={[
            { value: 'blocklist', label: 'Block the sites on my list' },
            { value: 'allowlist', label: 'Allow only the sites on my list' },
          ]}
          hint="Applies to new sessions. You can also change it per session from the popup."
          onChange={(v) => void changeRuleMode(v)}
        />
        <DomainListEditor
          label="Allowed sites (allow-only mode)"
          domains={st.blocking.allowlist}
          canAdd={!(hard && sessionMode === 'allowlist')}
          lockedReason={
            hard && sessionMode === 'allowlist'
              ? 'Sites can be added after the hard session ends.'
              : undefined
          }
          onChange={(next) => void update({ blocking: { allowlist: next } })}
        />
        <SelectField
          label="Default strictness"
          value={st.blocking.strictness}
          options={[
            { value: 'soft', label: 'Soft: "continue anyway" after a short wait' },
            { value: 'hard', label: 'Hard: no way through until the session ends' },
          ]}
          onChange={(v) => void update({ blocking: { strictness: v } })}
        />
        <div className="grid2">
          <NumberField
            label='Wait before "continue anyway"'
            suffix="sec"
            value={st.blocking.softDelaySec}
            min={LIMITS.softDelaySec.min}
            max={LIMITS.softDelaySec.max}
            onCommit={(v) => void update({ blocking: { softDelaySec: v } })}
          />
          <NumberField
            label='"Continue anyway" unlocks a site for'
            suffix="min"
            value={st.blocking.unlockMin}
            min={LIMITS.unlockMin.min}
            max={LIMITS.unlockMin.max}
            onCommit={(v) => void update({ blocking: { unlockMin: v } })}
          />
        </div>
        <CheckField
          label="Pause the timer when I leave the focus window"
          hint="Leaving includes switching to another app. Time away is counted in your summary either way."
          checked={st.blocking.pauseWhenWindowLosesFocus}
          onChange={(v) => void update({ blocking: { pauseWhenWindowLosesFocus: v } })}
        />

        <h3>Background sound</h3>
        <CheckField
          label="Play background noise during sessions"
          hint="Generated in your browser. No streaming, no downloads."
          checked={st.music.source === 'ambient'}
          onChange={(v) => void update({ music: { source: v ? 'ambient' : 'off' } })}
        />
        <div className="grid2">
          <SelectField
            label="Noise"
            value={st.music.ambientType}
            disabled={st.music.source !== 'ambient'}
            options={[
              { value: 'brown', label: 'Brown (deep, like a waterfall)' },
              { value: 'pink', label: 'Pink (soft, like rain)' },
              { value: 'white', label: 'White (bright hiss)' },
            ]}
            onChange={(v) => void update({ music: { ambientType: v } })}
          />
          <div className="field">
            <label htmlFor="noise-volume">Noise volume</label>
            <input
              id="noise-volume"
              type="range"
              min={0.05}
              max={1}
              step={0.05}
              disabled={st.music.source !== 'ambient'}
              defaultValue={st.music.volume}
              key={st.music.volume}
              aria-valuetext={`${Math.round(st.music.volume * 100)}%`}
              onPointerUp={(e) => void update({ music: { volume: Number(e.currentTarget.value) } })}
              onKeyUp={(e) => void update({ music: { volume: Number(e.currentTarget.value) } })}
            />
          </div>
        </div>
        <CheckField
          label="Play during focus"
          disabled={st.music.source !== 'ambient'}
          checked={st.music.playDuring.focus}
          onChange={(v) => void update({ music: { playDuring: { focus: v } } })}
        />
        <CheckField
          label="Play during breaks"
          disabled={st.music.source !== 'ambient'}
          checked={st.music.playDuring.break}
          onChange={(v) => void update({ music: { playDuring: { break: v } } })}
        />
        <NumberField
          label="Fade in and out"
          suffix="sec"
          value={st.music.fadeSec}
          min={0}
          max={30}
          disabled={st.music.source !== 'ambient'}
          onCommit={(v) => void update({ music: { fadeSec: v } })}
        />

        <h3>Display</h3>
        <div className="field">
          <label htmlFor="scale">Text size</label>
          <input
            id="scale"
            type="range"
            min={LIMITS.textScale.min}
            max={LIMITS.textScale.max}
            step={0.1}
            defaultValue={st.theme.textScale}
            key={st.theme.textScale}
            aria-valuetext={`${Math.round(st.theme.textScale * 100)}%`}
            onPointerUp={(e) =>
              void update({ theme: { textScale: Number(e.currentTarget.value) } })
            }
            onKeyUp={(e) => void update({ theme: { textScale: Number(e.currentTarget.value) } })}
          />
        </div>
        <CheckField
          label="Minimal timer (only a small clock and Task finished)"
          checked={st.theme.minimal}
          onChange={(v) => void update({ theme: { minimal: v } })}
        />
      </details>

      <DataSection settings={st} hard={hard} onError={setError} onNotice={setNotice} />
      <History />
    </main>
  );
}

function DataSection(props: {
  settings: Settings;
  hard: boolean;
  onError: (e: string | null) => void;
  onNotice: (n: string | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);

  const exportSettings = () => {
    const blob = new Blob([JSON.stringify(props.settings, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `focus-window-settings-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const importSettings = async (file: File) => {
    props.onError(null);
    props.onNotice(null);
    let data: unknown;
    try {
      data = JSON.parse(await file.text());
    } catch {
      props.onError("That file isn't valid JSON.");
      return;
    }
    const res = await send({ type: 'settings/import', data });
    if (res.ok)
      props.onNotice('Settings imported. Anything missing or invalid was set to its default.');
    else
      props.onError(
        res.error === 'invalid-message' ? "That file isn't a settings file." : res.error,
      );
  };

  const reset = async () => {
    if (!window.confirm('Reset all settings to their defaults? Your history is kept.')) return;
    const res = await send({ type: 'settings/reset' });
    props.onNotice(res.ok ? 'Settings reset to defaults.' : null);
    if (!res.ok) props.onError(res.error);
  };

  return (
    <section className="card section" aria-labelledby="data-h">
      <h2 id="data-h">Your data</h2>
      <p className="muted">
        Settings sync through your Chrome profile. Session history stays on this device.
      </p>
      <div className="row">
        <button type="button" className="btn" onClick={exportSettings}>
          Export settings
        </button>
        <button type="button" className="btn" onClick={() => fileRef.current?.click()}>
          Import settings
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          hidden
          aria-label="Settings file to import"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importSettings(f);
            e.target.value = '';
          }}
        />
        <button type="button" className="btn" disabled={props.hard} onClick={() => void reset()}>
          Reset to defaults
        </button>
      </div>
    </section>
  );
}
