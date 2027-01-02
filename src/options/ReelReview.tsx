import { useEffect, useRef, useState } from 'react';
import { classifyDimensions } from '@shared/classifier.js';
import { TOPIC_CATEGORIES, CHARGED_CATEGORIES } from '@shared/taxonomy.js';
import { send } from '@shared/client.js';
import type { ReelEvent } from '@shared/types.js';
import { isPublishedShortcode } from '@shared/measurement.js';
import { describeEvent, diagnoseReel, explainAnalysis, inputNotes } from '@shared/analysis.js';

export function ReelReview({ reel, onSaved }: { reel: ReelEvent; onSaved?: (updated: ReelEvent) => void }) {
  const predicted = reel.classificationDetails ?? classifyDimensions(reel);
  const analysis = describeEvent(reel);
  const diagnosis = diagnoseReel(reel);
  const [topic, setTopic] = useState(reel.review?.topic ?? (reel.review?.topicAbstention === 'other' ? '__other' : ''));
  const [tone, setTone] = useState(reel.review?.tone ?? (reel.review?.toneAbstention === 'other' ? '__other' : ''));
  const [status, setStatus] = useState(reel.review ? 'Saved review' : '');
  const [busy, setBusy] = useState(false);
  const [labelShown, setLabelShown] = useState(false);
  const showsLabel = labelShown || status === 'Saved review';
  const label = useRef<HTMLParagraphElement>(null);
  // The pressed button is gone; continue at what it showed.
  useEffect(() => {
    if (labelShown) label.current?.focus();
  }, [labelShown]);
  async function save() {
    setBusy(true);
    try {
      const updated = await send('REVIEW_REEL', { id: reel.id,
        topic: topic === '__other' ? null : topic || null, tone: tone === '__other' ? null : tone || null,
        topicAbstention: topic === '__other' ? 'other' : 'unsure',
        toneAbstention: tone === '__other' ? 'other' : 'unsure',
        labelShown,
      });
      setStatus('Saved review');
      onSaved?.(updated);
    } catch {
      setStatus('Could not save. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <details className="reel-review">
      <summary>
        {reel.authorHandle ? `@${reel.authorHandle}: ` : ''}
        {(reel.captionText || 'No caption').slice(0, 100)}
      </summary>
      {reel.mediaReport && <p>OCR {reel.mediaReport.ocr} · Speech {reel.mediaReport.speech}</p>}
      <p>{reel.captionText}</p>
      <p>
        Hashtags: {reel.hashtags.join(' ') || 'None'} · Audio: {reel.audioName || 'Unknown'}
        {/* Facts about the inputs only; the prediction stays hidden until asked for or reviewed. */}
        {inputNotes(analysis).length > 0 && (
          <span className="analysis-note">{inputNotes(analysis).join(' ')}</span>
        )}
      </p>
      {(isPublishedShortcode(reel.reelShortcode) || /^[A-Za-z0-9_-]{5}$/.test(reel.reelShortcode)) && (
        <a
          href={`https://www.instagram.com/reel/${reel.reelShortcode}/`}
          target="_blank"
          rel="noreferrer"
        >
          Watch reel to review
        </a>
      )}
      <p>
        Engine: {reel.classificationDetails?.engine ?? 'local-rules'}{' '}
        {reel.classificationDetails?.status === 'fallback'
          ? '(model unavailable; rules fallback)'
          : ''}
      </p>
      {/* Only what does not depend on the result: a model failure, or a reel
          with no text at all. Whether the classifier named a label or
          abstained is a prediction, and stays hidden until the person asks
          for it or saves a review (input facts are already listed above). */}
      {(diagnosis.kind === 'model-error' || analysis.status === 'missing-metadata') && (
        <p className="analysis-note">{diagnosis.text}</p>
      )}
      {/* Hidden at first, so a review can be an independent judgement. Looking
          first is fine, and the review is then marked as made with it shown. */}
      {!showsLabel && (
        <button className="link" type="button" onClick={() => setLabelShown(true)}>
          Show Doomscroll&rsquo;s label and why
        </button>
      )}
      {showsLabel && <p ref={label} tabIndex={-1}>
        Suggested topic: <strong>{predicted.topic ?? 'Uncertain'}</strong> · Suggested tone:{' '}
        <strong>{predicted.tone ?? 'Uncertain'}</strong>
        <span className="analysis-note">{explainAnalysis(analysis)}</span>
      </p>}
      <p>Review after watching. Choose “Other” when the label you need is missing.</p>
      <label>
        Correct topic{' '}
        <select
          value={topic}
          disabled={busy}
          onChange={(e) => {
            setTopic(e.target.value);
            setStatus('Unsaved');
          }}
        >
          <option value="">Unsure</option>
          <option value="__other">Other</option>
          {TOPIC_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>{' '}
      <label>
        Correct tone{' '}
        <select
          value={tone}
          disabled={busy}
          onChange={(e) => {
            setTone(e.target.value);
            setStatus('Unsaved');
          }}
        >
          <option value="">Unsure</option>
          <option value="__other">Other</option>
          {CHARGED_CATEGORIES.map((c) => (
            <option key={c}>{c}</option>
          ))}
        </select>
      </label>{' '}
      <button className="action" disabled={busy} onClick={() => void save()}>
        {busy ? 'Saving…' : 'Save review'}
      </button>
      <span role="status"> {status}</span>
    </details>
  );
}
