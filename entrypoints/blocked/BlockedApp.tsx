import { useState } from 'react';
import { browser } from 'wxt/browser';
import { useAppState, useNow } from '../../components/hooks';
import { useTheme } from '../../components/theme';
import { send } from '../../lib/messaging';
import { blockedDomainFor, hostOf } from '../../lib/blocking';
import { isBlockingActive } from '../../lib/session';
import { formatClock, remainingMs } from '../../lib/timer-math';
import type { ActiveSession, Settings } from '../../lib/schema';

/** Everything after "?url=" is the original URL, unencoded (see buildSessionRules). */
function targetUrl(): string | null {
  const i = location.href.indexOf('?url=');
  if (i === -1) return null;
  const url = location.href.slice(i + '?url='.length);
  return hostOf(url) ? url : null; // only ever navigate to http(s)
}

const target = targetUrl();
const loadedAt = Date.now();

export function BlockedApp() {
  const state = useAppState();
  useTheme(state?.settings.theme);
  if (!state) return <main className="blocked-page" aria-busy="true" />;

  const s = state.session;
  const active = s && isBlockingActive(s, state.settings.breaks.blockDuringBreak);
  if (!s || !active) return <NotBlockedView />;
  return <BlockedView session={s} settings={state.settings} />;
}

function NotBlockedView() {
  return (
    <main className="blocked-page">
      <div className="card box">
        <h1>No focus block running</h1>
        <p className="muted">Nothing is blocked right now.</p>
        {target && (
          <a className="btn btn-primary" href={target}>
            Open {hostOf(target)}
          </a>
        )}
      </div>
    </main>
  );
}

function BlockedView({ session: s, settings }: { session: ActiveSession; settings: Settings }) {
  const now = useNow();
  const [error, setError] = useState<string | null>(null);
  const { blocklist, allowlist, softDelaySec, unlockMin } = settings.blocking;
  const domain = target ? blockedDomainFor(target, s.ruleMode, blocklist, allowlist) : null;
  const host = target ? hostOf(target) : null;
  const remaining = remainingMs(s, now);
  const waitLeft = Math.max(0, Math.ceil(softDelaySec - (now - loadedAt) / 1000));
  const hard = s.strictness === 'hard';

  const continueAnyway = async () => {
    if (!domain || !target) return;
    const res = await send({ type: 'blocklist/unlock-domain', domain });
    if (res.ok) location.replace(target);
    else setError("Couldn't unlock this site.");
  };

  const backToTask = async () => {
    await browser.tabs.update(s.sessionTabId, { active: true });
  };

  const closeTab = async () => {
    const tab = await browser.tabs.getCurrent();
    if (tab?.id !== undefined) await browser.tabs.remove(tab.id);
  };

  return (
    <main className="blocked-page">
      <div className="card box">
        <p className="eyebrow">Focus session</p>
        <h1>{host ? `${host} can wait` : 'This page can wait'}</h1>
        {s.task && (
          <p className="task">
            You're working on: <strong>{s.task}</strong>
          </p>
        )}
        {remaining !== null && (
          <p className="muted">
            <span className="time">{formatClock(remaining)}</span> left in this block.
          </p>
        )}

        <div className="actions">
          <button type="button" className="btn btn-primary" onClick={backToTask}>
            Back to my task
          </button>
          <button type="button" className="btn" onClick={closeTab}>
            Close this tab
          </button>
        </div>

        {hard ? (
          <p className="muted small">
            This is a hard session. Sites stay blocked until the session ends.
          </p>
        ) : (
          domain && (
            <div className="soft">
              <button
                type="button"
                className="btn-link"
                disabled={waitLeft > 0}
                onClick={continueAnyway}
                aria-describedby="soft-hint"
              >
                {waitLeft > 0 ? `Continue anyway in ${waitLeft}s` : 'Continue anyway'}
              </button>
              <p id="soft-hint" className="muted small">
                Unlocks {domain} in this window for {unlockMin} min.
              </p>
            </div>
          )
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>
    </main>
  );
}
