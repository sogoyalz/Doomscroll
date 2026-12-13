// Runtime validation for the one worker→page reminder message (DS-SEC-003).

/**
 * A time reminder the worker is allowed to show. Same rule as interventions:
 * the message is shape-checked before anything reaches the overlay.
 */
export function readTimeReminder(message: unknown): { id: string; minutes: number } | null {
  if (!message || typeof message !== 'object') return null;
  const { type, id, minutes } = message as { type?: unknown; id?: unknown; minutes?: unknown };
  if (type !== 'SHOW_TIME_REMINDER') return null;
  if (typeof id !== 'string' || id.length === 0 || id.length > 128) return null;
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > 180) return null;
  return { id, minutes };
}
