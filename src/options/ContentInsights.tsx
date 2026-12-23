// PROTOTYPE (roadmap B18). Not imported by the extension: it waits for the
// recognition branch to store contract records. See docs/content-insights.md.

import { useId, useRef, useState } from 'react';
import {
  CORRECTABLE, effective, FORMATS, groupOf, LANGUAGES, TONES, TOPIC_GROUPS, TOPIC_NAMES,
  type ContentRecord, type FormatId, type ToneId, type TopicGroup, type TopicId, type UnknownReason,
} from '@shared/content-contract.js';
import type { Axis, ContentSummary, TopicKey } from '@shared/content-summary.js';
import { formatDuration, formatPercent } from '@shared/format.js';

const GROUP_NAMES: Record<TopicGroup, string> = {
  knowledge: 'Knowledge', entertainment: 'Entertainment', active: 'Sport & health', living: 'Everyday life', people: 'People', other: 'Other',
};
const TONE_NAMES: Record<ToneId, string> = {
  'none-evident': 'No particular tone', humorous: 'Humorous', uplifting: 'Uplifting', romantic: 'Romantic', sad: 'Sad',
  breakup: 'Breakup', anxious: 'Anxious', angry: 'Angry', other: 'Another tone',
};
const LANGUAGE_NAMES: Record<(typeof LANGUAGES)[number], string> = {
  en: 'English', 'hi-deva': 'Hindi', 'hi-latn': 'Hindi in Latin letters', mixed: 'Mixed', other: 'Another language', none: 'No words',
};
export const WHY_UNKNOWN: Record<UnknownReason, string> = {
  'not-measured': 'Not looked at when this was saved',
  'not-analyzed': 'Saved in minimal mode, without a reason',
  'no-text': 'No caption or hashtags to read',
  'incomplete-text': 'Instagram cut the caption off',
  'unsupported-language': 'Language not supported yet',
  'not-recognized': 'Text read, but no known subject found',
  'weak-evidence': 'Only a weak hint',
  'conflicting-evidence': 'Hints pointed in different directions',
  'no-clear-subject': 'No clear subject',
  'person-unsure': 'You were not sure',
};
const plain = (id: string) => id.charAt(0).toUpperCase() + id.slice(1).replaceAll('-', ' ');
const topicName = (key: TopicKey) =>
  key.startsWith('group:') ? `${GROUP_NAMES[key.slice(6) as TopicGroup]} (no closer match)` : TOPIC_NAMES[key as TopicId];

function AxisTable<K extends string>({ title, axis, total, name, note }: {
  title: string; axis: Axis<K>; total: number; name: (key: K) => string; note?: string;
}) {
  const id = useId();
  const row = (key: string, label: string, views: number, watchMs: number, gap: boolean) => (
    <tr key={key} className={gap ? 'gap' : undefined}>
      <th scope="row">{label}<span className="share" aria-hidden="true" style={{ width: `${(views / total) * 100}%` }} /></th>
      <td className="num">{views}</td>
      <td className="num">{formatDuration(watchMs)}</td>
    </tr>
  );
  return (
    <section className="section" aria-labelledby={id}>
      <h2 className="section-label" id={id}>{title}</h2>
      <p className="section-note">
        {axis.knownViews === 0
          ? 'Doomscroll has no answer here yet.'
          : `Known for ${axis.knownViews} of ${total} views (${formatPercent(axis.knownViews / total)}).`}
        {note && ` ${note}`}
      </p>
      <table className="log insight">
        <thead><tr><th scope="col">{title}</th><th scope="col" className="num">Views</th><th scope="col" className="num">Watched</th></tr></thead>
        {axis.known.length > 0 && <tbody>{axis.known.map((r) => row(r.key, name(r.key), r.views, r.watchMs, false))}</tbody>}
        {axis.unknown.length > 0 && (
          <tbody>
            <tr><th scope="rowgroup" colSpan={3} className="gap-head">Unknown: {axis.unknownViews}</th></tr>
            {axis.unknown.map((r) => row(r.key, WHY_UNKNOWN[r.key], r.views, r.watchMs, true))}
          </tbody>
        )}
      </table>
    </section>
  );
}

export function ContentInsights({ summary }: { summary: ContentSummary }) {
  if (summary.views === 0) return <p className="section-note">Nothing recorded yet. Watch a few Reels and come back.</p>;
  return (
    <>
      <section className="section" aria-label="Totals">
        <dl className="facts">
          <dt>Watched</dt><dd>{formatDuration(summary.watchMs)}</dd>
          <dt>Views</dt><dd>{summary.views}</dd>
          <dt>Different Reels</dt>
          <dd>{summary.uniqueReels}{summary.unidentified > 0 && ` (${summary.unidentified} views had no Reel ID, so they are not included)`}</dd>
          <dt>Corrected by you</dt><dd>{summary.corrected}</dd>
        </dl>
        <p className="section-note">
          Labels describe the Reels, not you. They come from the text on the page and can be wrong.
        </p>
      </section>
      <AxisTable title="Topic" axis={summary.topic} total={summary.views} name={topicName} note="Each view has one main topic." />
      {summary.alsoAbout.length > 0 && (
        <p className="section-note">
          Also mentioned, not counted above: {summary.alsoAbout.map((r) => `${TOPIC_NAMES[r.key]} (${r.views})`).join(', ')}.
        </p>
      )}
      <AxisTable title="Tone" axis={summary.tone} total={summary.views} name={(k) => TONE_NAMES[k]} />
      <AxisTable title="Format" axis={summary.format} total={summary.views} name={(k: FormatId) => plain(k)} />
      <AxisTable title="Language" axis={summary.language} total={summary.views} name={(k) => LANGUAGE_NAMES[k]} />
    </>
  );
}

type Correction = ContentRecord['correction'];
const person = { score: null, calibrated: false };

type Change = { topic?: TopicId | 'unsure'; also?: TopicId | 'nothing'; tone?: ToneId | 'unsure'; format?: FormatId | 'unsure' };

/** Adds one decision to what a person already decided. Every other axis stays as it was, automatic ones included. */
export function correct(record: ContentRecord, change: Change): Correction {
  const unsure = { status: 'unknown', reason: 'person-unsure' } as const;
  const next: NonNullable<Correction> = { original: null, ...record.correction };
  if (change.topic) {
    next.topic = change.topic === 'unsure' ? unsure
      : { status: 'known', group: groupOf(change.topic), topic: change.topic, secondary: [], ...person };
  }
  const { topic } = effective({ ...record, correction: next });
  if (change.also && topic.status === 'known') {
    next.topic = { ...topic, secondary: change.also === 'nothing' || change.also === topic.topic ? [] : [change.also], ...person };
  }
  if (change.tone) next.tone = change.tone === 'unsure' ? unsure : { status: 'known', tone: change.tone, ...person };
  if (change.format) next.format = change.format === 'unsure' ? unsure : { status: 'known', format: change.format, ...person };
  return next;
}

/** Saves as soon as something is chosen. Undo goes back one step. */
export function LabelCorrection({ record, title, onChange }: {
  record: ContentRecord; title: string; onChange: (correction: Correction) => Promise<void>;
}) {
  const [undo, setUndo] = useState<{ to: Correction } | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const topicBox = useRef<HTMLSelectElement>(null);
  const { topic, tone, format } = effective(record);
  const checked = CORRECTABLE.filter((axis) => record.correction?.[axis]);
  const topicValue = topic.status === 'known' ? topic.topic ?? '' : topic.reason === 'person-unsure' ? 'unsure' : '';
  const toneValue = tone.status === 'known' ? tone.tone : tone.reason === 'person-unsure' ? 'unsure' : '';

  async function save(next: Correction, back: { to: Correction } | null, done: string) {
    if (busy) return;
    setBusy(true);
    try {
      await onChange(next);
      setUndo(back);
      setStatus(done);
      // The button that was pressed is gone; keep keyboard users in place.
      if (!back) topicBox.current?.focus();
    } catch {
      setStatus('Could not save. Nothing was changed.');
    } finally {
      setBusy(false);
    }
  }
  const formatValue = format.status === 'known' ? format.format : format.reason === 'person-unsure' ? 'unsure' : '';
  const topics = (Object.keys(TOPIC_GROUPS) as TopicGroup[]).map((group) => (
    <optgroup key={group} label={GROUP_NAMES[group]}>
      {TOPIC_GROUPS[group].map((id) => <option key={id} value={id}>{TOPIC_NAMES[id]}</option>)}
    </optgroup>
  ));
  const choose = (change: Change) => void save(correct(record, change), { to: record.correction }, 'Saved.');

  return (
    <fieldset className="correction" aria-busy={busy}>
      <legend>{title}</legend>
      <p className="fine">
        {checked.length ? `Corrected by you: ${checked.join(', ')}.` : 'Automatic labels.'}
        {topic.status === 'unknown' && ` Why no topic? ${WHY_UNKNOWN[topic.reason]}.`}
        {tone.status === 'unknown' && ` Why no tone? ${WHY_UNKNOWN[tone.reason]}.`}
      </p>
      <label>Topic{' '}
        <select ref={topicBox} value={topicValue} onChange={(e) => choose({ topic: e.target.value as TopicId | 'unsure' })}>
          <option value="" disabled>{topic.status === 'known' ? `${GROUP_NAMES[topic.group]} (no closer match)` : 'Unknown'}</option>
          <option value="unsure">I am not sure</option>
          {topics}
        </select>
      </label>{' '}
      {topic.status === 'known' && topic.topic && (
        <label>Also about{' '}
          <select value={topic.secondary[0] ?? 'nothing'} onChange={(e) => choose({ also: e.target.value as TopicId | 'nothing' })}>
            <option value="nothing">Nothing else</option>
            {topics}
          </select>
        </label>
      )}{' '}
      <label>Tone{' '}
        <select value={toneValue} onChange={(e) => choose({ tone: e.target.value as ToneId | 'unsure' })}>
          <option value="" disabled>Unknown</option>
          <option value="unsure">I am not sure</option>
          {TONES.map((id) => <option key={id} value={id}>{TONE_NAMES[id]}</option>)}
        </select>
      </label>{' '}
      <label>Format{' '}
        <select value={formatValue} onChange={(e) => choose({ format: e.target.value as FormatId | 'unsure' })}>
          <option value="" disabled>Unknown</option>
          <option value="unsure">I am not sure</option>
          {FORMATS.map((id) => <option key={id} value={id}>{plain(id)}</option>)}
        </select>
      </label>{' '}
      {undo && <button className="link" type="button" onClick={() => void save(undo.to, null, 'Undone.')}>Undo</button>}
      <span role="status"> {status}</span>
    </fieldset>
  );
}
