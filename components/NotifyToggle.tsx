import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { send } from '../lib/messaging';

/**
 * Desktop notifications on/off. Turning it on requests the optional `notifications`
 * permission (this must run from a click in an extension page).
 */
export function NotifyToggle({ enabled }: { enabled: boolean }) {
  const [granted, setGranted] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    const check = () =>
      void browser.permissions
        .contains({ permissions: ['notifications'] })
        .then((g) => alive && setGranted(g));
    check();
    browser.permissions.onAdded.addListener(check);
    browser.permissions.onRemoved.addListener(check);
    return () => {
      alive = false;
      browser.permissions.onAdded.removeListener(check);
      browser.permissions.onRemoved.removeListener(check);
    };
  }, []);

  const on = enabled && granted === true;

  const toggle = async (next: boolean) => {
    setError(null);
    if (next && !granted) {
      const ok = await browser.permissions
        .request({ permissions: ['notifications'] })
        .catch(() => false);
      if (!ok) {
        setError('Notifications were not allowed.');
        return;
      }
    }
    await send({ type: 'settings/update', patch: { alarm: { notify: next } } });
  };

  return (
    <div>
      <label className="check">
        <input
          type="checkbox"
          checked={on}
          disabled={granted === null}
          onChange={(e) => void toggle(e.target.checked)}
        />
        Desktop notification when time is up
      </label>
      {error && (
        <p className="error hint" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
