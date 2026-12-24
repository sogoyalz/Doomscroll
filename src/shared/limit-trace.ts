// Why a time or Reel limit did, or did not, lead to a reminder.
//
// A missed reminder has many possible causes: no limit was saved, the page
// never reported time, the window was not in front, the reminder was due but
// held back. Each looks the same from outside. This keeps the last time each
// of them happened, so the status page can name the one that applied.
//
// Privacy: fixed words, counts and times only. Nothing about a Reel, no text,
// no address. Deleted with the rest of the history, and never sent anywhere.

export const LIMIT_TRACE_KEY = 'doomscroll:limitTrace';

/** What the page was doing when it last changed: counting, or why it was not. */
export const PAGE_STATES = ['counting', 'hidden', 'other-window', 'idle', 'no-reel', 'covered', 'break', 'not-reels'] as const;
export type PageState = (typeof PAGE_STATES)[number];

/** Why a report of viewing time was not added. */
export type RefusedReport = 'invalid' | 'late' | 'before-delete' | 'tracking-off' | 'break';
/** Why a reminder that was due was not shown at that moment. */
export type HeldBack = 'late' | 'reminders-paused' | 'page-not-ready' | 'too-soon' | 'not-shown';

export interface TraceEntry { count: number; at: number }

export interface LimitTrace {
  /** When this record began: at install, after deletion, or when a limit last changed. */
  since: number;
  counted: TraceEntry;
  /** Views the Reel limit looked at. */
  views: TraceEntry;
  refused: Partial<Record<RefusedReport, TraceEntry>>;
  held: Partial<Record<string, TraceEntry>>;
  page: { state: PageState; at: number } | null;
}

const REFUSED = new Set<string>(['invalid', 'late', 'before-delete', 'tracking-off', 'break'] satisfies RefusedReport[]);
const HELD = new Set<string>(['late', 'reminders-paused', 'page-not-ready', 'too-soon', 'not-shown'] satisfies HeldBack[]);
const TRACED_KINDS = new Set<string>(['time', 'count', 'daily-time', 'daily-count']);

export const isPageState = (value: unknown): value is PageState => (PAGE_STATES as readonly unknown[]).includes(value);

export function newLimitTrace(since: number): LimitTrace {
  return { since, counted: { count: 0, at: 0 }, views: { count: 0, at: 0 }, refused: {}, held: {}, page: null };
}

function entry(value: unknown): TraceEntry | null {
  const v = value as Partial<TraceEntry> | null | undefined;
  return v && Number.isFinite(v.count) && Number.isFinite(v.at) && v.count! >= 0 ? { count: v.count!, at: v.at! } : null;
}

function entries(value: unknown, known: (key: string) => boolean): Record<string, TraceEntry> {
  const out: Record<string, TraceEntry> = {};
  for (const [key, item] of Object.entries(value && typeof value === 'object' ? value : {})) {
    const read = known(key) ? entry(item) : null;
    if (read) out[key] = read;
  }
  return out;
}

/** Anything malformed reads as empty: a diagnostic must never break what it describes. */
export function readLimitTrace(value: unknown, now = Date.now()): LimitTrace {
  const v = (value && typeof value === 'object' ? value : {}) as Partial<LimitTrace>;
  const empty = newLimitTrace(Number.isFinite(v.since) ? v.since! : now);
  return {
    since: empty.since,
    counted: entry(v.counted) ?? empty.counted,
    views: entry(v.views) ?? empty.views,
    refused: entries(v.refused, (key) => REFUSED.has(key)),
    held: entries(v.held, (key) => {
      const [kind, reason, rest] = key.split(':');
      return TRACED_KINDS.has(kind!) && HELD.has(reason!) && rest === undefined;
    }),
    page: v.page && isPageState(v.page.state) && Number.isFinite(v.page.at) ? { state: v.page.state, at: v.page.at } : null,
  };
}

const bump = (last: TraceEntry | undefined, at: number): TraceEntry => ({ count: (last?.count ?? 0) + 1, at });

export const noteCounted = (t: LimitTrace, at: number): LimitTrace => ({ ...t, counted: bump(t.counted, at) });
export const noteView = (t: LimitTrace, at: number): LimitTrace => ({ ...t, views: bump(t.views, at) });
export const noteRefused = (t: LimitTrace, reason: RefusedReport, at: number): LimitTrace =>
  ({ ...t, refused: { ...t.refused, [reason]: bump(t.refused[reason], at) } });
export const noteHeld = (t: LimitTrace, kind: string, reason: HeldBack, at: number): LimitTrace =>
  ({ ...t, held: { ...t.held, [`${kind}:${reason}`]: bump(t.held[`${kind}:${reason}`], at) } });

/** Loads, changes and saves the record. A failure here is swallowed: the reminder matters more. */
export async function updateLimitTrace(change: (trace: LimitTrace) => LimitTrace): Promise<void> {
  try {
    const stored = (await chrome.storage.local.get(LIMIT_TRACE_KEY))[LIMIT_TRACE_KEY];
    await chrome.storage.local.set({ [LIMIT_TRACE_KEY]: change(readLimitTrace(stored)) });
  } catch {
    // Only a diagnostic was lost.
  }
}
