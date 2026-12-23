// Does a smaller copy of a sentence model still say the same as the full one?
//
//   node scripts/compare-encoders.mjs --full FOLDER --small FOLDER --captions captions.json [--model NAME] [--small-model NAME]
//
// captions.json: { "group name": ["caption", ...], ... }. Both folders hold a
// folder named after the model. Topics are found the way the E5 test build does
// it (src/model/engines/meaning.ts). Prints counts only, never a caption, and
// says nothing about which answer is right.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { env, AutoModel, AutoTokenizer, mean_pooling } from '@huggingface/transformers';
import { fail, flagsOf } from './lib/prediction-run.mjs';
import { loadModule } from './lib/sheet.mjs';

const flag = flagsOf(process.argv.slice(2));
const need = (name) => flag(name) ?? fail(`${name} is missing`);
const id = flag('--model', 'multilingual-e5-small');
const smallId = flag('--small-model', id);
const groups = JSON.parse(readFileSync(need('--captions'), 'utf8'));
const { byMeaning } = await loadModule('src/model/engines/meaning.ts');
env.allowRemoteModels = false;

async function open(folder, id) {
  env.localModelPath = `${resolve(folder)}/`;
  const tokenizer = await AutoTokenizer.from_pretrained(id);
  const model = await AutoModel.from_pretrained(id, { dtype: 'q8' });
  const vectors = new Map();
  const embed = async (text) => {
    if (!vectors.has(text)) {
      const inputs = tokenizer(`query: ${text}`, { truncation: true });
      const out = await model(inputs);
      vectors.set(text, Array.from(mean_pooling(out.last_hidden_state, inputs.attention_mask).normalize(2, -1).data));
    }
    return vectors.get(text);
  };
  return { embed, pieces: (text) => tokenizer.tokenize(`query: ${text}`), engine: byMeaning(embed) };
}
const full = await open(need('--full'), id);
const small = await open(need('--small'), smallId);

const median = (list) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
const named = ({ labels, scores }) => (scores[0] >= 0.6 && scores[0] - scores[1] >= 0.15 ? labels[0] : null);
const table = [];
const total = { captions: 0, samePieces: 0, sameFirst: 0, sameAnswer: 0, close: [] };
for (const [group, captions] of Object.entries(groups)) {
  const row = { captions: 0, samePieces: 0, sameFirst: 0, sameAnswer: 0, close: [] };
  for (const text of captions) {
    const [a, b] = [(await full.engine.score(text)).topic, (await small.engine.score(text)).topic];
    const [x, y] = [await full.embed(text), await small.embed(text)];
    for (const r of [row, total]) {
      r.captions++;
      r.samePieces += full.pieces(text).join(' ') === small.pieces(text).join(' ');
      r.sameFirst += a.labels[0] === b.labels[0];
      r.sameAnswer += named(a) === named(b);
      r.close.push(x.reduce((s, v, i) => s + v * y[i], 0));
    }
  }
  table.push([group, row]);
}
for (const [group, { close, ...counts }] of [...table, ['all', total]])
  console.log(JSON.stringify({ group, ...counts, medianCosine: +median(close).toFixed(4), lowestCosine: +Math.min(...close).toFixed(4) }));
