import { engineName, isModelEngine } from '@shared/engines.js';
import { effectiveCategory, isPersonLabel } from '@shared/review.js';
import { ReelReview } from './ReelReview.js';
// One scrolling session at a time, with the reels in the order they came.
//
// The other views aggregate; this one deliberately does not. Detection acts on
// runs — an unbroken stretch of one register — and a run is invisible in any
// summary, because a session that was 40% sad reads the same whether that was
// spread evenly or arrived as twelve in a row. The strip is the only place
// that distinction is visible, which makes it the view for answering "was the
// log right about this session".
//
// Reels are equal-width cells rather than scaled by watch time. Width by
// duration turns the strip into a chart about dwell, and buries the thing it
// is for: a run of twelve reels should look like twelve cells regardless of
// how long each was held.

import { useCallback, useRef, useState } from 'react';
import { send } from '@shared/client.js';
import { displayCategory, formatDuration, formatTimestamp } from '@shared/format.js';
import { describeEvent, diagnoseReel, explainAnalysis, inputNotes, STATUS_LABELS } from '@shared/analysis.js';
import { colorForCategory, UNCLASSIFIED_COLOR } from '@shared/palette.js';
import { UNCLASSIFIED } from '@shared/aggregation.js';
import { TOPICS_BAND, type SessionSummary } from '@shared/insights.js';
import type { ReelEvent } from '@shared/types.js';

interface Props {
  sessions: SessionSummary[];
}

const BAND_COLORS: Record<string, string> = {
  [TOPICS_BAND]: '#8a8a95',
  [UNCLASSIFIED]: UNCLASSIFIED_COLOR,
};

/**
 * The summary bar pools topics into one band; the strip does not.
 *
 * Deliberate, and the reason is the difference between the two shapes. Twenty
 * one colours stacked in an eight-pixel bar is a texture, but the strip is a
 * sequence of discrete cells with a tooltip each — there, telling `food` from
 * `music` is exactly what a reader wants, and pooling them would hide that a
 * "topic stretch" was really one creator's cooking videos.
 */
function colorFor(key: string): string {
  return BAND_COLORS[key] ?? colorForCategory(key);
}

/**
 * Whether to describe picture, speech and model work for these Reels. The
 * normal build does none, so it stays quiet unless an experimental build
 * saved some earlier.
 */
const usedRecognition = (reels: ReelEvent[]): boolean =>
  __DOOMSCROLL_MODEL__ || reels.some((r) => r.mediaReport || isModelEngine(r.classificationDetails?.engine));

/** "sad ×6, joyful ×1, …": the order and runs a colour strip shows, as text. */
export function describeRuns(reels: ReelEvent[], max = 40): string {
  const runs: { key: string; length: number }[] = [];
  for (const reel of reels) {
    const key = effectiveCategory(reel) ?? UNCLASSIFIED;
    const last = runs[runs.length - 1];
    if (last && last.key === key) last.length++;
    else runs.push({ key, length: 1 });
  }
  const shown = runs.slice(0, max).map((run) => `${labelFor(run.key)} ×${run.length}`);
  if (runs.length > max) shown.push(`and ${runs.length - max} more runs`);
  return `${reels.length} reels in the order seen: ${shown.join(', ')}`;
}

/** The session's largest bands, for a row whose mix is otherwise colour only. */
export function describeMix(bands: { key: string; count: number }[]): string {
  const top = [...bands].sort((a, b) => b.count - a.count).slice(0, 3);
  return top.length ? `Mostly ${top.map((b) => `${labelFor(b.key)} (${b.count})`).join(', ')}` : '';
}

function labelFor(key: string): string {
  if (key === TOPICS_BAND) return 'topics';
  return displayCategory(key);
}

/** The tooltip's second line: why this reel has (or lacks) its label. */
function analysisHint(reel: ReelEvent): string {
  const analysis = describeEvent(reel);
  const diagnosis = diagnoseReel(reel);
  if (diagnosis.kind === 'model-error') return diagnosis.text;
  const detail = [explainAnalysis(analysis), ...inputNotes(analysis)].join(' ');
  if (analysis.status === 'classified') {
    const parts = [
      analysis.topic && `topic: ${analysis.topic}`,
      analysis.tone && `tone: ${analysis.tone}`,
    ].filter(Boolean);
    return parts.length ? `${parts.join(' · ')}. ${detail}` : detail;
  }
  return `${STATUS_LABELS[analysis.status]}. ${detail}`;
}

/**
 * How much of the session could be analysed, and whether its text repeated.
 * Plain counts: a percentage of a small session claims more than it knows.
 */
export function describeUnderstanding(session: SessionSummary): string {
  const counts = session.analysis ?? {};
  const classified = counts.classified ?? 0;
  const unknown = session.reelCount - classified;
  const reasons = (Object.entries(counts) as [keyof typeof STATUS_LABELS, number][])
    .filter(([status, n]) => status !== 'classified' && n > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([status, n]) => `${STATUS_LABELS[status].toLowerCase()} ${n}`);
  let text = `Classified ${classified} of ${session.reelCount} reels.`;
  if (unknown > 0 && reasons.length) text += ` Not classified: ${reasons.join(', ')}.`;
  const similarity = session.similarity;
  if (!similarity) {
    text += ' Text similarity: not available (no comparable text).';
  } else if (similarity.longestSimilarRun >= 3) {
    text += ` Up to ${similarity.longestSimilarRun} reels in a row had closely matching text (experimental).`;
  } else {
    text += ' No long runs of closely matching text (experimental).';
  }
  const themes = session.themes ?? [];
  if (themes.length) {
    text += ` Repeated themes: ${themes.map((theme) => `${theme.label} (${theme.size} reels)`).join(', ')} (experimental).`;
  }
  const concentration = session.concentration;
  if (concentration) {
    const kinds = Math.max(1, Math.round(concentration.effectiveCategories));
    text += ` Most common label: ${concentration.topCategory}, ${concentration.classified ? Math.round(concentration.topShare * 100) : 0}% of ${concentration.classified} reels with a recognised label; about ${kinds} kind${kinds === 1 ? '' : 's'} of content in all.`;
  }
  return text;
}

/** First line of a caption, trimmed — the strip's tooltip, not a reader. */
function captionHint(event: ReelEvent): string {
  const line = (event.captionText ?? '').split('\n')[0]?.trim() ?? '';
  if (!line) return event.hashtags.length ? `#${event.hashtags.join(' #')}` : '(no text)';
  return line.length > 90 ? `${line.slice(0, 89)}…` : line;
}

export function Sessions({ sessions }: Props) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [reels, setReels] = useState<ReelEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  /**
   * Which session the strip is currently for, readable synchronously.
   *
   * Not the same as `openId`. The state value inside an async handler is the
   * one captured when the click happened, so a second expand could not tell
   * that it had been superseded — whichever fetch resolved LAST won, and
   * sessions differ enough in size that reads genuinely finish out of order.
   * Expanding a long session and then a short one left the short one open
   * displaying the long one's reels, silently and with no error.
   *
   * That is the worst place in the UI for it. This view exists to answer
   * "was the detection log right about this session", so showing a different
   * session's reels answers confidently about the wrong thing.
   */
  const wantedId = useRef<string | null>(null);

  const toggle = useCallback(async (id: string) => {
    if (wantedId.current === id) {
      wantedId.current = null;
      setOpenId(null);
      setReels([]);
      return;
    }
    // Fetched on expand rather than up front: a month of sessions is
    // thousands of reels, and almost none of them are ever looked at.
    wantedId.current = id;
    setOpenId(id);
    setLoading(true);
    setFailed(false);
    setReels([]);
    try {
      const fetched = await send('GET_SESSION_REELS', { sessionId: id });
      // Superseded while in flight. Drop it: the row it belongs to is closed,
      // and the open row is either already filled or still loading its own.
      if (wantedId.current !== id) return;
      setReels(fetched);
    } catch {
      if (wantedId.current !== id) return;
      // Without this the strip renders empty under a note explaining how to
      // read it, which says "this session had no reels" — a claim about the
      // data rather than about the fetch that failed.
      setFailed(true);
    } finally {
      // Guarded too: a slow loser resolving after the winner must not clear
      // the spinner the winner is still showing.
      if (wantedId.current === id) setLoading(false);
    }
  }, []);

  return (
    <div className="sessions">
      {sessions.map((session) => {
        const open = openId === session.id;
        return (
          <div className={`session${open ? ' is-open' : ''}`} key={session.id}>
            <button
              className="session-head"
              onClick={() => void toggle(session.id)}
              aria-expanded={open}
            >
              <span className="session-when">{formatTimestamp(session.startedAt)}</span>
              <span className="session-meta">
                {session.reelCount} reels · {formatDuration(session.totalDurationMs)}
              </span>
              <span className="sr-only">{describeMix(session.bands)}</span>
              <span className="session-mix" aria-hidden="true">
                {session.bands.map((band) => (
                  <span
                    key={band.key}
                    className="session-seg"
                    style={{ width: `${band.share * 100}%`, background: colorFor(band.key) }}
                  />
                ))}
              </span>
              {/* The finding, when there is one. Describes the run, not the
                  person who watched it. */}
              {session.longestRun && session.longestRun.length >= 3 ? (
                <span className="session-run">
                  {session.longestRun.length} × {session.longestRun.category} in a row
                </span>
              ) : (
                <span className="session-run is-quiet">no run</span>
              )}
            </button>

            {open && (
              <div className="session-body">
                <p className="session-understood">{describeUnderstanding(session)}</p>
                {loading ? (
                  <p className="empty">Loading</p>
                ) : failed ? (
                  <p className="empty">Couldn&rsquo;t load this session&rsquo;s reels.</p>
                ) : reels.length === 0 ? (
                  <p className="empty">
                    No reels remain for this session.
                  </p>
                ) : (
                  <>
                    {usedRecognition(reels) && <p className="session-understood">
                      Local analysis · Semantic model {reels.filter(r => (r.audit ? r.audit.semantic === 'ran' : r.mediaReport?.semantic === 'ran' || isModelEngine(r.classificationDetails?.engine))).length}
                      {' · '}OCR read {reels.filter(r => r.mediaReport?.ocr === 'read').length}
                      {' · '}Speech read {reels.filter(r => r.mediaReport?.speech === 'read').length}
                      {' · '}Sample reports {reels.filter(r => r.mediaReport).length}
                    </p>}
                    {reels.some(r => r.mediaReport || r.audit) && (
                      <details>
                        <summary>Recognition by Reel</summary>
                        <p>{usedRecognition(reels) && <>Hindi mode {reels.filter(r => r.mediaReport?.language === 'hi').length}{' · '}</>}
                          Captions recovered {reels.filter(r => r.captionRecovered).length}
                          {' · '}Still truncated {reels.filter(r => r.captionCompleteness === 'truncated').length}
                        </p>
                        <ol>
                          {reels.map((r, i) => (
                            <li key={r.id}>
                              Reel {i + 1} · {(r.audit ? r.audit.semantic === 'ran' : r.mediaReport?.semantic === 'ran' || isModelEngine(r.classificationDetails?.engine)) ? engineName(r.classificationDetails?.engine) : 'Rules'}
                              {usedRecognition(reels) && <>
                                {' · '}OCR {r.mediaReport?.ocr ?? 'unavailable'}
                                {' · '}Speech {r.mediaReport?.speech ?? 'unavailable'}
                              </>}
                              {r.mediaReport?.language && ` (${r.mediaReport.language})`}
                              {r.mediaReport?.sources?.length ? ` · Added ${r.mediaReport.sources.join('+')}` : ''}
                              {r.captionRecovered ? ' · Recovered' : r.captionCompleteness === 'truncated' ? ' · Partial' : ''}
                              {' · '}{STATUS_LABELS[describeEvent(r).status]}
                              {r.audit && <span> · {r.audit.worker} · classifier {r.audit.classifier} · {r.audit.state}
                                {' · '}Topic {r.audit.topic ?? 'unknown'} · Tone {r.audit.tone ?? 'none established'}
                                {' · '}{r.audit.reason}</span>}
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                    <p>
                      Review topics and emotional tone separately below. These are text
                      suggestions, not measured accuracy. Reviews stay on this device and are
                      included in Export reels. A label you give replaces the automatic one in
                      this view and in exports, marked &ldquo;your label&rdquo;. It does not teach the app, change daily
                      totals, or change past reminders.
                    </p>
                    {/* Minimal-mode reels kept no text or link, so there is nothing to review. */}
                    {reels
                      .filter((reel) => !reel.minimized)
                      .map((reel) => (
                        <ReelReview
                          key={reel.id}
                          reel={reel}
                          onSaved={(updated) =>
                            setReels((current) => current.map((r) => (r.id === updated.id ? updated : r)))
                          }
                        />
                      ))}
                    <div className="strip" role="img" aria-label={describeRuns(reels)}>
                      {reels.map((reel) => (
                        <span
                          key={reel.id}
                          className="strip-cell"
                          style={{ background: colorFor(effectiveCategory(reel) ?? UNCLASSIFIED) }}
                          title={
                            `${labelFor(effectiveCategory(reel) ?? UNCLASSIFIED)}` +
                            `${isPersonLabel(reel) ? ' (your label)' : ''} · ` +
                            `${formatDuration(reel.watchDurationMs)}` +
                            `${reel.authorHandle ? ` · @${reel.authorHandle}` : ''}\n` +
                            `${analysisHint(reel)}\n` +
                            captionHint(reel)
                          }
                        />
                      ))}
                    </div>
                    <p className="strip-note">
                      Each cell is one reel, in the order you saw them — a run shows up as a
                      block of one colour. Hover a cell for its caption; the same order is
                      read out as text to screen readers.
                    </p>
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
