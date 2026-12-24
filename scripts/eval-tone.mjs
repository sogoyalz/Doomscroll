// Watched-tone precision and recall on paired synthetic captions.
//   node scripts/eval-tone.mjs [tests/fixtures/tone-dev.json] [--rows]
// These are regression guards, not accuracy on real reels.
import { readFileSync } from 'node:fs';
import { loadModule } from './lib/sheet.mjs';

const args = process.argv.slice(2);
const file = args.find((arg) => !arg.startsWith('--')) ?? 'tests/fixtures/tone-dev.json';
const { classify } = await loadModule('src/shared/classifier.ts');
const { LEXICON_VERSION } = await loadModule('src/shared/lexicon.ts');
const WATCHED = new Set(['sad', 'breakup', 'anxious', 'angry']);
const read = (text) => classify({ captionText: text, hashtags: [], audioName: null })?.category ?? null;

const { literal, genuine } = JSON.parse(readFileSync(file, 'utf8'));
const falseTone = literal.map((text) => [text, read(text)]).filter(([, tone]) => WATCHED.has(tone));
const missed = genuine
  .map(({ text, tone }) => [text, tone, read(text)])
  .filter(([, tone, got]) => tone !== got);
const anyWatched = genuine.filter(({ text }) => WATCHED.has(read(text))).length;
const kept = genuine.length - missed.length;

console.log(`${file} · classifier v${LEXICON_VERSION}`);
console.log(`literal captions given a watched tone: ${falseTone.length}/${literal.length}`);
console.log(`genuine captions with the right tone:  ${kept}/${genuine.length} (any watched tone: ${anyWatched})`);
console.log(`precision on this set: ${(kept / (falseTone.length + anyWatched || 1)).toFixed(3)}`);
if (args.includes('--rows')) {
  for (const [text, got] of falseTone) console.log(`  false  ${got}: ${text}`);
  for (const [text, want, got] of missed) console.log(`  missed ${want}→${got}: ${text}`);
}
