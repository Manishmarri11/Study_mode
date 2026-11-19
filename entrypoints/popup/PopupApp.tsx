import { useEffect, useId, useState } from 'react';
import { browser } from 'wxt/browser';
import { useAppState, useNow } from '../../components/hooks';
import { useTheme } from '../../components/theme';
import { send } from '../../lib/messaging';
import { formatClock, phaseElapsedMs, remainingMs } from '../../lib/timer-math';
import { localProvider } from '../../lib/providers/local';
import type { TaskSuggestion } from '../../lib/providers/types';
import type { ActiveSession, EndMode, RuleMode, Settings, Strictness } from '../../lib/schema';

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
      <nav className="links" aria-label="More">
        <button type="button" className="btn-link" onClick={() => openOptions()}>
          Settings
        </button>
        <button type="button" className="btn-link" onClick={() => openOptions('history')}>
          History
        </button>
      </nav>
    </main>
  );
}

function openOptions(hash?: string) {
  if (!hash) void browser.runtime.openOptionsPage();
  else void browser.tabs.create({ url: browser.runtime.getURL(`/options.html#${hash}`) });
  window.close();
}

function useRecentTasks(): TaskSuggestion[] {
  const [tasks, setTasks] = useState<TaskSuggestion[]>([]);
  useEffect(() => {
    let alive = true;
    void localProvider.listTasks(8).then((t) => alive && setTasks(t));
    return () => {
      alive = false;
    };
  }, []);
  return tasks;
}

function StartForm({ settings }: { settings: Settings }) {
  const [endMode, setEndMode] = useState<EndMode>(settings.lastChoice.endMode);
  const [customMin, setCustomMin] = useState(settings.lastChoice.customMin);
  const [task, setTask] = useState('');
  // Per-session overrides: never written back to saved settings.
  const [strictness, setStrictness] = useState<Strictness>(settings.blocking.strictness);
  const [ruleMode, setRuleMode] = useState<RuleMode>(settings.blocking.ruleMode);
  const [workspace, setWorkspace] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const recent = useRecentTasks();
  const listId = useId();

  const start = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const res = await send({
      type: 'session/start',
      overrides: {
        endMode,
        task,
        strictness,
        ruleMode,
        workspaceUrls: workspace.split(/\s+/).filter(Boolean),
        ...(endMode === 'custom' ? { customMin } : {}),
      },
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
          list={recent.length ? listId : undefined}
          autoComplete="off"
          onChange={(e) => setTask(e.target.value)}
        />
        {recent.length > 0 && (
          <datalist id={listId}>
            {recent.map((r) => (
              <option key={r.id} value={r.title} />
            ))}
          </datalist>
        )}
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
          {t.preset === 'deep-work' ? 'Deep work' : 'Pomodoro'} ({t.focusMin} / {t.shortBreakMin}{' '}
          min)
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

      <details className="overrides">
        <summary>This session</summary>
        <fieldset className="field">
          <legend>Blocked sites</legend>
          <label className="check">
            <input
              type="radio"
              name="strict"
              checked={strictness === 'soft'}
              onChange={() => setStrictness('soft')}
            />
            Soft (can continue after a short wait)
          </label>
          <label className="check">
            <input
              type="radio"
              name="strict"
              checked={strictness === 'hard'}
              onChange={() => setStrictness('hard')}
            />
            Hard (no way through)
          </label>
        </fieldset>
        <fieldset className="field">
          <legend>Mode</legend>
          <label className="check">
            <input
              type="radio"
              name="mode"
              checked={ruleMode === 'blocklist'}
              onChange={() => setRuleMode('blocklist')}
            />
            Block my list ({settings.blocking.blocklist.length} sites)
          </label>
          <label className="check">
            <input
              type="radio"
              name="mode"
              checked={ruleMode === 'allowlist'}
              onChange={() => setRuleMode('allowlist')}
            />
            Allow only my list ({settings.blocking.allowlist.length} sites)
          </label>
        </fieldset>
        <div className="field">
          <label htmlFor="ws">Open these tabs too (optional)</label>
          <textarea
            id="ws"
            rows={2}
            value={workspace}
            placeholder="docs.google.com  wikipedia.org"
            onChange={(e) => setWorkspace(e.target.value)}
          />
          <p className="hint">Separate with spaces or new lines. Up to 10.</p>
        </div>
        <p className="hint">These choices apply to this session only.</p>
      </details>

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
        {s.awaitingChoice ? "Time's up" : s.pausedAt !== null ? `${clock} (paused)` : clock}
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
