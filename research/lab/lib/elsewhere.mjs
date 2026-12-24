// The same candidates on text this author did not write for the lab: the
// repository's older fixtures, and two public sets kept in .dev/public-data
// (sources, versions and licences: docs/research/RECOGNITION_LAB.md).
import { existsSync, readFileSync } from 'node:fs';
import { clusterIntervals } from '../../../scripts/lib/evaluation.mjs';
import { CANDIDATES } from './candidates.mjs';
import { hashtagsIn, madeUp, NO_TOPIC, sha } from './data.mjs';
import { fewShot, foldsOf } from './folds.mjs';
import { argmax, generator, shuffled } from './math.mjs';
import { atLimit, limitFor } from './measure.mjs';
import { merged } from './merged.mjs';
import { MODELS, policies, rowsOf, whoIsRight } from './override.mjs';
import { neighbours, prototypes, ridgeHead, softmaxHead, wordHead } from './scorers.mjs';

const fixture = (name) => JSON.parse(readFileSync(new URL(`../../../tests/fixtures/${name}.json`, import.meta.url), 'utf8'));
const item = (caption, hashtags, allowed) => {
  const topics = allowed.filter((t) => t !== 'none');
  const id = `f-${sha(JSON.stringify([caption, hashtags])).slice(0, 12)}`;
  return { id, group: id, input: { captionText: caption || null, hashtags, audioName: null }, accept: new Set(topics), silent: topics.length < allowed.length || !topics.length, gold: { topic: topics[0] ?? NO_TOPIC, secondary: [] } };
};
/** `tuned`: the word lists were changed while looking at these. `once`: scored once, after the change. All by the same developer. */
export function fixtures() {
  const bench = (name) => fixture(`model/${name}`).map((e) => item(e.captionText, e.hashtags ?? hashtagsIn(e.captionText ?? ''), [e.topic ?? 'none']));
  const hindi = fixture('hindi-topics');
  const pairs = (rows) => rows.flatMap(([topic, ...lines]) => lines.map((l) => item(l, hashtagsIn(l), [topic])));
  const student = fixture('student-topics');
  const rows = (list) => list.map(([, allowed, caption, tags]) => item(caption, tags, allowed));
  const unique = (list) => [...new Map(list.map((s) => [s.id, s])).values()];
  return {
    tuned: unique([...bench('benchmark-dev'), ...bench('examples'), ...pairs(hindi.topics), ...hindi.none.map((l) => item(l, hashtagsIn(l), ['none'])), ...rows(student.first)]),
    once: unique([...bench('benchmark-holdout'), ...pairs(hindi.unseen), ...rows(student.second)]),
  };
}

const PUBLIC = '.dev/public-data';
/** SIB-200: sentences of an encyclopaedia and travel guide, one of seven topics, the same sentences in every language. */
function sib(split, language) {
  const [, ...lines] = readFileSync(`${PUBLIC}/sib200/${language}-${split}.tsv`, 'utf8').trim().split('\n');
  return lines.map((line) => { const [index, category, text] = line.split('\t'); return { id: `sib-${language}-${index}`, group: `sib-${index}`, input: { captionText: text, hashtags: [], audioName: null }, gold: { topic: category, secondary: [], language } }; });
}
/** MASSIVE: spoken commands to an assistant. Most are about nothing the 27 topics name. */
function commands(language, n) {
  const rows = readFileSync(`${PUBLIC}/massive/files/1.1/data/${language}.jsonl`, 'utf8').trim().split('\n').map((l) => JSON.parse(l)).filter((r) => r.partition === 'test');
  return shuffled(rows, generator(1)).slice(0, n).map((r) => ({ id: `massive-${language}-${r.id}`, group: `massive-${r.id}`, input: { captionText: r.utt, hashtags: [], audioName: null }, gold: { topic: r.scenario, secondary: [], language } }));
}
const CATEGORY = { science: 'science/technology', technology: 'science/technology', tech: 'science/technology', travel: 'travel', news: 'politics', sports: 'sports', health: 'health',
  ...Object.fromEntries(['film-tv', 'celebrity', 'music', 'dance', 'gaming', 'art', 'entertainment'].map((t) => [t, 'entertainment'])) };
const SCENARIO = { cooking: 'food', music: 'music', news: 'news' };

const share = (list, f) => (list.length ? list.filter(f).length / list.length : null);
const interval = (items) => clusterIntervals([...items.reduce((m, x) => m.set(x.group, [...(m.get(x.group) ?? []), x]), new Map()).values()], { right: (l) => share(l, (x) => x.right) }, { iterations: 500 }).right;
const result = (items) => ({ n: items.length, right: share(items, (x) => x.right), interval: interval(items) });

/** How much of a set the word lists already contain. */
function overlap(samples, ctx, source) {
  const subject = samples.filter((s) => s.accept ? s.accept.size && !s.silent : s.gold.topic !== NO_TOPIC && s.gold.topic !== 'other');
  const wants = (s) => s.accept ?? new Set([merged(s.gold.topic)]);
  const hits = subject.map((s) => source.classifier.classifyDetailed(s.input).scores.filter((c) => c.lexical > 0).map((c) => c.category));
  const topics = new Set(source.taxonomy.TOPIC_CATEGORIES);
  return { captions: subject.length, wordOfRightTopic: hits.filter((h, i) => h.some((c) => wants(subject[i]).has(c))).length / subject.length, wordOfAnyTopic: hits.filter((h) => h.some((c) => topics.has(c))).length / subject.length };
}

export async function elsewhere(options, using, save, folder) {
  const dev = madeUp('dev');
  const old = fixtures();
  const has = existsSync(`${PUBLIC}/sib200`) && existsSync(`${PUBLIC}/massive/files`);
  const sets = has ? {
    train: ['eng_Latn', 'hin_Deva'].flatMap((l) => [...sib('train', l), ...sib('dev', l)]), test: ['eng_Latn', 'hin_Deva'].flatMap((l) => sib('test', l)), said: ['en-US', 'hi-IN'].flatMap((l) => commands(l, 400)),
  } : null;
  const everything = [...dev, ...old.tuned, ...old.once, ...(has ? [...sets.train, ...sets.test, ...sets.said] : [])];
  await using(options, everything, (ready, ctx, source) => {
    const by = new Map(ready.map((s) => [s.id, s]));
    const of = (list) => list.map((s) => by.get(s.id));
    const train = of(dev);
    const out = { overlap: { 'made-up dev': overlap(train, ctx, source) }, fixtures: {} };
    for (const [name, list] of Object.entries({ ...old, both: [...new Map([...old.tuned, ...old.once].map((s) => [s.id, s])).values()] })) {
      const test = of(list);
      out.overlap[`fixtures, ${name}`] = overlap(test, ctx, source);
      out.fixtures[name] = {};
      for (const id of MODELS) { const rows = rowsOf(id, train, test, ctx); out.fixtures[name][id] = { whoIsRight: whoIsRight(rows), policies: policies(rowsOf(id, train, null, ctx), rows) }; }
    }
    if (has) {
      const [a, b, said] = [of(sets.train), of(sets.test), of(sets.said)];
      // Nothing learned from this set: the lab's candidates as they are, on the six topics that have a counterpart.
      const known = [...a, ...b].filter((s) => s.gold.topic !== 'geography');
      out.sib = { asTheyAre: {}, trainedThere: {}, fewThere: {} };
      for (const id of ['rules', 'describe', 'describe-centred', 'describe-average', 'mix', 'ridge']) {
        const found = CANDIDATES.get(id).make(ctx).fit(train).predict(known);
        const items = known.map((s, i) => {
          const total = {};
          const { scores, legacy } = found[i];
          for (const [t, v] of Object.entries(legacy ? { [legacy]: 1 } : scores)) if (CATEGORY[t]) total[CATEGORY[t]] = (total[CATEGORY[t]] ?? 0) + v;
          const names = Object.keys(total);
          return { group: s.group, right: names.length > 0 && names[argmax(Object.values(total))] === s.gold.topic, language: s.gold.language };
        });
        out.sib.asTheyAre[id] = Object.fromEntries(['eng_Latn', 'hin_Deva'].map((l) => [l, result(items.filter((x) => x.language === l))]));
      }
      const scorers = { 'words-letters': wordHead({ lambda: 1e-3 }), centroid: prototypes({}), neighbours: neighbours({ k: 10 }), ridge: ridgeHead({ lambda: 1 }), softmax: softmaxHead({ lambda: 1e-3 }) };
      for (const [name, scorer] of Object.entries(scorers)) {
        const score = (rows, language) => { const m = scorer(rows, ctx); return b.filter((s) => s.gold.language === language).map((s) => ({ group: s.group, right: m.labels[argmax(m.logits(s))] === s.gold.topic })); };
        const english = a.filter((s) => s.gold.language === 'eng_Latn');
        out.sib.trainedThere[name] = { 'English to English': result(score(english, 'eng_Latn')), 'English to Hindi': result(score(english, 'hin_Deva')), 'both to Hindi': result(score(a, 'hin_Deva')) };
        out.sib.fewThere[name] = Object.fromEntries([1, 5, 20].map((k) => [k, [1, 2, 3, 4, 5].reduce((t, d) => t + share(score(fewShot(english, k, d), 'eng_Latn'), (x) => x.right) / 5, 0)]));
      }
      // Commands: with the limit that gave 75% right on made-up captions, how often is a topic named?
      out.massive = {};
      for (const id of ['describe-average', 'mix']) {
        const run = (x, y) => CANDIDATES.get(id).make(ctx).fit(x).predict(y).map((p, i) => ({ confidence: p.topic ? p.confidence : 0, wrong: p.topic !== y[i].gold.topic, topic: p.topic }));
        const limit = limitFor(foldsOf(train, 5, 100).flatMap((f) => run(f.train, f.test)), 0.75);
        const found = run(train, said).map((x, i) => ({ ...x, want: SCENARIO[said[i].gold.topic] ?? null }));
        out.massive[id] = { limit, unrelated: { n: found.filter((x) => !x.want).length, named: atLimit(found.filter((x) => !x.want), limit).answered },
          related: { n: found.filter((x) => x.want).length, named: atLimit(found.filter((x) => x.want), limit).answered, right: share(found.filter((x) => x.want && x.confidence >= limit), (x) => x.topic === x.want) } };
      }
      out.massive.rules = (() => { const f = said.map((s) => ({ said: ctx.rules(s.input).topic, want: SCENARIO[s.gold.topic] ?? null })); return { unrelated: { n: f.filter((x) => !x.want).length, named: share(f.filter((x) => !x.want), (x) => x.said !== null) }, related: { n: f.filter((x) => x.want).length, named: share(f.filter((x) => x.want), (x) => x.said !== null), right: share(f.filter((x) => x.want && x.said), (x) => x.said === x.want) } }; })();
    }
    save(folder, 'elsewhere', out);
    const p = (x) => (x === null || x === undefined ? 'n/a' : (100 * x).toFixed(1));
    const r = (x) => `${p(x.right)} [${x.interval.map(p).join(', ')}]`;
    console.log('Word-list overlap', JSON.stringify(out.overlap));
    for (const [name, models] of Object.entries(out.fixtures)) for (const [id, { whoIsRight: w, policies: all }] of Object.entries(models)) {
      console.log(`\nfixtures ${name}, ${id}: named ${w.all.named}, rule right ${w.all.ruleRight}, model right ${w.all.modelRight}, conflicts ${w.all.conflicts}: only rule ${w.all.onlyRule}, only model ${w.all.onlyModel}`);
      for (const [k, v] of Object.entries(all)) console.log(`  ${k.padEnd(28)} right ${p(v.right)}  when answered ${p(v.precision)}  answered ${p(v.answered)}  changed ${v.flips.harmful}  silenced ${v.flips.silenced}  repaired ${v.flips.repaired}`);
    }
    if (has) {
      console.log('\nSIB-200, nothing learned there'); for (const [k, v] of Object.entries(out.sib.asTheyAre)) console.log(`  ${k.padEnd(18)} English ${r(v.eng_Latn)}  Hindi ${r(v.hin_Deva)}`);
      console.log('SIB-200, trained there'); for (const [k, v] of Object.entries(out.sib.trainedThere)) console.log(`  ${k.padEnd(18)} ${Object.entries(v).map(([w, x]) => `${w} ${r(x)}`).join('  ')}  few: ${Object.entries(out.sib.fewThere[k]).map(([n, x]) => `${n}: ${p(x)}`).join(', ')}`);
      console.log('\nMASSIVE', JSON.stringify(out.massive));
    } else console.log('Public sets are not in .dev/public-data; skipped.');
  });
}
