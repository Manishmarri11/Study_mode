import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { send, type AppState } from '../lib/messaging';

/**
 * Subscribes to background state. UI never writes session state: it asks the background
 * via `send()` and re-renders when storage changes.
 */
export function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void send({ type: 'session/get-state' }).then((r) => {
        if (alive && r.state) setState(r.state);
      });
    };
    refresh();
    const onChanged = () => refresh();
    browser.storage.onChanged.addListener(onChanged);
    return () => {
      alive = false;
      browser.storage.onChanged.removeListener(onChanged);
    };
  }, []);
  return state;
}

/** Current time, re-rendered every `ms`, aligned to whole seconds. */
export function useNow(ms = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      setNow(Date.now());
      timer = setTimeout(tick, ms - (Date.now() % ms) + 5);
    };
    timer = setTimeout(tick, ms - (Date.now() % ms) + 5);
    return () => clearTimeout(timer);
  }, [ms]);
  return now;
}
