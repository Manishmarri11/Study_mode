import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';
import { FocusTracker } from '../../lib/focus';

function make() {
  const onLost = vi.fn();
  const onReturned = vi.fn();
  const t = new FocusTracker({
    delayMs: 1500,
    setTimer: (fn, ms) => setTimeout(fn, ms),
    clearTimer: (h) => clearTimeout(h),
    onLost,
    onReturned,
  });
  return { t, onLost, onReturned };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('FocusTracker', () => {
  it('reports a loss only after the delay', () => {
    const { t, onLost } = make();
    t.update(false);
    vi.advanceTimersByTime(1499);
    expect(onLost).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it('ignores a brief blip (focus returns within the delay)', () => {
    const { t, onLost, onReturned } = make();
    t.update(false);
    vi.advanceTimersByTime(800);
    t.update(true);
    vi.advanceTimersByTime(5000);
    expect(onLost).not.toHaveBeenCalled();
    expect(onReturned).toHaveBeenCalledTimes(1);
  });

  it('does not report repeated losses while already away', () => {
    const { t, onLost } = make();
    t.update(false);
    vi.advanceTimersByTime(2000);
    t.update(false); // moved between other windows
    vi.advanceTimersByTime(2000);
    expect(onLost).toHaveBeenCalledTimes(1);
  });

  it('reports return immediately and allows a new loss afterwards', () => {
    const { t, onLost, onReturned } = make();
    t.update(false);
    vi.advanceTimersByTime(2000);
    t.update(true);
    expect(onReturned).toHaveBeenCalledTimes(1);
    t.update(false);
    vi.advanceTimersByTime(2000);
    expect(onLost).toHaveBeenCalledTimes(2);
  });

  it('null targets (DevTools, no session) change nothing', () => {
    const { t, onLost, onReturned } = make();
    t.update(false);
    t.update(null);
    vi.advanceTimersByTime(2000);
    expect(onLost).toHaveBeenCalledTimes(1);
    expect(onReturned).not.toHaveBeenCalled();
  });

  it('reset cancels a pending loss', () => {
    const { t, onLost } = make();
    t.update(false);
    t.reset();
    vi.advanceTimersByTime(5000);
    expect(onLost).not.toHaveBeenCalled();
  });

  it('calls onReturned even without a known prior loss (worker restarted while away)', () => {
    const { t, onReturned } = make();
    t.update(true);
    expect(onReturned).toHaveBeenCalledTimes(1);
  });
});
