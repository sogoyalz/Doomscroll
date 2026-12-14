// What Doomscroll could read, and what it then recognised, kept apart.
//
//   node scripts/coverage-report.mjs doomscroll-history.csv     # your own export
//   node scripts/coverage-report.mjs tests/fixtures/model/benchmark-holdout.json
//   node scripts/coverage-report.mjs <file> --json out.json
//
// Runs locally on a file you already have. Nothing is uploaded and nothing is
// written unless --json is given.
//
// Two different failures look the same on a dashboard ("unclassified"):
//
//   extraction: the reel offered nothing readable (no caption, no subject
//               hashtags, no audio title), or only part of it;
//   classification: there was readable text and the classifier still did not
//               name a topic or tone, or named the wrong one.
//
// This report counts them separately. Statuses are recomputed with the
// current classifier (src/shared/analysis.ts) from the exported caption,
// hashtags and audio, so old rows are scored by today's rules. Minimal-mode
// exports carry no caption text; those rows can only be counted from their
// stored status and are reported apart.
//
// "Misclassified" is measured ONLY against labels a person supplied: the
// review columns of an export, or the gold labels of a benchmark file.
// Without such labels the report says so rather than guessing.
import { readFileSync, writeFileSync } from 'node:fs';
import { loadModule, parseCSV, toObjects } from './lib/sheet.mjs';

const args = process.argv.slice(2);
const jsonAt = args.indexOf('--json');
const file = args.find((a, i) => !a.startsWith('--') && (jsonAt < 0 || i !== jsonAt + 1));
if (!file) {
  console.error('Usage: node scripts/coverage-report.mjs <export.csv | benchmark.json> [--json out.json]');
  process.exit(1);
}
const A = await loadModule('src/shared/analysis.ts');
const C = await loadModule('src/shared/classifier.ts');

function rowsOf(path) {
  const text = readFileSync(path, 'utf8');
  if (path.endsWith('.json')) {
    return JSON.parse(text).map((x) => ({
      captionText: x.captionText ?? null,
      hashtags: x.hashtags ?? [],
      audioName: x.audioName ?? null,
      gold: x.category ?? null,
      storedStatus: '',
      model: null,
    }));
  }
  return toObjects(parseCSV(text)).map((x) => {
    const reviewed = x.reviewTopic || x.reviewTone;
    return {
      captionText: x.captionText || null,
      hashtags: x.hashtags ? x.hashtags.split(' ').filter(Boolean) : [],
      audioName: x.audioName || null,
      screenText: x.screenText || null,
      captionCompleteness: x.captionCompleteness && x.captionCompleteness !== 'unknown' ? x.captionCompleteness : undefined,
      // A person's review: the tone wins when they gave one, as the stored label does.
      gold: reviewed ? (x.reviewTone && x.reviewTone !== 'none' ? x.reviewTone : x.reviewTopic) : null,
      storedStatus: x.analysisStatus ?? '',
      model: x.classificationEngine && x.classificationEngine !== 'local-rules' ? (x.modelTone || x.modelTopic || null) : null,
      minimal: !x.captionText && x.reelShortcode?.startsWith('p:'),
    };
  });
}

const rows = rowsOf(file);
const n = rows.length;
const pct = (k, d = n) => `${k}/${d}${d ? ` (${((100 * k) / d).toFixed(1)}%)` : ''}`;
const tally = (xs) => xs.reduce((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {});

const scored = [];
const minimal = [];
for (const row of rows) {
  if (row.minimal) {
    minimal.push(row);
    continue;
  }
  const input = {
    captionText: row.captionText,
    hashtags: row.hashtags,
    audioName: row.audioName,
    screenText: row.screenText ?? null,
    captionCompleteness: row.captionCompleteness,
  };
  const a = A.analyze(input);
  // The label the extension stores and acts on. analyze() also reports an
  // independent tone beside a topic, which is not the stored label.
  const category = C.classify(input)?.category ?? null;
  const label = category === 'neutral' ? null : category;
  scored.push({ row, a, label });
}

// Extraction: what the reel offered.
const ext = {
  captionMissing: scored.filter((s) => s.a.inputs.caption === 'missing').length,
  captionTruncated: scored.filter((s) => s.a.inputs.caption === 'truncated').length,
  noSubjectHashtags: scored.filter((s) => s.a.inputs.hashtags === 0).length,
  noAudioTitle: scored.filter((s) => !s.a.inputs.audio).length,
  screenText: scored.filter((s) => s.a.inputs.screenText).length,
  emojiOnly: scored.filter((s) => s.a.inputs.emojiOnly).length,
  nothingReadable: scored.filter((s) => s.a.status === 'missing-metadata').length,
  scripts: tally(scored.map((s) => s.a.inputs.script ?? 'unknown')),
  hinglish: scored.filter((s) => s.a.inputs.hinglish).length,
};
// "Sufficient" input: a complete caption with words, or at least one subject
// hashtag, in a script the lexicon covers. Judged from the input alone, never
// from whether classification succeeded. A floor, not a promise that the text
// says what the reel is about.
const sufficient = scored.filter((s) =>
  s.a.inputs.script !== 'other' &&
  ((s.a.inputs.caption === 'complete' && !s.a.inputs.emojiOnly) || s.a.inputs.hashtags > 0 ||
    s.a.inputs.screenText === true));

// Classification: what was recognised from it.
const statuses = tally(scored.map((s) => s.a.status));
const classifiedGivenSufficient = sufficient.filter((s) => s.a.status === 'classified').length;
const weak = scored.filter((s) => s.a.status === 'low-confidence' || s.a.status === 'ambiguous').length;

const labelled = scored.filter((s) => s.row.gold);
// Abstaining on a reel a person labelled as having no topic is the right answer.
const NO_TOPIC = new Set(['neutral', 'unclassified']);
const wrong = labelled.filter((s) => s.label !== s.row.gold && !(s.label === null && NO_TOPIC.has(s.row.gold)));
const missed = wrong.filter((s) => s.label === null);
const wrongConfident = wrong.filter((s) => s.a.status === 'classified');
const withModel = scored.filter((s) => s.row.model);
const disagree = withModel.filter((s) => s.row.model !== s.label);

const report = {
  file, rows: n, minimalRows: minimal.length,
  extraction: ext, sufficientInput: sufficient.length,
  classification: { statuses, classifiedGivenSufficient, weakEvidence: weak },
  misclassification: labelled.length
    ? { labelled: labelled.length, wrong: wrong.length, abstainedOnLabelled: missed.length, namedWrong: wrong.length - missed.length, wrongWhileConfident: wrongConfident.length,
        examples: wrong.slice(0, 15).map((s) => ({ caption: (s.row.captionText ?? '').slice(0, 80), gold: s.row.gold, got: s.label, status: s.a.status })) }
    : null,
  rulesVsModel: withModel.length ? { compared: withModel.length, disagree: disagree.length } : null,
  minimalStoredStatuses: minimal.length ? tally(minimal.map((r) => r.storedStatus || 'unknown')) : null,
};

console.log(`${file}: ${n} reels${minimal.length ? `, ${minimal.length} minimal-mode rows counted from their stored status only` : ''}`);
console.log('\nEXTRACTION — what the reel offered');
console.log(`  no caption               ${pct(ext.captionMissing, scored.length)}`);
console.log(`  caption cut off          ${pct(ext.captionTruncated, scored.length)}`);
console.log(`  no subject hashtags      ${pct(ext.noSubjectHashtags, scored.length)}`);
console.log(`  no audio title           ${pct(ext.noAudioTitle, scored.length)}`);
console.log(`  emoji-only caption       ${pct(ext.emojiOnly, scored.length)}`);
console.log(`  nothing readable at all  ${pct(ext.nothingReadable, scored.length)}`);
console.log(`  scripts                  ${JSON.stringify(ext.scripts)} · Hinglish markers ${ext.hinglish}`);
console.log(`  sufficient input         ${pct(sufficient.length, scored.length)}`);
console.log('\nCLASSIFICATION — what was recognised');
for (const status of A.ANALYSIS_STATUSES) if (statuses[status]) console.log(`  ${status.padEnd(24)} ${pct(statuses[status], scored.length)}`);
console.log(`  classified when input was sufficient  ${pct(classifiedGivenSufficient, sufficient.length)}`);
console.log(`  weak evidence (low-confidence or ambiguous)  ${pct(weak, scored.length)}`);
console.log('\nCORRECTNESS — against labels a person gave');
if (report.misclassification) {
  const m = report.misclassification;
  console.log(`  not right ${pct(m.wrong, m.labelled)}: abstained ${m.abstainedOnLabelled}, named the wrong label ${m.namedWrong} (${m.wrongWhileConfident} of them with status classified)`);
  for (const e of m.examples) console.log(`    [${e.status}] gold=${e.gold} got=${e.got ?? '—'}  ${e.caption}`);
} else console.log('  no labels in this file: misclassification cannot be measured from it');
console.log('\nRULES vs MODEL');
console.log(report.rulesVsModel ? `  disagree on ${pct(report.rulesVsModel.disagree, report.rulesVsModel.compared)}` : '  no model output in this file');

const out = args.includes('--json') ? args[args.indexOf('--json') + 1] : null;
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
