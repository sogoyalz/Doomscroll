// Runtime validation for the one worker→page reminder message (DS-SEC-003).

/** The limit the person set, as active minutes or as Reels. */
export type LimitReached = { minutes: number } | { reels: number };

/**
 * A time or Reel-count reminder the worker is allowed to show. Same rule as interventions:
 * the message is shape-checked before anything reaches the overlay.
 */
export function readTimeReminder(message: unknown): { id: string } & LimitReached | null {
  if (!message || typeof message !== 'object') return null;
  const { type, id, minutes, reels } = message as Record<'type' | 'id' | 'minutes' | 'reels', unknown>;
  if (type !== 'SHOW_TIME_REMINDER') return null;
  if (typeof id !== 'string' || id.length === 0 || id.length > 128) return null;
  if (reels !== undefined) {
    if (minutes !== undefined || typeof reels !== 'number' || !Number.isInteger(reels) || reels < 1 || reels > 100_000) return null;
    return { id, reels };
  }
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > 180) return null;
  return { id, minutes };
}
