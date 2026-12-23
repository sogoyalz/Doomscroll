// Compare an independently reviewed first-encounter sample with immutable capture
// decisions. No labels are generated here. Do not print identifiers or text.
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { buildId } from './lib/build-id.mjs';
import { loadModule, readRecords } from './lib/sheet.mjs';

const [history, exported, independent, start] = process.argv.slice(2);
if (!start || !Number.isFinite(Date.parse(start)))
  throw Error('Expected baseline.csv after.csv reference.csv start-ISO');
const json = (f) => JSON.parse(readFileSync(f, 'utf8'));
const { version } = json('manifest.json');
const revision = json('scripts/model-assets.json').revision;
const artifact = 'doomscroll-' + version + '-model.zip';
const digest = createHash('sha256').update(readFileSync(artifact)).digest('hex');
if (readFileSync(artifact + '.sha256', 'utf8').trim() !== digest + '  ' + artifact)
  throw Error('Artifact checksum mismatch');
// Must run from the source that was built: the ID includes its hash.
const build = buildId(version, true);
const { LEXICON_VERSION } = await loadModule('src/shared/lexicon.ts');
const { TAXONOMY_VERSION } = await loadModule('src/shared/taxonomy.ts');
// The export puts a quote before a code that starts with a dash, so that a
// spreadsheet does not read it as a formula.
const idOf = (r) => r.reelShortcode?.replace(/^'(?=-)/, '');
const seen = new Set(readRecords(history).map(idOf));
const refs = readRecords(independent);
const rows = readRecords(exported)
  .filter((r) => Date.parse(r.startedAt) >= Date.parse(start))
  .sort((a, b) => Date.parse(a.startedAt) - Date.parse(b.startedAt));
if (refs.length < 30 || refs.length > 50)
  throw Error('Require 30 to 50 independent observations');
let matches = 0,
  unknown = 0,
  unresolved = 0,
  missing = 0,
  partial = 0,
  mismatch = 0;
const used = new Set();
for (const [i, ref] of refs.entries()) {
  const id = idOf(ref);
  if (!id || !/^[\w-]{6,32}$/.test(id) || seen.has(id))
    throw Error('Repeated, historic or invalid ID at reference ' + (i + 1));
  seen.add(id);
  const row = rows.find((r) => idOf(r) === id);
  if (!row) {
    missing++;
    console.log(i + 1, 'missing');
    continue;
  }
  const verified =
    row.contentBuild === build &&
    row.workerBuild === build &&
    row.captureClassifier === String(LEXICON_VERSION) &&
    row.captureTaxonomy === String(TAXONOMY_VERSION) &&
    row.delivery === 'live' &&
    row.id &&
    !used.has(row.id) &&
    (row.semanticStatus !== 'ran' || row.modelRevision === revision);
  used.add(row.id);
  if (!verified) mismatch++;
  if (row.analysisState === 'partial') partial++;
  if (!row.captureTopic) unknown++;
  const certain = !!ref.topic && ref.topic !== 'unsure';
  if (!certain) unresolved++;
  const correct = verified && certain && row.captureTopic === ref.topic;
  if (correct) matches++;
  console.log(
    i + 1,
    verified ? 'verified' : 'invalid provenance',
    row.captureCompleteness,
    row.ocrStatus,
    row.speechStatus,
    row.detectedLanguage,
    row.speechTask,
    row.semanticStatus,
    row.analysisState,
    row.captureTopic || 'unknown',
    certain ? (correct ? 'match' : 'miss') : 'unresolved',
  );
}
console.log({
  digest,
  total: refs.length,
  matches,
  unknown,
  missing,
  mismatch,
  partial,
  unresolved,
});
if (mismatch || missing) process.exitCode = 1;
