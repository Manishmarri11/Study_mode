/**
 * Task import providers.
 *
 * DESIGNED, NOT BUILT: only the "local" provider exists in v1. "google-tasks" and
 * "todoist" are reserved IDs for future opt-in providers; there is no code, setting or UI
 * for them, and v1 makes no network calls. A future remote provider would need its own
 * optional host permission, requested when the user connects it.
 */

export type ProviderId = 'local' | 'google-tasks' | 'todoist';

export type TaskSuggestion = {
  id: string;
  title: string;
  source: ProviderId;
};

export interface TaskProvider {
  readonly id: ProviderId;
  readonly label: string;
  /** Whether the provider can be used right now (connected, permission granted, ...). */
  isAvailable(): Promise<boolean>;
  /** Up to `limit` task suggestions, most relevant first. */
  listTasks(limit: number): Promise<TaskSuggestion[]>;
}
