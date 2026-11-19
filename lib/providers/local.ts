/**
 * Local task provider: suggests recent task names from the session log.
 * Fully offline; reads only chrome.storage.local.
 */
import type { LogEntry } from '../schema';
import { getLog } from '../storage';
import type { TaskProvider, TaskSuggestion } from './types';

/** Pure: distinct task names, most recent first (case-insensitive de-duplication). */
export function recentTasks(log: LogEntry[], limit: number): TaskSuggestion[] {
  const seen = new Set<string>();
  const out: TaskSuggestion[] = [];
  for (let i = log.length - 1; i >= 0 && out.length < limit; i--) {
    const title = log[i]?.task?.trim();
    if (!title) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: `local:${key}`, title, source: 'local' });
  }
  return out;
}

export const localProvider: TaskProvider = {
  id: 'local',
  label: 'Recent tasks',
  isAvailable: async () => true,
  listTasks: async (limit) => recentTasks(await getLog(), limit),
};
