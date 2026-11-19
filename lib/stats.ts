/**
 * Pure statistics over the local session log, for the history view.
 * Days are the user's LOCAL calendar days.
 */
import type { LogEntry } from './schema';

export function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

function addDays(d: Date, n: number): Date {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export type DayTotal = { key: string; date: Date; minutes: number; sessions: number };

export type LogStats = {
  todayMinutes: number;
  weekMinutes: number; // last 7 local days including today
  totalMinutes: number;
  totalSessions: number;
  /** Consecutive days with focus time, ending today (or yesterday if nothing yet today). */
  streakDays: number;
  last7: DayTotal[]; // oldest first
};

const round1 = (n: number) => Math.round(n * 10) / 10;

export function summarizeLog(log: LogEntry[], now: number): LogStats {
  const byDay = new Map<string, { minutes: number; sessions: number }>();
  let totalMinutes = 0;
  for (const e of log) {
    const key = dayKey(new Date(e.date));
    const cur = byDay.get(key) ?? { minutes: 0, sessions: 0 };
    cur.minutes += e.focusMinutes;
    cur.sessions += 1;
    byDay.set(key, cur);
    totalMinutes += e.focusMinutes;
  }

  const today = new Date(now);
  const last7: DayTotal[] = [];
  for (let i = 6; i >= 0; i--) {
    const date = addDays(today, -i);
    const key = dayKey(date);
    const d = byDay.get(key);
    last7.push({ key, date, minutes: round1(d?.minutes ?? 0), sessions: d?.sessions ?? 0 });
  }

  const focusedOn = (d: Date) => (byDay.get(dayKey(d))?.minutes ?? 0) > 0;
  let cursor = focusedOn(today) ? today : addDays(today, -1);
  let streakDays = 0;
  while (focusedOn(cursor)) {
    streakDays++;
    cursor = addDays(cursor, -1);
  }

  return {
    todayMinutes: last7[6]?.minutes ?? 0,
    weekMinutes: round1(last7.reduce((sum, d) => sum + d.minutes, 0)),
    totalMinutes: round1(totalMinutes),
    totalSessions: log.length,
    streakDays,
    last7,
  };
}

/** "under a minute", "25 min", "1 h 5 min". */
export function formatMinutes(min: number): string {
  if (min < 1) return min > 0 ? 'under a minute' : '0 min';
  const h = Math.floor(min / 60);
  const m = Math.round(min % 60);
  if (!h) return `${m} min`;
  return m ? `${h} h ${m} min` : `${h} h`;
}
