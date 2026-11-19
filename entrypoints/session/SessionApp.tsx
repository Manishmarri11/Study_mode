import { useEffect, useRef, useState } from 'react';
import { browser } from 'wxt/browser';
import { useAppState, useNow } from '../../components/hooks';
import { useTheme } from '../../components/theme';
import { send, type Request } from '../../lib/messaging';
import { allowedActions } from '../../lib/session';
import { badgeText, formatClock, phaseElapsedMs, remainingMs } from '../../lib/timer-math';
import { formatMinutes } from '../../lib/stats';
import type { ActiveSession, LogEntry, Phase, Settings } from '../../lib/schema';
import { missingAccess, originPattern, type HostAccess } from '../../lib/blocking';
import { NotifyToggle } from '../../components/NotifyToggle';

const sessionId = new URLSearchParams(location.search).get('session');

const BREAK_IDEAS = [
  'Stand up and stretch for a minute.',
  'Drink a glass of water.',
  'Look at something far away to rest your eyes.',
  'Take a short walk, even just around the room.',
  'Breathe slowly: in for 4, out for 6, a few times.',
  'Step away from the screen. The timer will wait.',
];

/** During a break, show the round just completed (roundIndex already counts it). */
function currentRound(s: ActiveSession): number {
  const n = s.plan.sessionsBeforeLong;
  const completed = s.phase === 'focus' ? s.roundIndex : Math.max(0, s.roundIndex - 1);
  return (completed % n) + 1;
}

const PHASE_LABEL: Record<Phase, string> = {
  focus: 'Focus',
  break: 'Short break',
  longBreak: 'Long break',
};

export function SessionApp() {
  const state = useAppState();
  useTheme(state?.settings.theme);

  if (!state) return <main className="session-page" aria-busy="true" />;
  const { session, settings, summary, access, ringing } = state;

  if (session && session.id === sessionId) {
    return <ActiveView session={session} settings={settings} access={access} ringing={ringing} />;
  }
  if (summary && summary.sessionId === sessionId) {
    return <SummaryView entry={summary.entry} />;
  }
  return (
    <main className="session-page">
      <div className="ended">
        <h1>This session has ended</h1>
        <p className="muted">Your tabs are still here. Close this window whenever you like.</p>
      </div>
    </main>
  );
}

function ActiveView({
  session: s,
  settings,
  access,
  ringing,
}: {
  session: ActiveSession;
  settings: Settings;
  access: HostAccess;
  ringing: boolean;
}) {
  const now = useNow();
  const [error, setError] = useState<string | null>(null);
  const remaining = remainingMs(s, now);
  const timed = remaining !== null;
  const clock = formatClock(timed ? remaining : phaseElapsedMs(s, now));
  const actions = allowedActions(s, settings.timer);
  const paused = s.pausedAt !== null;
  const announcement = phaseAnnouncement(s);

  // Badge from the page when open (fine-grained); background falls back to once a minute.
  useEffect(() => {
    if (!settings.alarm.badgeCountdown || paused || s.awaitingChoice) return;
    void browser.action.setBadgeText({ text: badgeText(remaining) });
  }, [remaining, paused, s.awaitingChoice, settings.alarm.badgeCountdown]);

  useEffect(() => {
    document.title = `${s.awaitingChoice ? "Time's up" : clock} · ${PHASE_LABEL[s.phase]}`;
  }, [clock, s.phase, s.awaitingChoice]);

  const act = async (type: Request['type']) => {
    setError(null);
    const res = await send({ type } as Request);
    if (!res.ok) setError(res.error === 'not-allowed' ? 'That action is turned off.' : res.error);
  };

  const finishButton = (
    <button type="button" className="btn btn-primary finish" onClick={() => act('session/finish')}>
      Task finished
    </button>
  );

  if (settings.theme.minimal) {
    return (
      <main className="session-page minimal" data-phase={s.phase}>
        <p className="phase">{PHASE_LABEL[s.phase]}</p>
        <p
          className="clock small"
          role="timer"
          aria-label={`${clock} ${timed ? 'left' : 'elapsed'}`}
        >
          {clock}
        </p>
        {finishButton}
        <LiveRegion text={announcement} />
      </main>
    );
  }

  return (
    <main className="session-page" data-phase={s.phase}>
      <header className="top">
        <span className="phase-pill">{PHASE_LABEL[s.phase]}</span>
        {s.endMode === 'pomodoro' && (
          <span className="muted">
            Round {currentRound(s)} of {s.plan.sessionsBeforeLong}
          </span>
        )}
        <button
          type="button"
          className="btn-link"
          onClick={() => browser.runtime.openOptionsPage()}
        >
          Settings
        </button>
      </header>

      <section className="center">
        {s.task && <h1 className="task">{s.task}</h1>}
        <p
          className="clock"
          role="timer"
          aria-label={`${clock} ${timed ? 'remaining' : 'elapsed'}`}
          data-paused={paused || undefined}
        >
          {clock}
        </p>
        <p className="status muted">
          {paused
            ? s.pauseReason === 'focusLoss'
              ? 'Paused while you were away. Come back to this window to continue.'
              : 'Paused'
            : timed
              ? ''
              : 'Until you finish'}
        </p>

        {s.awaitingChoice ? (
          <ChoicePanel session={s} settings={settings} act={act} />
        ) : (
          <div className="controls">
            {actions.resume ? (
              <button type="button" className="btn" onClick={() => act('session/resume')}>
                Resume
              </button>
            ) : (
              settings.timer.allowPause && (
                <button
                  type="button"
                  className="btn"
                  disabled={!actions.pause}
                  onClick={() => act('session/pause')}
                >
                  Pause
                </button>
              )
            )}
            {s.phase === 'focus' && actions.takeBreak && (
              <button type="button" className="btn" onClick={() => act('session/take-break')}>
                Take a break
              </button>
            )}
            {s.phase !== 'focus' && actions.startFocus && (
              <button type="button" className="btn" onClick={() => act('session/start-focus')}>
                Back to focus
              </button>
            )}
            {s.phase === 'focus' && settings.timer.allowSkip && timed && (
              <button
                type="button"
                className="btn"
                disabled={!actions.skip}
                onClick={() => act('session/skip')}
              >
                Skip
              </button>
            )}
            {settings.timer.allowExtend && timed && (
              <button
                type="button"
                className="btn"
                disabled={!actions.extend}
                onClick={() => act('session/extend')}
                aria-label={`Add ${settings.timer.extendMin} minutes`}
              >
                +{settings.timer.extendMin}
              </button>
            )}
          </div>
        )}

        {ringing && (
          <button
            type="button"
            className="btn stop-alarm"
            onClick={() => act('alarm/dismiss')}
            autoFocus
          >
            Stop alarm
          </button>
        )}
        {s.phase !== 'focus' && !s.awaitingChoice && settings.breaks.suggestions && (
          <p className="break-idea">{BREAK_IDEAS[s.roundIndex % BREAK_IDEAS.length]}</p>
        )}
        <div className="finish-row">{finishButton}</div>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </section>

      <AccessHint session={s} settings={settings} access={access} />
      <footer className="foot muted">
        <NotifyToggle enabled={settings.alarm.notify} />
        <p>Blocking applies to this window only. It adds friction, it is not a lock.</p>
      </footer>
      <LiveRegion text={announcement} />
    </main>
  );
}

function ChoicePanel({
  session: s,
  settings,
  act,
}: {
  session: ActiveSession;
  settings: Settings;
  act: (t: Request['type']) => void;
}) {
  const focusEnded = s.phase === 'focus';
  return (
    <div className="choice card" role="group" aria-labelledby="choice-title">
      <h2 id="choice-title">{focusEnded ? 'Focus block done. Nice work.' : 'Break is over.'}</h2>
      <div className="controls">
        {focusEnded ? (
          <>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => act('session/take-break')}
            >
              Take a break
            </button>
            <button type="button" className="btn" onClick={() => act('session/extend')}>
              Keep going (+{settings.timer.extendMin})
            </button>
          </>
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => act('session/start-focus')}
          >
            Start focus
          </button>
        )}
      </div>
    </div>
  );
}

function SummaryView({ entry }: { entry: LogEntry }) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = 'Session complete';
    headingRef.current?.focus();
  }, []);
  const ended: Record<LogEntry['endedBy'], string> = {
    timer: 'Timer finished',
    finished: 'Task finished',
    windowClosed: 'Ended early',
  };
  return (
    <main className="session-page">
      <section className="center summary">
        <h1 ref={headingRef} tabIndex={-1}>
          Session complete
        </h1>
        {entry.task && <p className="task">{entry.task}</p>}
        <dl className="stats">
          <div>
            <dt>Focused</dt>
            <dd>{formatMinutes(entry.focusMinutes)}</dd>
          </div>
          <div>
            <dt>Left the window</dt>
            <dd>{entry.focusLosses === 1 ? 'once' : `${entry.focusLosses} times`}</dd>
          </div>
          <div>
            <dt>Ended by</dt>
            <dd>{ended[entry.endedBy]}</dd>
          </div>
        </dl>
        <p className="muted">Blocking is off. Your tabs stay open until you close this window.</p>
      </section>
    </main>
  );
}

/**
 * Text for the polite live region. It only changes on phase/pause/end transitions
 * (never per tick), so screen readers announce exactly those changes.
 */
function phaseAnnouncement(s: ActiveSession): string {
  if (s.awaitingChoice) return s.phase === 'focus' ? 'Focus time is up.' : 'Break is over.';
  if (s.pausedAt !== null) return 'Timer paused.';
  return `${PHASE_LABEL[s.phase]} started.`;
}

function LiveRegion({ text }: { text: string }) {
  return (
    <div className="sr-only" aria-live="polite" aria-atomic="true">
      {text}
    </div>
  );
}

/**
 * Without host access, blocked sites show Chrome's own "blocked" error page. This offers
 * the friendlier block page; the permission prompt needs a click in an extension page.
 */
function AccessHint({
  session: s,
  settings,
  access,
}: {
  session: ActiveSession;
  settings: Settings;
  access: HostAccess;
}) {
  const origins =
    s.ruleMode === 'allowlist'
      ? access.all
        ? []
        : ['<all_urls>']
      : missingAccess(access, settings.blocking.blocklist).map(originPattern);
  if (origins.length === 0) return null;
  const request = () => void browser.permissions.request({ origins }).catch(() => false);
  return (
    <aside className="hint card" aria-label="Block page setup">
      <p>
        Blocked sites currently show Chrome&apos;s plain error page. Allow Focus Window to show its
        own block page (with your task and a countdown) on{' '}
        {s.ruleMode === 'allowlist' ? 'all sites' : 'your blocked sites'}?
      </p>
      <button type="button" className="btn" onClick={request}>
        Allow site access
      </button>
    </aside>
  );
}
