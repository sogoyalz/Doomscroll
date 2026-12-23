// Totals for the content dashboard, from contract records. Counts only, no text.
//
// Every view lands in exactly one row of each table, or in that table's
// unknown rows, so the rows always add up to the number of views. Secondary
// topics are kept apart for that reason: they are extra mentions, not views.

import {
  effective, UNKNOWN_REASONS,
  type ContentRecord, type FormatId, type LanguageId, type ToneId, type TopicGroup, type TopicId, type Unknown, type UnknownReason,
} from './content-contract.js';
import { uniqueIdentity } from './measurement.js';

export interface SummaryItem {
  record: ContentRecord;
  watchMs: number;
  reelShortcode: string;
}
export interface Row<K extends string> {
  key: K;
  views: number;
  watchMs: number;
}
export interface Axis<K extends string> {
  known: Row<K>[];
  unknown: Row<UnknownReason>[];
  knownViews: number;
  unknownViews: number;
}
/** `group:x` means only the broad group is supported, which is an answer of its own. */
export type TopicKey = TopicId | `group:${TopicGroup}`;

export interface ContentSummary {
  views: number;
  watchMs: number;
  uniqueReels: number;
  /** Views whose Reel has no usable ID, so they are not in uniqueReels. */
  unidentified: number;
  corrected: number;
  topic: Axis<TopicKey>;
  tone: Axis<ToneId>;
  format: Axis<FormatId>;
  language: Axis<LanguageId>;
  /** Views that mention a topic besides their main one. Not part of any total. */
  alsoAbout: { key: TopicId; views: number }[];
}

function axis<K extends string>() {
  const known = new Map<K, Row<K>>();
  const missing = new Map<UnknownReason, Row<UnknownReason>>();
  const put = <T extends string>(rows: Map<T, Row<T>>, key: T, watchMs: number) => {
    const row = rows.get(key);
    if (row) { row.views++; row.watchMs += watchMs; } else rows.set(key, { key, views: 1, watchMs });
  };
  return {
    add(decision: { status: 'known' } | Unknown, key: () => K, watchMs: number) {
      if (decision.status === 'known') put(known, key(), watchMs);
      else put(missing, decision.reason, watchMs);
    },
    done(): Axis<K> {
      const rows = [...known.values()].sort((a, b) => b.views - a.views || (a.key < b.key ? -1 : 1));
      const gaps = UNKNOWN_REASONS.flatMap((reason) => missing.get(reason) ?? []);
      const total = (list: { views: number }[]) => list.reduce((sum, row) => sum + row.views, 0);
      return { known: rows, unknown: gaps, knownViews: total(rows), unknownViews: total(gaps) };
    },
  };
}

export function summarize(items: Iterable<SummaryItem>): ContentSummary {
  const topic = axis<TopicKey>(), tone = axis<ToneId>(), format = axis<FormatId>(), language = axis<LanguageId>();
  const reels = new Set<string>();
  const also = new Map<TopicId, number>();
  let views = 0, watchMs = 0, unidentified = 0, corrected = 0;
  for (const item of items) {
    const labels = effective(item.record);
    views++;
    watchMs += item.watchMs;
    if (item.record.correction) corrected++;
    const id = uniqueIdentity(item.reelShortcode);
    if (id) reels.add(id); else unidentified++;
    const { topic: t, tone: n, format: f, language: l } = labels;
    topic.add(t, () => t.status === 'known' ? t.topic ?? `group:${t.group}` : 'other', item.watchMs);
    tone.add(n, () => n.status === 'known' ? n.tone : 'other', item.watchMs);
    format.add(f, () => f.status === 'known' ? f.format : 'other', item.watchMs);
    language.add(l, () => l.status === 'known' ? l.language : 'other', item.watchMs);
    if (t.status === 'known') {
      for (const key of new Set(t.secondary)) if (key !== t.topic) also.set(key, (also.get(key) ?? 0) + 1);
    }
  }
  return {
    views, watchMs, uniqueReels: reels.size, unidentified, corrected,
    topic: topic.done(), tone: tone.done(), format: format.done(), language: language.done(),
    alsoAbout: [...also].map(([key, count]) => ({ key, views: count })).sort((a, b) => b.views - a.views || (a.key < b.key ? -1 : 1)),
  };
}
