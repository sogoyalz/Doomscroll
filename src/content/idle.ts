// Idle estimation for watch time (audit DS-TRK-001).
//
// A focused, visible tab is not a watching person: a reel left looping while
// someone walks away used to bank up to ten minutes. This keeps one number —
// the time of the last user interaction — and nothing about what it was. No
// keys, coordinates, targets or histories are recorded.
//
// The threshold is an operational definition, not a measured attention limit.
// Someone watching a long reel without touching anything loses the time after
// IDLE_MS; that ambiguity of passive viewing is documented rather than hidden.

/** Inactivity after which focused time stops counting as viewing. */
export const IDLE_MS = 90_000;

/** Interaction events that count as presence. Passive listeners only. */
export const ACTIVITY_EVENTS = ['wheel', 'keydown', 'pointerdown', 'pointermove', 'touchstart', 'scroll'] as const;

export interface IdleClock {
  /** Records that the user did something at `now`. */
  noteActivity(now: number): void;
  /** True once `idleMs` has passed since the last interaction. */
  isIdle(now: number): boolean;
  /** The moment viewing stopped counting: last activity + idleMs. */
  idleSince(): number;
}

export function createIdleClock(start: number, idleMs: number = IDLE_MS): IdleClock {
  let last = start;
  return {
    noteActivity(now) {
      // A clock that moved backwards (sleep/resume, manual change) must not
      // pin the user as idle or create negative spans.
      if (now > last || last - now > idleMs) last = now;
    },
    isIdle(now) {
      return now - last >= idleMs;
    },
    idleSince() {
      return last + idleMs;
    },
  };
}
