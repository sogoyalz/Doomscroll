// Runtime validation for the one worker→page reminder message (DS-SEC-003).

/** The limit the person set, as active minutes or as Reels. */
export type LimitReached = ({ minutes: number } | { reels: number }) & { day?: DayLimit };

/** Set for a daily limit: the number above is then what was used today. */
export interface DayLimit { limit: number; firm: boolean; warning: boolean }

const MAX_SESSION_MINUTES = 180;
const MAX_DAY_MINUTES = 1440;

function readDay(value: unknown): DayLimit | null {
  if (!value || typeof value !== 'object') return null;
  const { limit, firm, warning } = value as Partial<Record<keyof DayLimit, unknown>>;
  if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > 100_000) return null;
  return typeof firm === 'boolean' && typeof warning === 'boolean' ? { limit, firm, warning } : null;
}

/**
 * A time or Reel-count reminder the worker is allowed to show. Same rule as interventions:
 * the message is shape-checked before anything reaches the overlay.
 */
export function readTimeReminder(message: unknown): { id: string } & LimitReached | null {
  if (!message || typeof message !== 'object') return null;
  const { type, id, minutes, reels, day: sentDay } = message as Record<'type' | 'id' | 'minutes' | 'reels' | 'day', unknown>;
  if (type !== 'SHOW_TIME_REMINDER') return null;
  if (typeof id !== 'string' || id.length === 0 || id.length > 128) return null;
  const day = sentDay === undefined ? undefined : readDay(sentDay);
  if (day === null) return null;
  if (reels !== undefined) {
    if (minutes !== undefined || typeof reels !== 'number' || !Number.isInteger(reels) || reels < 1 || reels > 100_000) return null;
    return { id, reels, ...(day && { day }) };
  }
  if (typeof minutes !== 'number' || !Number.isInteger(minutes) || minutes < 1 || minutes > (day ? MAX_DAY_MINUTES : MAX_SESSION_MINUTES)) return null;
  return { id, minutes, ...(day && { day }) };
}
