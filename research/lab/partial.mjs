// How much of a caption is needed to name its topic? Research only; nothing here is in the extension.
//
//   node research/lab/partial.mjs [--models FOLDER] [--encoder NAME]
//
// Decided before measuring:
// - Texts: the made-up `dev` captions (the held-out half stays closed) and the repository's older made-up
//   fixtures (`tuned` only). The label is the topic the author meant, not a human annotation of a Reel.
// - A caption keeps its first 25, 50, 75 or 100% of words, at least one. Anything below 100% is marked cut off.
// - `now`: the extension's rules. `uncautious`: the same words, not told that the caption is cut off.
//   `phrase`: `now`, and when it is silent, a topic whose evidence includes a phrase of two or more words,
//   if no other topic and no feeling has any evidence. `meaning`: nearest topic description by E5 Small, no labels.
//   `parent`: the same, but only the broad group, from the summed shares.
// - Limits for `meaning` and `parent` are the lowest that are 75% right on WHOLE captions of one half of the
//   texts, then used on the other half. They are never refitted for cut captions.
// - A step may be proposed for the extension only if it answers more and is wrong no more often when it answers,
//   at every length, on both sets. Tones are only counted: no candidate may add one.
import { writeFileSync } from 'node:fs';
import { flagsOf } from '../../scripts/lib/prediction-run.mjs';
import { CANDIDATES } from './lib/candidates.mjs';
import { contextFor, loadSource, withText } from './lib/context.mjs';
import { madeUp, NO_TOPIC, sha } from './lib/data.mjs';
import { fixtures } from './lib/elsewhere.mjs';
import { openEncoder } from './lib/encoders.mjs';
import { limitFor } from './lib/measure.mjs';
import { cut, phraseTopic } from './lib/partial.mjs';

const flag = flagsOf(process.argv.slice(2));
const source = await loadSource();
const encoder = await openEncoder(flag('--encoder', 'multilingual-e5-small'), { models: flag('--models', '.dev/model-cache') });
const SHARES = [25, 50, 75, 100];

const scope = (topic) => (topic === 'other' || topic === NO_TOPIC ? null : topic);
/** The topics that count as right; none means silence is right. */
const wants = (s) => new Set([...(s.accept ?? [s.gold.topic])].map(scope).filter(Boolean));

async function run(name, samples) {
  const cuts = new Map(SHARES.map((share) => [share, withText(samples.map((s) => cut(s, share)), source)]));
  const ctx = await contextFor([...cuts.values()].flat(), source, encoder, '.dev/partial-vectors');
  const halfOf = (s) => parseInt(sha(`partial:${s.group ?? s.id}`).slice(0, 8), 16) % 2;
  const whole = cuts.get(100);
  const models = [0, 1].map((half) => {
    const model = CANDIDATES.get('describe-average').make(ctx).fit(whole.filter((s) => halfOf(s) === half));
    const fine = (s) => { const [p] = model.predict([s]); return { answer: p.topic, confidence: p.confidence }; };
    const broad = (s) => {
      const [p] = model.predict([s]);
      const sums = new Map();
      for (const [label, share] of Object.entries(p.scores)) { const g = label === NO_TOPIC ? null : ctx.groupOf(label); sums.set(g, (sums.get(g) ?? 0) + share); }
      const [answer, confidence] = [...sums].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
      return { answer, confidence };
    };
    const own = whole.filter((s) => halfOf(s) === half);
    const limit = (read, want) => limitFor(own.map((s) => ({ s, ...read(s) })).filter((x) => x.answer).map((x) => ({ confidence: x.confidence, wrong: !want(x.s).has(x.answer) })), 0.75);
    return { fine, broad, fineLimit: limit(fine, wants), broadLimit: limit(broad, (s) => new Set([...wants(s)].map(ctx.groupOf))) };
  });
  const other = (s) => models[1 - halfOf(s)];
  const accept = ({ answer, confidence }, limit) => (answer && confidence >= limit ? answer : null);
  const analyze = (input) => source.analysis.analyze(input);
  const answers = {
    now: (s) => analyze(s.input).topic,
    uncautious: (s) => analyze({ ...s.input, captionCompleteness: 'complete' }).topic,
    phrase: (s) => analyze(s.input).topic ?? phraseTopic(s.input, source),
    meaning: (s) => accept(other(s).fine(s), other(s).fineLimit),
    parent: (s) => accept(other(s).broad(s), other(s).broadLimit),
  };
  const rows = [];
  for (const [id, answer] of Object.entries(answers)) for (const share of SHARES) {
    const list = cuts.get(share);
    const wanted = (s) => (id === 'parent' ? new Set([...wants(s)].map(ctx.groupOf)) : wants(s));
    const got = list.map((s) => ({ s, a: answer(s) }));
    const said = got.filter((x) => x.a);
    const right = said.filter((x) => wanted(x.s).has(x.a)).length;
    const nothing = got.filter((x) => !wanted(x.s).size);
    rows.push({ id, share, answered: said.length, right, wrong: said.length - right, silentRightly: nothing.filter((x) => !x.a).length, withoutTopic: nothing.length });
  }
  const tones = SHARES.map((share) => {
    const list = cuts.get(share).map((s, i) => ({ now: analyze(s.input).tone, open: analyze({ ...s.input, captionCompleteness: 'complete' }).tone, whole: analyze(whole[i].input).tone }));
    return { share, now: list.filter((t) => t.now).length, nowChanged: list.filter((t) => t.now && t.now !== t.whole).length, uncautious: list.filter((t) => t.open).length, uncautiousChanged: list.filter((t) => t.open && t.open !== t.whole).length };
  });
  console.log(`\n${name}: ${samples.length} captions, ${samples.filter((s) => wants(s).size).length} with a topic`);
  for (const r of rows) console.log(`${r.id.padEnd(11)} ${String(r.share).padStart(3)}%  answered ${String(r.answered).padStart(3)}  right ${String(r.right).padStart(3)}  wrong ${String(r.wrong).padStart(3)}  right when answered ${r.answered ? ((100 * r.right) / r.answered).toFixed(0) : '-'}%  silent on no-topic ${r.silentRightly}/${r.withoutTopic}`);
  for (const t of tones) console.log(`tones ${t.share}%: now ${t.now} (${t.nowChanged} not in the whole caption), uncautious ${t.uncautious} (${t.uncautiousChanged})`);
  return { name, captions: samples.length, limits: models.map((m) => [m.fineLimit, m.broadLimit].map((x) => (Number.isFinite(x) ? Number(x.toFixed(4)) : null))), rows, tones };
}

const sets = [['lab dev', madeUp('dev')], ['older fixtures', fixtures().tuned]];
const out = { encoder: encoder.id, version: encoder.version, classifier: source.lexicon.LEXICON_VERSION, sets: [] };
for (const [name, samples] of sets) out.sets.push(await run(name, samples));
writeFileSync(new URL('./results/partial-dev.json', import.meta.url), JSON.stringify(out, null, 1) + '\n');
await encoder.close();
