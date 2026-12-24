// How steady are small multilingual sentence models on Hindi, Hinglish and English?
// Made-up captions only (captions.json); the measures are in MEASURES.md.
//
//   node research/multilingual/run.mjs compare --encoder NAME [--split development|check]
//   node research/multilingual/run.mjs clean   --encoder NAME [--split development|check]
//   node research/multilingual/run.mjs words                        which language is a word, and other letters by rule
//   node research/multilingual/run.mjs table
//
// --models FOLDER (.dev/multi/set) holds one folder per model; every file is
// checked against its pinned hash. --words FOLDER (.dev/multi/words) holds the open
// word data. prepare-data.py fills both. Results are numbers only, in results/.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fail, flagsOf } from '../../scripts/lib/prediction-run.mjs';
import { loadModule } from '../../scripts/lib/sheet.mjs';
import * as C from './lib/clean.mjs';
import { items } from './lib/data.mjs';
import { openEncoder } from './lib/encoders.mjs';
import { dot, sameTopicAcross, steadiness, twins } from './lib/measure.mjs';
import { learnWords, tagWords } from './lib/words.mjs';
import { captionWords, letterRules, listRows, sentences, shuffled, taggedRows } from './lib/word-data.mjs';

const [command, ...rest] = process.argv.slice(2);
const flag = flagsOf(rest);
const models = flag('--models', '.dev/multi/set');
const folder = flag('--words', '.dev/multi/words');
const split = flag('--split', 'development');
const out = new URL('./results/', import.meta.url);
const save = (name, value) => { writeFileSync(new URL(`${name}.json`, out), JSON.stringify(value, null, 1) + '\n'); console.log(JSON.stringify(value)); };
const textsOf = (item) => [item.en, item.hi, item.roman, ...Object.values(item.same), ...Object.values(item.changed)];

/** Vectors and nearest topics for all given captions, as plain lookups. */
async function read(encoder, texts) {
  const { byMeaning } = await loadModule('src/model/engines/meaning.ts');
  const vectors = new Map();
  const embed = async (text) => { if (!vectors.has(text)) vectors.set(text, await encoder.embed(text)); return vectors.get(text); };
  const engine = byMeaning(embed);
  const topics = new Map();
  for (const text of new Set(texts)) { const [first] = (await engine.score(text)).topic.labels; topics.set(text, first === 'nothing in particular' ? null : first); }
  return { vector: (text) => vectors.get(text), topic: (text) => topics.get(text) };
}

/** What a phone or a copied text can do to a caption without changing how it reads. */
const DAMAGE = {
  'letters taken apart (NFD)': ['hi', (t) => t.normalize('NFD')],
  'nukta left out': ['hi', C.noNukta],
  'chandrabindu as anusvara': ['hi', (t) => t.replace(/ँ/g, 'ं')],
  'zero-width joiners, Hindi': ['hi', (t) => t.replace(/्/g, '्\u200D')],
  'zero-width spaces, Latin': ['roman', (t) => t.replace(/([a-z])(?=[a-z])/g, '$1\u200B')],
  'bold letters': ['roman', (t) => t.replace(/[a-z]/g, (c) => String.fromCodePoint(0x1D5EE + c.charCodeAt(0) - 97))],
  'wide letters': ['roman', (t) => t.replace(/[a-z]/g, (c) => String.fromCodePoint(0xFF41 + c.charCodeAt(0) - 97))],
};
const REPAIR = { nothing: (t) => t, NFC: C.nfc, NFKC: C.nfkc, 'no nukta': C.noNukta, 'no zero-width': C.noZeroWidth };

/** Cleaning also tried on the 500 open sentences. */
const ON_OPEN = new Set(['as written', 'fold spelling, Hindi words', 'Hindi words to Devanagari']);

const COMMANDS = {
  async compare(encoder) {
    const set = items(split);
    const open = split === 'check' ? sentences(folder) : [];
    const { vector, topic } = await read(encoder, [...set, ...open.map((o) => ({ ...o, same: {}, changed: {} }))].flatMap(textsOf));
    save(`compare-${split}-${encoder.id}`, { encoder: encoder.id, split, ...steadiness(set, vector, topic), twins: twins(set, vector), sameTopicAcross: sameTopicAcross(set, topic),
      ...(open.length ? { openSentences: { sentences: open.length, twins: twins(open, vector), sameTopicAcross: sameTopicAcross(open, topic) } } : {}) });
  },
  async clean(encoder) {
    const set = items(split);
    const isHindi = learnWords(shuffled([...listRows(folder).train, ...taggedRows(folder).everyday]));
    const cost = C.pieceCosts(JSON.parse(readFileSync(join(models, 'multilingual-e5-small-en-hi-original/tokenizer.json'), 'utf8')));
    const counts = C.countCosts(taggedRows(folder).counts);
    // Context as tuned in `words`: a word alone is often undecidable.
    const hindiOnly = (change) => (text) => {
      const tags = tagWords(text, isHindi, 0.5);
      let n = -1;
      return text.replace(/[\p{L}\p{M}]+/gu, (word) => (tags[++n][1] === 'hinglish' ? change(word) : word));
    };
    const CLEAN = {
      'as written': (t) => t,
      'split hashtags, tokenizer pieces': (t) => C.splitTags(t, cost),
      'split hashtags, counted words': (t) => C.splitTags(t, counts),
      'fold spelling, every Latin word': (t) => C.eachWord(t, C.foldWord),
      'fold spelling, Hindi words': hindiOnly(C.foldWord),
      'Hindi words to Devanagari': hindiOnly(C.toDevanagari),
      'Devanagari to Latin': C.latinText,
      'split counted words, then Devanagari': (t) => hindiOnly(C.toDevanagari)(C.splitTags(t, counts)),
      'to Latin, then fold': (t) => hindiOnly(C.foldWord)(C.latinText(t)),
    };
    const wanted = (flag('--only') ?? Object.keys(CLEAN).join(';')).split(';');
    const texts = set.flatMap(textsOf);
    const open = split === 'check' ? sentences(folder) : [];
    const damaged = Object.values(DAMAGE).flatMap(([form, harm]) => set.flatMap((i) => [i[form], harm(i[form])]));
    const { vector, topic } = await read(encoder, [...wanted.flatMap((name) => [...texts, ...(ON_OPEN.has(name) ? open.flatMap((o) => [o.en, o.hi, o.roman]) : [])].map(CLEAN[name])), ...Object.values(REPAIR).flatMap((fix) => damaged.map(fix))]);
    const variants = Object.fromEntries(wanted.map((name) => {
      const { topicKept, topicKeptBy, topicMoved, orderRight, orderRightBy } = steadiness(set, vector, topic, CLEAN[name]);
      return [name, { mean: +((topicKept + orderRight) / 2).toFixed(1), topicKept, orderRight, topicMoved, topicKeptBy, orderRightBy, twins: twins(set, vector, CLEAN[name]).mean, ...(open.length && ON_OPEN.has(name) ? { openSentencesTwins: twins(open, vector, CLEAN[name]) } : {}), sameTopicAcross: sameTopicAcross(set, topic, CLEAN[name]) }];
    }));
    const unicode = Object.fromEntries(Object.entries(DAMAGE).map(([damage, [form, harm]]) => [damage, Object.fromEntries(Object.entries(REPAIR).map(([name, fix]) => {
      const pairs = set.map((i) => [fix(i[form]), fix(harm(i[form]))]);
      return [name, { lowestCosine: +Math.min(...pairs.map(([a, b]) => dot(vector(a), vector(b)))).toFixed(3), sameTopic: pairs.filter(([a, b]) => topic(a) === topic(b)).length, of: pairs.length }];
    }))]));
    save(`clean-${split}-${encoder.id}`, { encoder: encoder.id, split, variants, unicode });
  },
  words() {
    const [lists, tagged] = [listRows(folder), taggedRows(folder)];
    const percent = (rows, right) => ({ uses: rows.reduce((s, [, en, hi]) => s + en + hi, 0), right: +(100 * right / rows.reduce((s, [, en, hi]) => s + en + hi, 0)).toFixed(1) });
    const result = Object.fromEntries(Object.entries({ 'word lists': lists.train, 'tagged words': tagged.train, both: [...lists.train, ...tagged.train] }).map(([name, rows]) => {
      const started = performance.now();
      const model = learnWords(shuffled(rows));
      const learnSeconds = +((performance.now() - started) / 1000).toFixed(1);
      const uses = (test, language) => { const part = test.map(([w, en, hi]) => (language === 'en' ? [w, en, 0] : [w, 0, hi])); return percent(part, part.reduce((s, [w, en, hi]) => s + (model.score(w) > 0 ? hi : en), 0)); };
      const both = (test) => ({ english: uses(test, 'en'), hinglish: uses(test, 'hi') });
      const list = lists.held.map(([w, hindi]) => [w, 1 - hindi, hindi]);
      return [name, { learnedFrom: rows.length, learnSeconds, unseenListWords: both(list), taggedText: both(tagged.test), taggedTextUnseenWords: both(tagged.unseen),
        captions: Object.fromEntries([0, 0.5].map((context) => [`neighbours count ${context}`, captionWords((text) => tagWords(text, model, context))])) }];
    }));
    save('words', { language: result, letters: letterRules(folder) });
  },
  table() {
    for (const name of readdirSync(out).filter((f) => f.startsWith('compare-')).sort()) {
      const r = JSON.parse(readFileSync(new URL(name, out), 'utf8'));
      console.log([r.split, r.encoder, `kept ${r.topicKept}`, `moved ${r.topicMoved}`, `order ${r.orderRight}`, `twins ${r.twins.mean}`].join(' | '));
    }
  },
};
if (!Object.hasOwn(COMMANDS, command ?? '')) fail(`commands: ${Object.keys(COMMANDS).join(', ')}`);
if (!['development', 'check'].includes(split)) fail('--split is development or check');
const encoder = ['compare', 'clean'].includes(command) ? await openEncoder(flag('--encoder') ?? fail('--encoder is missing'), { models }) : null;
try { await COMMANDS[command](encoder); } finally { await encoder?.close(); }
