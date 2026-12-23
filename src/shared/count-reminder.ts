// A Reel-count limit for one session. It counts saved views, never what they are about.
export const COUNT_REMINDER_KEY = 'doomscroll:reelCount';
export const COUNT_CHOICES = [10, 25, 50, 100, 200] as const;
export const SNOOZE_REELS = 10;

export interface ReelCount {
  limit: number;
  /** Views that began before this are not counted: the limit was set, or a break taken, then. */
  since: number;
  sessionId: string | null;
  seen: number;
  target: number;
  /** When the last counted view ended. */
  lastEnd: number;
  reminderId: string | null;
  delivered: boolean;
}

export function newReelCount(limit: number, since: number, sessionId: string | null = null): ReelCount {
  return { limit, since, sessionId, seen: 0, target: limit, lastEnd: since, reminderId: null, delivered: false };
}

export function readReelCount(value: unknown): ReelCount | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const state = value as Partial<ReelCount>;
  if (
    ![state.limit, state.since, state.seen, state.target, state.lastEnd].every(
      (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0,
    ) ||
    typeof state.delivered !== 'boolean' ||
    !(state.sessionId === null || typeof state.sessionId === 'string') ||
    !(state.reminderId === null || typeof state.reminderId === 'string')
  )
    return undefined;
  return state as ReelCount;
}
