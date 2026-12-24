// Does a higher confidence mean a more accurate label, and what does
// abstaining cost? Measured, not assumed.
//
// Usage: node scripts/selective-accuracy.mjs <benchmark.json | export.csv>
//
// Benchmark files carry gold labels. A CSV export is scored only on rows a
// person reviewed (blind review or correction); unreviewed rows are ignored.
// Runs locally on a file the person already has. Nothing is uploaded and no
// captions are printed.
//
// The confidence is the rules' heuristic score (strength × separation). It is
// documented as not a probability; this script is how that claim is checked
// once labelled data exists. Below 100 labelled reels the numbers are
// reported with a warning and should not be used to change any threshold.
import { readFileSync } from 'node:fs';
import { loadModule, readRecords } from './lib/sheet.mjs';
import { expectedCalibrationError, riskCoverage, wilson } from './lib/metrics.mjs';

const file = process.argv[2];
if (!file) {
  console.error('Usage: node scripts/selective-accuracy.mjs <benchmark.json | export.csv>');
  process.exit(1);
}
const C = await loadModule('src/shared/classifier.ts');
const A = await loadModule('src/shared/analysis.ts');

function rows() {
  if (file.endsWith('.json')) {
    return JSON.parse(readFileSync(file, 'utf8')).map((x) => ({
      input: { captionText: x.captionText ?? null, hashtags: x.hashtags ?? [], audioName: x.audioName ?? null },
      gold: x.category ?? null,
    }));
  }
  return readRecords(file)
    .filter((r) => r.reviewTopic || r.reviewTone)
    .map((r) => ({
      input: {
        captionText: r.captionText || null,
        hashtags: r.hashtags ? r.hashtags.split(' ').filter(Boolean) : [],
        audioName: r.audioName || null,
        screenText: r.screenText || null,
        captionCompleteness:
          r.captionCompleteness && r.captionCompleteness !== 'unknown' ? r.captionCompleteness : undefined,
      },
      // The stored label's convention: a tone wins over a topic.
      gold: r.reviewTone && r.reviewTone !== 'none' ? r.reviewTone : r.reviewTopic,
    }));
}

const data = rows();
const answered = [];
const abstained = {};
for (const { input, gold } of data) {
  const result = C.classify(input);
  if (!result || result.category === 'neutral') {
    const status = A.analyze(input).status;
    abstained[status] = (abstained[status] ?? 0) + 1;
    // A neutral gold label answered as neutral is correct, not an abstention.
    if (result?.category === 'neutral' && gold === 'neutral') {
      answered.push({ confidence: result.confidence, correct: true });
      abstained[status]--;
      if (!abstained[status]) delete abstained[status];
    }
    continue;
  }
  answered.push({ confidence: result.confidence, correct: result.category === gold });
}

const total = data.length;
const correct = answered.filter((item) => item.correct).length;
const calibration = expectedCalibrationError(answered);
console.log(
  JSON.stringify(
    {
      file,
      labelled: total,
      warning: total < 100 ? 'Fewer than 100 labelled reels: indicative only. Do not change thresholds from this.' : null,
      answered: answered.length,
      coverage: total ? answered.length / total : null,
      accuracyWhenAnswered: answered.length ? correct / answered.length : null,
      accuracyWhenAnsweredCI95: answered.length ? wilson(correct, answered.length) : null,
      abstainedByStatus: abstained,
      riskCoverage: riskCoverage(answered, total),
      expectedCalibrationError: calibration?.ece ?? null,
      calibrationBins: calibration?.bins ?? [],
    },
    null,
    2,
  ),
);
