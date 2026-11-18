/**
 * Desktop notifications. `notifications` is an OPTIONAL permission, requested from a UI
 * page the first time the user turns notifications on. Until granted,
 * `browser.notifications` is undefined, so every call here is guarded.
 */
import { browser } from 'wxt/browser';
import type { ActiveSession, Phase } from './schema';
import type { PhaseEndEvent } from './session';

export const NOTIFICATION_ID = {
  phaseEnd: 'fw-phase-end',
  warn: 'fw-warn',
  focusLoss: 'fw-focus-loss',
} as const;

export type NotificationText = { title: string; message: string };

const NEXT_LABEL: Record<Phase, string> = {
  focus: 'focus',
  break: 'a short break',
  longBreak: 'a long break',
};

/** Pure: text for the end of a phase. `after` is the session after the transition. */
export function phaseEndText(event: PhaseEndEvent, after: ActiveSession): NotificationText {
  const task = after.task ? ` on "${after.task}"` : '';
  if (event === 'focusEnded') {
    return after.awaitingChoice
      ? { title: 'Focus block done', message: `Nice work${task}. Take a break or keep going.` }
      : { title: 'Focus block done', message: `Time for ${NEXT_LABEL[after.phase]}.` };
  }
  return after.awaitingChoice
    ? { title: 'Break is over', message: `Ready to get back${task}?` }
    : { title: 'Break is over', message: `Back to focus${task}.` };
}

/** Pure: text for the "almost done" warning. */
export function warnText(minutes: number): NotificationText {
  return {
    title: `${minutes} min left`,
    message: 'Start wrapping up this focus block.',
  };
}

export async function canNotify(): Promise<boolean> {
  return browser.permissions.contains({ permissions: ['notifications'] });
}

export async function showNotification(
  id: string,
  text: NotificationText,
  opts: { requireInteraction?: boolean } = {},
): Promise<void> {
  if (!browser.notifications || !(await canNotify())) return;
  await browser.notifications.clear(id);
  await browser.notifications.create(id, {
    type: 'basic',
    iconUrl: browser.runtime.getURL('/icon/128.png'),
    title: text.title,
    message: text.message,
    requireInteraction: opts.requireInteraction ?? false,
    silent: true, // our own sound plays from the offscreen document
  });
}

export async function clearNotification(id: string): Promise<void> {
  if (browser.notifications) await browser.notifications.clear(id);
}
