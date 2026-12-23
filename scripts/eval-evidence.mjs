// Offline paired evaluation, one JSON array. No model download or label generation.
//
//   node scripts/eval-evidence.mjs examples.json [--dev] [--local-model]
//
// Reads the rows marked split "test"; --dev reads those marked "dev" instead.
// tests/fixtures/evidence-dev.json holds only "dev" rows.
import { readFileSync } from 'node:fs';
import { loadModule } from './lib/sheet.mjs';
import { classificationReport, ABSTAIN } from './lib/metrics.mjs';
const { classify } = await loadModule('src/shared/classifier.ts');
const { resolveEvidence } = await loadModule('src/shared/evidence.ts');
const { fuseText } = await loadModule('src/shared/fusion.ts');
const { CHARGED_CATEGORIES: charged, CATEGORIES } = await loadModule('src/shared/taxonomy.ts');
const file = process.argv[2];
if (!file || file.startsWith('--')) throw Error('Expected a JSON file of examples');
const data = JSON.parse(readFileSync(file, 'utf8'));
const split = process.argv.includes('--dev') ? 'dev' : 'test';
const rows = data.filter((r) => r.split === split);
if (new Set(data.map((r) => r.id)).size !== data.length) throw Error('Two examples have the same ID');
if (!rows.length)
  throw Error(
    `No example is marked split "${split}".` +
      (split === 'test' && data.some((r) => r.split === 'dev') ? ' This file has "dev" examples: add --dev.' : ''),
  );
const scores = {};
const { modelText, modelResult, TOPIC_LABELS, TONE_LABELS, MODEL_ID } = await loadModule(
  'src/shared/model-labels.ts',
);
let engine;
if (process.argv.includes('--local-model')) {
  const { env, pipeline } = await import('@huggingface/transformers');
  env.allowRemoteModels = false;
  env.localModelPath = process.cwd() + '/public/models/';
  engine = await pipeline('zero-shot-classification', MODEL_ID, { dtype: 'q8' });
}
for (const r of rows) {
  if (
    !r.id ||
    !Array.isArray(r.hashtags) ||
    typeof r.ocr !== 'string' ||
    typeof r.speech !== 'string' ||
    !CATEGORIES.includes(r.goldCategory) ||
    !r.language
  )
    throw Error('Incomplete or invalid example');
  const page = {
    captionText: r.captionText ?? null,
    hashtags: r.hashtags,
    screenText: r.screenText ?? null,
    captionCompleteness: r.captionCompleteness,
    audioName: r.audioName ?? null,
  };
  const combined = fuseText(page, r.ocr, r.speech);
  const input = { ...page, screenText: combined.screenText };
  const variants = {
    A: () => classify(page),
    B: () => classify({ ...page, screenText: fuseText(page, r.ocr, '').screenText }),
    C: () => classify({ ...page, screenText: fuseText(page, '', r.speech).screenText }),
    D: () => classify(input),
    guarded: () => resolveEvidence(input, null, combined.sources.length > 0),
  };
  if (engine) {
    const text = modelText(input),
      letters = text.match(/\p{L}/gu) ?? [];
    const eligible =
      letters.length > 0 &&
      letters.filter((c) => /\p{Script=Latin}/u.test(c)).length / letters.length >= 0.7;
    const score = (labels) =>
      engine(text, Object.values(labels), {
        hypothesis_template: 'This text is about {}.',
        multi_label: false,
      });
    r.semantic = eligible
      ? modelResult(await score(TOPIC_LABELS), await score(TONE_LABELS))
      : null;
  }
  if (engine || rows.every((x) => Object.hasOwn(x, 'semantic')))
    variants.F = () => resolveEvidence(input, r.semantic, combined.sources.length > 0);
  for (const [arm, fn] of Object.entries(variants)) {
    const start = performance.now(),
      category = fn()?.category;
    const pair = {
      gold: r.goldCategory,
      predicted: category && category !== 'neutral' ? category : ABSTAIN,
      ms: performance.now() - start,
    };
    for (const key of [arm, arm + '/' + r.language]) (scores[key] ??= []).push(pair);
  }
}
const report = {};
for (const [key, pairs] of Object.entries(scores)) {
  const m = classificationReport(pairs, { charged });
  const accepted = pairs.filter((p) => p.predicted !== ABSTAIN);
  const emotional = accepted.filter((p) => charged.includes(p.predicted));
  const precision = (ps) =>
    ps.length ? ps.filter((p) => p.gold === p.predicted).length / ps.length : null;
  report[key] = {
    n: m.n,
    coverage: m.coverage,
    abstention: m.abstentionRate,
    acceptedAccuracy: precision(accepted),
    overall: m.accuracy,
    exactEmotionalPrecision: precision(emotional),
    perTopic: m.perClass,
    macroF1:
      split === 'test' &&
      Object.values(m.perClass)
        .filter((c) => c.support)
        .every((c) => c.support >= 10)
        ? m.macroF1
        : null,
    decisionMs: pairs.reduce((s, p) => s + p.ms, 0) / pairs.length,
  };
}
console.log(
  JSON.stringify({ split, report, peakProcessKiB: process.resourceUsage().maxRSS }, null, 2),
);
