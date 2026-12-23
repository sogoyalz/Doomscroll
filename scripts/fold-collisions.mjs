// Checks that romanised-Hindi spelling folding cannot pull English words into
// a Hindi term.
//
// Usage: node scripts/fold-collisions.mjs [dictionary-file]
//
// Every word in the dictionary (default: /usr/share/dict/words, present on
// macOS and most Linux systems) is folded with foldRomanised and compared with
// the folded forms of the ROMANISED_HINDI terms. A match is a collision: that
// English word would be read as the Hindi term. Exits non-zero when any
// collision is not listed in FOLD_EXCLUDED (classifier.ts), so a lexicon edit
// that introduces one fails loudly.
import { readFile } from 'node:fs/promises';
import { loadModule } from './lib/sheet.mjs';

const dictionary = process.argv[2] ?? '/usr/share/dict/words';
const { ROMANISED_HINDI } = await loadModule('src/shared/lexicon.ts');
const { foldRomanised } = await loadModule('src/shared/text-normalize.ts');
const { FOLD_EXCLUDED } = await loadModule('src/shared/classifier.ts');

const words = (await readFile(dictionary, 'utf8'))
  .split('\n')
  .map((word) => word.trim().toLowerCase())
  .filter((word) => /^[a-z]+$/.test(word));

const byFold = new Map();
for (const term of ROMANISED_HINDI) {
  if (term.includes(' ') || !/^[a-z]+$/.test(term)) continue;
  byFold.set(foldRomanised(term), term);
}

const collisions = [];
for (const word of new Set(words)) {
  const term = byFold.get(foldRomanised(word));
  if (term && term !== word && !ROMANISED_HINDI.has(word)) collisions.push({ word, term });
}

// Dictionary entries that are themselves romanised Hindi spellings of the
// term: reading them as the term is the point of folding.
const ACCEPTED_VARIANTS = new Set(['ansu', 'mohabat', 'nach']);
const unhandled = collisions.filter(
  ({ word }) => !FOLD_EXCLUDED.has(word) && !ACCEPTED_VARIANTS.has(word),
);
console.log(
  JSON.stringify(
    {
      dictionary,
      dictionaryWords: words.length,
      romanisedTerms: byFold.size,
      collisions: collisions.length,
      handled: collisions.length - unhandled.length,
      collisionsFound: collisions,
      unhandled,
    },
    null,
    2,
  ),
);
process.exit(unhandled.length ? 1 : 0);
