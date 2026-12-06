import type { Settings } from '../model';

export const remindersAvailable = false;

export async function syncReminder(reminder: Settings['reminder'], _askPermission = false): Promise<boolean> {
  return !reminder.enabled;
}

export function listenReminderOpens(_onOpen: () => void): () => void {
  return () => {};
}
