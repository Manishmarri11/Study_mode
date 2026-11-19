/**
 * Debounced "did the user leave the session window?" tracking.
 *
 * chrome.windows.onFocusChanged is noisy: switching apps, opening a menu or a permission
 * prompt can briefly report WINDOW_ID_NONE. We only report a loss after focus has stayed
 * away for `delayMs`, and we report a return immediately.
 *
 * Pure apart from the injected timer functions, so it is unit tested with fake timers.
 * State lives in memory on purpose: if the service worker restarts while away, the next
 * focus change still resolves correctly because `onReturned` is always safe to call
 * (the controller only resumes focus-loss pauses).
 */

export const FOCUS_LOSS_DELAY_MS = 1500;

export type FocusDeps<T> = {
  delayMs: number;
  setTimer: (fn: () => void, ms: number) => T;
  clearTimer: (t: T) => void;
  onLost: () => void;
  onReturned: () => void;
};

/** `true` = focus is in the session window, `false` = elsewhere, `null` = ignore. */
export type FocusTarget = boolean | null;

export class FocusTracker<T = ReturnType<typeof setTimeout>> {
  private pending: T | null = null;
  private away = false;

  constructor(private readonly deps: FocusDeps<T>) {}

  update(inSession: FocusTarget): void {
    if (inSession === null) return;
    if (inSession) {
      this.cancel();
      this.away = false;
      this.deps.onReturned();
      return;
    }
    if (this.away || this.pending !== null) return;
    this.pending = this.deps.setTimer(() => {
      this.pending = null;
      this.away = true;
      this.deps.onLost();
    }, this.deps.delayMs);
  }

  /** Forget everything (e.g. when a session ends). */
  reset(): void {
    this.cancel();
    this.away = false;
  }

  private cancel(): void {
    if (this.pending !== null) this.deps.clearTimer(this.pending);
    this.pending = null;
  }
}
