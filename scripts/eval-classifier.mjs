// Independent evaluation of the shipped classifier on a FROZEN labeled set
// (audit DS-RES-001). See docs/research/EVALUATION.md.
//
//   node scripts/eval-classifier.mjs freeze  data.csv --guideline 1.0
//   node scripts/eval-classifier.mjs evaluate data.csv [--json report.json]
//
// Input is a CSV export (kept out of Git) or a JSON array of row objects with
// the same fields (used for the committed synthetic example). Columns:
//   id, captionText, hashtags (space-separated), audioName,
//   goldCategory            first annotator, blind to predictions
//   goldCategory2           optional second annotator on the same row
//   split                   'dev' or 'test' (only 'test' rows are scored)
//
// Never prints captions or creator names. Real data stays out of Git
// (`*.csv` is ignored); only synthetic examples are committed.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { loadModule, readRecords } from './lib/sheet.mjs';
import { ABSTAIN, bootstrapCI, classificationReport, cohensKappa } from './lib/metrics.mjs';

const [, , command, file, ...rest] = process.argv;
const flag = (name) => (rest.includes(name) ? rest[rest.indexOf(name) + 1] : undefined);
const REQUIRED = ['id', 'captionText', 'hashtags', 'audioName', 'goldCategory', 'split'];
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const freezePath = (f) => `${f}.freeze.json`;

if (!['freeze', 'evaluate'].includes(command) || !file) {
  console.error('Usage: node scripts/eval-classifier.mjs <freeze|evaluate> data.csv [--guideline v] [--json out.json]');
  process.exit(1);
}

const bytes = readFileSync(file);
const rows = file.endsWith('.json') ? JSON.parse(bytes.toString('utf8')) : readRecords(file);
const missing = REQUIRED.filter((c) => !(c in (rows[0] ?? {})));
if (missing.length) throw new Error(`Dataset is missing columns: ${missing.join(', ')}`);
const { LEXICON_VERSION } = await loadModule('src/shared/lexicon.ts');
const commit = (() => {
  try {
    return execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
})();

if (command === 'freeze') {
  if (existsSync(freezePath(file))) throw new Error('Already frozen. A frozen test set is never re-frozen; create a new version.');
  const guideline = flag('--guideline');
  if (!guideline) throw new Error('--guideline <version> is required');
  const manifest = {
    dataset: file.split('/').pop(),
    sha256: sha256(bytes),
    rows: rows.length,
    testRows: rows.filter((r) => r.split === 'test').length,
    frozenAt: new Date().toISOString(),
    guidelineVersion: guideline,
    classifierCommitAtFreeze: commit,
    lexiconVersionAtFreeze: LEXICON_VERSION,
    note: 'Any lexicon change made after looking at test-split errors turns this set into development data.',
  };
  writeFileSync(freezePath(file), JSON.stringify(manifest, null, 2));
  console.log(`Frozen: ${manifest.rows} rows (${manifest.testRows} test), sha256 ${manifest.sha256.slice(0, 16)}…`);
  process.exit(0);
}

// evaluate
if (!existsSync(freezePath(file))) throw new Error('Refusing to evaluate an unfrozen dataset. Run `freeze` first.');
const manifest = JSON.parse(readFileSync(freezePath(file), 'utf8'));
if (manifest.sha256 !== sha256(bytes)) throw new Error('Dataset changed after freezing (checksum mismatch).');

const { classify } = await loadModule('src/shared/classifier.ts');
const { CHARGED_CATEGORIES } = await loadModule('src/shared/taxonomy.ts');

// Exact-duplicate texts would count the same evidence twice.
const seen = new Set();
let duplicates = 0;
const test = [];
for (const r of rows.filter((x) => x.split === 'test' && x.goldCategory)) {
  const key = sha256(`${(r.captionText ?? '').trim().toLowerCase()}|${r.hashtags ?? ''}`);
  if (seen.has(key)) {
    duplicates++;
    continue;
  }
  seen.add(key);
  test.push(r);
}
const input = (r) => ({
  captionText: r.captionText || null,
  hashtags: (r.hashtags ?? '').split(/\s+/).filter(Boolean),
  audioName: r.audioName || null,
});
const rules = (r) => classify(input(r))?.category ?? ABSTAIN;
const majorityLabel = (() => {
  const dev = rows.filter((r) => r.split === 'dev' && r.goldCategory);
  const counts = {};
  for (const r of dev.length ? dev : test) counts[r.goldCategory] = (counts[r.goldCategory] ?? 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'neutral';
})();
const categories = [...new Set(rows.map((r) => r.goldCategory).filter(Boolean))];
const keyword = (r) => {
  const text = `${r.captionText ?? ''} ${r.hashtags ?? ''}`.toLowerCase();
  return categories.find((c) => new RegExp(`(^|[^a-z])#?${c}([^a-z]|$)`).test(text)) ?? 'neutral';
};
const systems = {
  rules,
  'majority-class': () => majorityLabel,
  'always-neutral (never charged)': () => 'neutral',
  'category-name keyword': keyword,
};

const report = {
  manifest,
  evaluatedAt: new Date().toISOString(),
  classifierCommit: commit,
  lexiconVersion: LEXICON_VERSION,
  lexiconChangedSinceFreeze: LEXICON_VERSION !== manifest.lexiconVersionAtFreeze,
  testItems: test.length,
  duplicatesDropped: duplicates,
  majorityLabelFrom: rows.some((r) => r.split === 'dev') ? 'dev split' : 'test split (optimistic)',
  agreement: rows.some((r) => r.goldCategory2)
    ? cohensKappa(test.map((r) => r.goldCategory), test.map((r) => r.goldCategory2 || ''))
    : { kappa: null, note: 'single annotator — agreement cannot be estimated' },
  systems: {},
};
for (const [name, predict] of Object.entries(systems)) {
  const pairs = test.map((r) => ({ gold: r.goldCategory, predicted: predict(r) }));
  const full = classificationReport(pairs, { charged: CHARGED_CATEGORIES });
  full.macroF1CI = bootstrapCI(pairs, (s) => classificationReport(s).macroF1, { iterations: 1000 });
  report.systems[name] = full;
}

const pct = (x) => (x === null || x === undefined ? '—' : `${(100 * x).toFixed(1)}%`);
const ci = (c) => (c ? `[${pct(c[0])}–${pct(c[1])}]` : '');
console.log(`Frozen ${manifest.frozenAt.slice(0, 10)} · guideline ${manifest.guidelineVersion} · ${test.length} test items (${duplicates} duplicates dropped)`);
if (report.lexiconChangedSinceFreeze) console.log('WARNING: lexicon changed since freeze — only independent if no change was informed by test errors.');
console.log(`Agreement: ${report.agreement.kappa === null ? report.agreement.note ?? 'n/a' : `Cohen's κ = ${report.agreement.kappa.toFixed(3)} on ${report.agreement.n} items`}`);
console.log('system'.padEnd(34) + 'accuracy'.padEnd(28) + 'macro-F1'.padEnd(26) + 'charged P'.padEnd(12) + 'charged R'.padEnd(12) + 'coverage');
for (const [name, r] of Object.entries(report.systems)) {
  console.log(
    name.padEnd(34) + `${pct(r.accuracy)} ${ci(r.accuracyCI)}`.padEnd(28) + `${pct(r.macroF1)} ${ci(r.macroF1CI)}`.padEnd(26) +
      pct(r.charged?.precision).padEnd(12) + pct(r.charged?.recall).padEnd(12) + pct(r.coverage),
  );
}
const out = flag('--json');
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
