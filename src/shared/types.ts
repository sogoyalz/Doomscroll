import type { ReelAnalysis } from './analysis.js';
import type { DeliveryReason, DeliveryState } from './notification-health.js';

export type Abstention = 'unsure' | 'other';
export interface ReelReview {
  /** 'shown-prediction': the person looked at the label first, so it is no independent judgement. */
  method?: 'hidden-prediction' | 'shown-prediction' | 'correction';
  topicAbstention?: Abstention;
  toneAbstention?: Abstention;
  engine?: string;
  topic: string | null;
  tone: string | null;
  predictedTopic: string | null;
  predictedTone: string | null;
  /** Word-list version behind the reviewed prediction. Absent when the record does not say. */
  version?: number;
  reviewedAt: number;
}

export interface ClassificationDetails {
  topicConfidence?: number;
  toneConfidence?: number;
  topic: string | null;
  tone: string | null;
  engine: string;
  status: 'classified' | 'uncertain' | 'fallback';
}

export interface CaptureCalendar {
  startDay: string;
  zone: string;
  watchMsByDay: Record<string, number>;
}

export interface CaptureAudit {
  worker: string;
  at: number;
  /** Milliseconds from arrival to the start of work, and from there to the decision. Absent on older records. */
  queueMs?: number;
  processMs?: number;
  delivery: 'live' | 'recovery' | 'extension';
  state: 'final' | 'partial';
  caption: boolean;
  tags: boolean;
  completeness: string;
  media: string;
  semantic: string;
  revision?: string;
  speechRevision?: string;
  candidates?: CandidateSummary;
  reason: string;
  classifier: number;
  taxonomy: number;
  category: string | null;
  topic: string | null;
  tone: string | null;
  score: number | null;
  status: string;
}
export interface CandidateSummary {
  topic: [string, number][];
  tone: [string, number][];
  inputLength: number;
}
export interface ReelEvent {
  contentBuild?: string;
  audit?: CaptureAudit;
  priorAnalysis?: { classifier?: number; taxonomy?: number; category: string | null; score: number | null; topic?: string | null; tone?: string | null };
  reclassifiedAt?: number;
  calendar?: CaptureCalendar;
  /** Indexed local days containing the start or an eligible interval. */
  captureDays?: string[];
  mediaReport?: import('./media.js').MediaReport;
  classificationDetails?: ClassificationDetails;
  /**
   * Why the reel has its label (see analysis.ts). Saved with each view and
   * refreshed by the lexicon-version pass; recomputed on read when its
   * versions are stale. Minimal-mode views keep the one saved at capture.
   */
  analysis?: ReelAnalysis;
  /** Human labels kept separate from predictions; deleted with the reel. */
  review?: ReelReview;
  id: string; // uuid v4
  /**
   * The reel's identity: the React fiber shortcode when the MAIN-world bridge
   * resolved one, else a derived `author|video-basename` key. Never from the
   * URL — the Reels URL does not track the active reel. See docs/dom-notes.md.
   */
  reelShortcode: string;
  sessionId: string; // FK -> Session.id
  startedAt: number; // epoch ms
  endedAt: number; // epoch ms
  watchDurationMs: number;
  captionText: string | null;
  hashtags: string[];
  audioName: string | null;
  /**
   * Words shown in the video that the page exposed as text: Instagram's own
   * "text that says …" image description, or subtitle cues already loaded by
   * the player (see extractScreenText). Absent on views recorded before 1.5
   * and null when the reel had none. Dropped in minimal mode like the caption.
   */
  screenText?: string | null;
  /**
   * Who posted it. Added after the first 90 days of history, so events older
   * than that carry null and any per-author view must say so rather than
   * treating the gap as "no author".
   */
  authorHandle: string | null;
  category: string | null; // null until classified
  /** Heuristic 0-1 score, not a calibrated probability. */
  categoryConfidence: number | null; // 0-1
  /**
   * Saved in minimal collection mode: no text was kept, so the stored
   * category is final and history reclassification must leave it alone.
   */
  minimized?: true;
  /** "… more" marker seen at capture (see caption.ts). Absent on older views = unknown. */
  captionRecovered?: true;
  captionCompleteness?: 'complete' | 'truncated' | 'missing';
  /** Measurement rules this view was recorded under (see measurement.ts). Absent = 1. */
  measurementVersion?: number;
  subtags: string[];
}

export interface Session {
  id: string;
  startedAt: number;
  endedAt: number;
  reelCount: number;
  totalDurationMs: number;
  dominantCategory: string | null;
}

export interface EvidenceCounts {
  /** Word-list version the labels were made with. */
  version: number;
  counts: Record<string, number>;
}

export interface DailyAggregate {
  date: string; // YYYY-MM-DD, local time
  totalReels: number;
  totalMinutes: number;
  archivedWatchMs?: number;
  avgReelsPerSec: number;
  longestBingeMs: number;
  categoryBreakdown: Record<string, number>; // category -> count
  /** Reliable labels only, for reminders (see reminder-evidence.ts). Absent on older aggregates. */
  evidence?: EvidenceCounts;
  /** Exposures with ≥ SUSTAINED_MS focused time. Absent on older aggregates. */
  sustainedReels?: number;
  /** Distinct shortcode identities. Absent on older aggregates. */
  uniqueReels?: number;
  /** Exposures recorded before idle detection (measurement v1). */
  legacyMeasurementReels?: number;
}

export type InterventionLevel = 'notify' | 'overlay' | 'block';

export interface UserSettings {
  /**
   * Whether reels are recorded at all.
   *
   * Separate from `interventionEnabled`: this stops observation entirely,
   * where that only governs whether detection is allowed to interrupt. A tool
   * that records what you watch needs an off switch that is not "uninstall".
   */
  trackingEnabled: boolean;
  interventionEnabled: boolean;
  repetitionEnabled: boolean;
  timeReminderMinutes: number;
  /** Remind after this many Reels in a session; 0 = off. Independent of what they are about. */
  reelReminderCount: number;
  /** The same two limits for a whole day, however many sessions it has; 0 = off. */
  dailyMinutes: number;
  dailyReels: number;
  /** A small card once this share of a daily limit is used, in percent; 0 = none. */
  dailyWarnPercent: number;
  /** At a daily limit: wait ten seconds before "Keep scrolling", and ask again later. */
  dailyFirm: boolean;
  /**
   * Where reminders appear. 'page' renders on the Instagram tab, where
   * rendering can be confirmed; 'desktop' uses a system notification (needs
   * the optional permission) and falls back to the page when Chrome refuses
   * it. Chrome accepting a desktop notification does not mean anyone saw it:
   * the operating system can silence it.
   */
  reminderChannel: 'page' | 'desktop';
  /**
   * Reminders of both kinds are held back until this epoch-ms time; 0 = not
   * paused. A pause always ends on its own, so reminders never stay off by
   * accident. Tracking and detection carry on underneath.
   */
  remindersPausedUntil: number;
  /**
   * Renders the on-page diagnostic panel while scrolling Instagram.
   *
   * Extraction degrades to nulls rather than throwing, so the only way to know
   * the capture path is working during a live session is to watch it work.
   * See docs/live-session-protocol.md.
   */
  debugHud: boolean;
  /**
   * Days of per-reel history (captions, hashtags, creators, timings, labels)
   * to keep. Daily summaries (counts only) are kept until history is deleted.
   */
  retentionDays: 7 | 30 | 90;
  /**
   * 'minimal' stores only category, confidence, timings, session and a keyed
   * pseudonym of the reel — no captions, hashtags, audio or creators.
   */
  collectionMode: 'standard' | 'minimal';
  mediaAnalysis: boolean;
  classificationMode: 'local-rules' | 'local-ml';
  patternWindowSize: number; // e.g. 15
  patternDominantThreshold: number; // e.g. 0.6
  patternBaselineMultiplier: number; // e.g. 1.5 — how far above baseline counts as anomalous
  sessionGapThresholdMs: number; // e.g. 120000 (2 min)
  watchedCategories: string[]; // categories eligible to trigger intervention
  interventionLevels: {
    notifyAfterStreak: number;
    overlayAfterStreak: number;
    blockAfterStreak: number;
    blockCooldownMs: number;
  };
}

export interface ClassificationResult {
  candidates?: CandidateSummary;
  details?: ClassificationDetails;
  analysis?: ReelAnalysis;
  category: string;
  confidence: number;
  subtags: string[];
}

/**
 * One pattern-detection decision, recorded whether or not it fired.
 *
 * Near-misses are the useful half: reviewing a week of these is how you tell
 * whether the thresholds are set sensibly before letting anything act on
 * them. Every input behind the decision is stored so a log line can be
 * understood later without re-deriving it.
 */
export interface DetectionLogEntry {
  id: string;
  /** When this outcome first began. */
  at: number;
  /** Most recent check that produced the same outcome. */
  lastAt: number;
  /**
   * Consecutive checks that produced this same outcome.
   *
   * Detection runs on every reel, and at a real scrolling pace that is a dozen
   * checks a minute. Collapsing an unbroken run into one row is what keeps the
   * log reviewable over a week instead of over eight minutes.
   */
  occurrences: number;
  sessionId: string;
  detected: boolean;
  category: string | null;
  share: number;
  baselineShare: number;
  ratio: number;
  windowSample: number;
  chargedSample: number;
  baselineSample: number;
  streak: number;
  /** Reels of the category anywhere in the window. Absent on rows before 2.0. */
  windowCount?: number;
  /** Of the last five classified reels, how many were the category. Absent before 1.5. */
  recentCount?: number;
  reason: string | null;
  /** Which rule fired: 'dominance', or null when none did. */
  trigger: string | null;
  /**
   * Multiplicity-adjusted concentration p-value (see patterns.ts). Absent on
   * rows logged before the significance gate existed, null when not tested.
   */
  pValue?: number | null;
  /**
   * Estimated clustering of the session's categories (0–0.8) that discounted
   * the significance test. Absent on older rows, null when not tested.
   */
  clustering?: number | null;
  /**
   * The same category's share over a much longer horizon than the one the
   * decision used.
   *
   * Logged, never acted on. Close to `baselineShare` means a stable diet;
   * far below it means the diet shifted recently — the difference between
   * someone who has always watched sad content and someone sliding into it,
   * which the short baseline absorbs within about a week and therefore
   * cannot distinguish. See LONG_BASELINE_DAYS in background/detect.ts.
   */
  baselineShareLong: number;
  /**
   * Reels per second across the window at the moment of the check.
   *
   * Logged, never acted on. Whether pace should be allowed to trigger anything
   * is a real question, and the honest way to answer it is to record it beside
   * the decisions for a couple of weeks and look — the same discipline that
   * keeps intervention behind a week of log review.
   */
  pacePerSec: number;
  /**
   * Local hour, 0–23. Also logged only. The obvious next hypothesis is that
   * late-night scrolling is different, and a per-hour baseline needs months of
   * data; this field is what makes it cheap to check before building one.
   */
  hourOfDay: number;
  /** Whether intervention rules allowed an attempt, before delivery was tried. */
  wouldHaveActed: boolean;
}

/**
 * One interruption, and what the user did about it.
 *
 * Separate from the detection log because they answer different questions.
 * The detection log is "was the reading right"; this is "did saying something
 * help" — and a tool that interrupts people has no business assuming the
 * answer. If a week of these shows every overlay bypassed within two seconds
 * and the session continuing regardless, the honest conclusion is that the
 * interruption is costing attention and buying nothing.
 */
export interface InterventionLogEntry {
  repetition?: boolean;
  id: string;
  at: number;
  sessionId: string;
  level: InterventionLevel;
  /** Confirmed delivery time. Undefined on legacy rows; null if delivery failed. */
  deliveredAt?: number | null;
  /** Where it was delivered. Absent on rows from before 2.0 (desktop for notify, page otherwise). */
  channel?: 'page' | 'desktop';
  /**
   * Where the reminder is in its lifecycle (see notification-health.ts):
   * requested → api-accepted (desktop: Chrome took it, the system may have
   * hidden it) or rendered (the page confirmed it) → one terminal state.
   * `outcome` stays the person's answer; this is what happened to delivery.
   * Absent on rows from before 2.0.
   */
  deliveryState?: DeliveryState;
  /** Why it failed, was cancelled or expired, or why desktop delivery was not used. */
  deliveryReason?: DeliveryReason | null;
  /** The content pattern that prompted it. Never a claim about the person. */
  category: string | null;
  streak: number;
  share: number;
  ratio: number;
  /**
   * What happened next.
   *
   * `accepted` — took the break. `bypassed` — dismissed and kept scrolling.
   * `pending` until one of those is known, which also covers the interruption
   * never being delivered and the tab closing with it still up. Those were
   * briefly a fourth state, `ignored`, with nothing able to produce it: the
   * page going away is precisely the case where no message gets sent, so
   * nothing is left to distinguish it from a prompt still waiting.
   */
  outcome: 'pending' | 'accepted' | 'bypassed';
  /** When the user responded, if they did. */
  respondedAt: number | null;
  /**
   * When the break this prompted actually began, if one did.
   *
   * Null means no break was taken — either the prompt was dismissed, or it
   * was never answered. Only `accepted` produces a value here.
   */
  breakStartedAt: number | null;
  /**
   * When the user chose to end the break early, from the reminder.
   *
   * The closest thing to an observed signal in this record: everything else is
   * which button was pressed on the prompt itself. Returning to the feed and
   * keeping the break is deliberately NOT counted here — bouncing off the
   * reminder is the break working.
   *
   * The known gap: closing the tab on the reminder sends nothing, so that
   * break reads as held. Fixing it needs a signal from a page that is going
   * away, which is exactly when a message is least likely to arrive.
   */
  breakEndedEarlyAt: number | null;
}

// What the content script sends: everything except the classification
// fields, which the background worker fills in.
export type NewReelEvent = Omit<
  ReelEvent,
  'category' | 'categoryConfidence' | 'subtags' | 'review' | 'classificationDetails' | 'analysis'
>;
