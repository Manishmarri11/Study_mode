import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { send } from '../../lib/messaging';
import { getLog } from '../../lib/storage';
import { formatMinutes, summarizeLog } from '../../lib/stats';
import type { LogEntry } from '../../lib/schema';

const ENDED: Record<LogEntry['endedBy'], string> = {
  timer: 'Timer',
  finished: 'Task finished',
  windowClosed: 'Ended early',
};

/** Read-only view of the local session log (UI may read storage; it never writes it). */
function useLog(): LogEntry[] | null {
  const [log, setLog] = useState<LogEntry[] | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () => void getLog().then((l) => alive && setLog(l));
    load();
    const onChanged = (changes: Record<string, unknown>, area: string) => {
      if (area === 'local' && 'log' in changes) load();
    };
    browser.storage.onChanged.addListener(onChanged);
    return () => {
      alive = false;
      browser.storage.onChanged.removeListener(onChanged);
    };
  }, []);
  return log;
}

export function History() {
  const log = useLog();
  const [now] = useState(() => Date.now());
  if (!log) return null;
  const stats = summarizeLog(log, now);
  const max = Math.max(1, ...stats.last7.map((d) => d.minutes));
  const recent = [...log].reverse().slice(0, 50);

  const clear = async () => {
    if (!window.confirm('Delete all session history on this device? This cannot be undone.'))
      return;
    await send({ type: 'log/clear' });
  };

  return (
    <section className="card section" id="history" aria-labelledby="history-h">
      <h2 id="history-h">History</h2>
      <dl className="stat-row">
        <div>
          <dt>Today</dt>
          <dd>{formatMinutes(stats.todayMinutes)}</dd>
        </div>
        <div>
          <dt>Last 7 days</dt>
          <dd>{formatMinutes(stats.weekMinutes)}</dd>
        </div>
        <div>
          <dt>Streak</dt>
          <dd>
            {stats.streakDays} {stats.streakDays === 1 ? 'day' : 'days'}
          </dd>
        </div>
        <div>
          <dt>Sessions</dt>
          <dd>{stats.totalSessions}</dd>
        </div>
      </dl>

      <table className="week">
        <caption className="sr-only">Focus minutes per day, last 7 days</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Day</th>
            <th scope="col">Focus time</th>
          </tr>
        </thead>
        <tbody>
          {stats.last7.map((d) => (
            <tr key={d.key}>
              <th scope="row">{d.date.toLocaleDateString(undefined, { weekday: 'short' })}</th>
              <td>
                {d.minutes > 0 && (
                  <span className="bar" style={{ width: `${(d.minutes / max) * 100}%` }} />
                )}
                <span className="bar-label">{d.minutes ? formatMinutes(d.minutes) : '–'}</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {recent.length === 0 ? (
        <p className="muted">No sessions yet. Start one from the toolbar icon.</p>
      ) : (
        <table className="log">
          <caption className="sr-only">Recent sessions, newest first</caption>
          <thead>
            <tr>
              <th scope="col">When</th>
              <th scope="col">Task</th>
              <th scope="col">Focused</th>
              <th scope="col">Left window</th>
              <th scope="col">Ended</th>
            </tr>
          </thead>
          <tbody>
            {recent.map((e) => (
              <tr key={e.id}>
                <td>
                  {new Date(e.date).toLocaleString(undefined, {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </td>
                <td>{e.task ?? <span className="muted">–</span>}</td>
                <td>{formatMinutes(e.focusMinutes)}</td>
                <td>{e.focusLosses}</td>
                <td>{ENDED[e.endedBy]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <div className="row">
        <button
          type="button"
          className="btn"
          disabled={log.length === 0}
          onClick={() => void clear()}
        >
          Clear history
        </button>
      </div>
    </section>
  );
}
