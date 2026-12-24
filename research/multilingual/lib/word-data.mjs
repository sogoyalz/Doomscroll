// Word lists for the language of a word and for the letter rules.
// Hindi: Aksharantar hin.zip (CC-BY and CC0 parts only; rows from Dakshina and
// from unnamed older sets are skipped), sha256 208c2d1b…bdaf. English: the
// public domain list at /usr/share/dict/words. Words tagged by people in real
// sentences: COMI-LINGUA (CC-BY-4.0). prepare-data.py fetches them; none is committed.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { toDevanagari, toLatin, noNukta } from './clean.mjs';
import { items } from './data.mjs';
import { sha } from './encoders.mjs';

const ALLOWED = new Set(['AK-Freq', 'IndicCorp', 'Samanantar', 'Wikidata']);
const lines = (folder, part) => readFileSync(join(folder, `hin_${part}.json`), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => ALLOWED.has(r.source));
const byHash = (words) => words.map((w) => [sha(w), w]).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, w]) => w);
const SIZE = 40000;

const own = () => new Set(items().flatMap((i) => (i.en + ' ' + i.roman).toLowerCase().match(/[a-z]+/g)));

/** 40,000 words of each kind to learn from and up to 4,000 never seen, chosen by hash. */
export function listRows(folder) {
  const english = new Set(readFileSync('/usr/share/dict/words', 'utf8').split('\n').filter((w) => /^[a-z]{2,}$/.test(w)));
  const latin = (rows) => rows.map((r) => r['english word']).filter((w) => /^[a-z]{2,}$/.test(w));
  // A loan word such as "spike" is in the Hindi list too. It cannot teach the difference.
  const hindi = new Set(latin(lines(folder, 'train')).filter((w) => !english.has(w)));
  const heldHindi = [...new Set(latin(lines(folder, 'test')).filter((w) => !hindi.has(w) && !english.has(w)))];
  const mine = own();
  const [en, hi] = [byHash([...english].filter((w) => !mine.has(w))), byHash([...hindi].filter((w) => !mine.has(w)))];
  return {
    train: [...en.slice(0, SIZE).map((w) => [w, 0]), ...hi.slice(0, SIZE).map((w) => [w, 1])],
    held: [...en.slice(SIZE, SIZE + 4000).map((w) => [w, 0]), ...byHash(heldHindi).slice(0, 4000).map((w) => [w, 1])],
  };
}

/** Words tagged by three annotators. A frequent word counts more, but not in full. `unseen` words are in no training row. */
export function taggedRows(folder) {
  const { train, test } = JSON.parse(readFileSync(join(folder, 'tagged.json'), 'utf8'));
  const mine = own();
  const learned = new Set(train.map(([w]) => w));
  return {
    train: train.filter(([w]) => !mine.has(w)).map(([w, en, hi]) => [w, hi / (en + hi), 1 + Math.log(en + hi)]),
    everyday: train.map(([w, en, hi]) => [w, hi / (en + hi), 1 + Math.log(en + hi)]),
    counts: train, test, unseen: test.filter(([w]) => !learned.has(w)),
  };
}
/** A fixed mixed order. */
export const shuffled = (rows) => rows.map((r) => [sha(r[0] + r[1]), r]).sort(([a], [b]) => (a < b ? -1 : 1)).map(([, r]) => r);
export const sentences = (folder) => JSON.parse(readFileSync(join(folder, 'sentences.json'), 'utf8'));

/** English words the made-up Hinglish captions borrow, marked by their writer. */
const BORROWED = new Set(('train goa plan cricket match gym salary share minute interview phone battery setting laptop coding keyboard office party guitar step by mobile game rank video '
  + 'pencil film web series school bedroom motorcycle mileage mummy remote number comedy soda makeup').split(' '));
/** Words of the made-up captions, none of them learned from. In `en` all are English; in `roman` all are Hindi but the borrowed ones. */
export function captionWords(tag) {
  const right = { english: [], hinglish: [], borrowed: [] };
  for (const item of items()) {
    for (const [, kind] of tag(item.en)) right.english.push(kind === 'english');
    for (const [word, kind] of tag(item.roman)) { const b = BORROWED.has(word.toLowerCase()); right[b ? 'borrowed' : 'hinglish'].push(kind === (b ? 'english' : 'hinglish')); }
  }
  return Object.fromEntries(Object.entries(right).map(([k, list]) => [k, { words: list.length, right: +(100 * list.filter(Boolean).length / list.length).toFixed(1) }]));
}

function edits(a, b) {
  const [x, y] = [[...a], [...b]];
  let row = y.map((_, i) => i + 1);
  x.forEach((c, i) => { let corner = i; let left = i + 1; row = row.map((up, j) => { const best = Math.min(up + 1, left + 1, corner + (c === y[j] ? 0 : 1)); corner = up; left = best; return best; }); });
  return row.at(-1);
}
/** How often a letter rule gives the listed spelling, on the validation and test words. */
export function letterRules(folder) {
  const measure = (part) => {
    const pairs = lines(folder, part).map((r) => [noNukta(r['native word']), r['english word']]);
    const one = (made, wanted) => ({ exact: +(100 * pairs.filter((p) => made(p) === wanted(p)).length / pairs.length).toFixed(1), wrongLetters: +(100 * pairs.reduce((s, p) => s + edits(made(p), wanted(p)), 0) / pairs.reduce((s, p) => s + [...wanted(p)].length, 0)).toFixed(1) });
    return { words: pairs.length, toDevanagari: one(([, l]) => noNukta(toDevanagari(l)), ([h]) => h), toLatin: one(([h]) => toLatin(h), ([, l]) => l) };
  };
  return { validation: measure('valid'), test: measure('test') };
}
