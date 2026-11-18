import { useState } from 'react';
import { useAppState, useNow } from '../../components/hooks';
import { useTheme } from '../../components/theme';
import { send } from '../../lib/messaging';
import { formatClock, phaseElapsedMs, remainingMs } from '../../lib/timer-math';
import type { ActiveSession, EndMode, Settings } from '../../lib/schema';

export function PopupApp() {
  const state = useAppState();
  useTheme(state?.settings.theme);
  if (!state) return <main className="popup" aria-busy="true" />;
  return (
    <main className="popup">
      {state.session ? (
        <RunningView session={state.session} />
      ) : (
        <StartForm settings={state.settings} />
      )}
    </main>
  );
}

function StartForm({ settings }: { settings: Settings }) {
  const [endMode, setEndMode] = useState<EndMode>(settings.lastChoice.endMode);
  const [customMin, setCustomMin] = useState(settings.lastChoice.customMin);
  const [task, setTask] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await send({
      type: 'session/start',
      overrides: { endMode, task, ...(endMode === 'custom' ? { customMin } : {}) },
    });
    setBusy(false);
    if (res.ok) window.close();
    else if (res.error !== 'already-active') setError(res.error);
  };

  const t = settings.timer;
  return (
    <form onSubmit={start}>
      <h1 className="title">Focus Window</h1>
      <div className="field">
        <label htmlFor="task">What are you working on? (optional)</label>
        <input
          id="task"
          type="text"
          value={task}
          maxLength={200}
          placeholder="e.g. Chapter 4 problems"
          onChange={(e) => setTask(e.target.value)}
        />
      </div>

      <fieldset className="field lengths">
        <legend>Length</legend>
        <label className="check">
          <input
            type="radio"
            name="len"
            checked={endMode === 'pomodoro'}
            onChange={() => setEndMode('pomodoro')}
          />
          Pomodoro ({t.focusMin} / {t.shortBreakMin} min)
        </label>
        <label className="check">
          <input
            type="radio"
            name="len"
            checked={endMode === 'custom'}
            onChange={() => setEndMode('custom')}
          />
          Custom
          <input
            type="number"
            className="mins"
            aria-label="Custom length in minutes"
            min={1}
            max={600}
            value={customMin}
            onFocus={() => setEndMode('custom')}
            onChange={(e) => setCustomMin(Math.max(1, Math.min(600, Number(e.target.value) || 1)))}
          />
          min
        </label>
        <label className="check">
          <input
            type="radio"
            name="len"
            checked={endMode === 'untilFinished'}
            onChange={() => setEndMode('untilFinished')}
          />
          Until I finish
        </label>
      </fieldset>

      <button type="submit" className="btn btn-primary btn-big" disabled={busy}>
        Start
      </button>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}

function RunningView({ session: s }: { session: ActiveSession }) {
  const now = useNow();
  const rem = remainingMs(s, now);
  const clock = formatClock(rem ?? phaseElapsedMs(s, now));
  return (
    <div className="running">
      <h1 className="title">Session in progress</h1>
      {s.task && <p className="task">{s.task}</p>}
      <p className="clock" role="timer">
        {s.awaitingChoice ? "Time's up" : clock}
      </p>
      <button
        type="button"
        className="btn btn-primary btn-big"
        onClick={() => void send({ type: 'session/focus-window' }).then(() => window.close())}
      >
        Go to session window
      </button>
      <button type="button" className="btn" onClick={() => void send({ type: 'session/finish' })}>
        Task finished
      </button>
    </div>
  );
}
