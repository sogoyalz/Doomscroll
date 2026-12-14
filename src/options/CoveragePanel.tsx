// What Doomscroll could and could not understand across stored history.
//
// The answer to "why do so many reels have no tags": separates reels with
// nothing to read from cut-off captions, unfamiliar topics, weak evidence and
// unsupported languages. Counts only; no text.

import { STATUS_LABELS, ANALYSIS_STATUSES, type CoverageReport } from '@shared/analysis.js';
import { formatPercent } from '@shared/format.js';

export function CoveragePanel({ coverage }: { coverage: CoverageReport | null }) {
  if (!coverage || coverage.total === 0) return null;
  const { total, status, tone, inputs, scripts } = coverage;
  const share = (n: number) => `${n} (${formatPercent(n / total)})`;
  return (
    <section className="section" aria-labelledby="coverage-heading">
      <h2 className="section-label" id="coverage-heading">
        What Doomscroll could understand
      </h2>
      <p className="section-note">
        Across {total} stored reels. Only the reel&rsquo;s own text is read (caption, hashtags,
        soundtrack title); reels without text cannot be classified. These are counts of what was
        available, not a measure of accuracy.
        {coverage.pending > 0 &&
          ` ${coverage.pending} older reels are still being re-read after an update and are not counted yet.`}
      </p>
      <table className="log">
        <thead>
          <tr>
            <th>Result</th>
            <th className="num">Reels</th>
          </tr>
        </thead>
        <tbody>
          {ANALYSIS_STATUSES.filter((s) => status[s] > 0).map((s) => (
            <tr key={s}>
              <td>{STATUS_LABELS[s]}</td>
              <td className="num">{share(status[s])}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <dl className="facts">
        <dt>Emotional tone</dt>
        <dd>
          detected {tone.detected} · none found in the full text {tone['none-detected']} · unknown{' '}
          {tone.unknown}
        </dd>
        <dt>Missing inputs</dt>
        <dd>
          no caption {inputs.captionMissing} · caption cut off {inputs.captionTruncated} · emoji
          only {inputs.emojiOnly} · no hashtags {inputs.noHashtags} · no audio name{' '}
          {inputs.noAudio}
        </dd>
        <dt>Writing system</dt>
        <dd>
          Latin {scripts.latin} (romanised Hindi {coverage.hinglish}) · Devanagari{' '}
          {scripts.devanagari} · mixed {scripts.mixed} · other {scripts.other} · none{' '}
          {scripts.none}
          {scripts.unknown > 0 && ` · not recorded (minimal mode) ${scripts.unknown}`}
        </dd>
      </dl>
    </section>
  );
}
