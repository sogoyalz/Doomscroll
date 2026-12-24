// Run one speech option over the clips from scripts/collect-speech.py and save what it wrote.
//
//   node scripts/compare-speech.mjs run .dev/speech/first OPTION [--part 1/4] [--groups hindi,music]
//   node scripts/compare-speech.mjs report .dev/speech/first [OPTION[:english=0.5][:quiet=0.6][:sure=-0.8] ...]
//   node scripts/compare-speech.mjs same .dev/speech/first     (is `extension` identical to `today`?)
// In a report, A+B means A finds the language and B writes the words. The limits
// refuse a clip: a low score for English, a high one for silence, or unsure words.
//
// OPTION: extension (src/model/speech.ts, exactly as built) | today, the code before this comparison | MODEL (encode once) | MODEL@SECONDS (shorter window) | moonshine-tiny
// Results hold only model output and stay in .dev/. The report prints counts, never words.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { env, pipeline, Tensor } from '@huggingface/transformers';
import { loadModule } from './lib/sheet.mjs';
import { kept, score } from './lib/speech-score.mjs';

env.allowRemoteModels = false;
env.localModelPath = `${process.cwd()}/.dev/speech-models/`;
const [command, folder, option] = process.argv.slice(2);
const flag = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const part = flag('--part') ?? '1/1';
const groups = flag('--groups');
const listed = (name) => JSON.parse(readFileSync(`${folder}/${name}.json`, 'utf8'));
const clips = groups ? groups.split(',').flatMap(listed) : listed('clips');
const results = `${folder}/results`;
mkdirSync(results, { recursive: true });

function load(file) {
  const b = readFileSync(`${folder}/${file}`);
  return Float32Array.from(new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength)), (n) => n / 32768);
}

/** Mean log score the model gave the words it wrote, 0 at best. */
function certainty(logits, ids) {
  const [, steps, size] = logits.dims;
  let sum = 0;
  for (let i = 0; i + 1 < steps; i++) {
    const row = logits.data.subarray(i * size, (i + 1) * size);
    let top = -Infinity;
    for (const s of row) top = Math.max(top, s);
    let all = 0;
    for (const s of row) all += Math.exp(s - top);
    sum += row[ids[i + 1]] - top - Math.log(all);
  }
  return sum / Math.max(1, steps - 1);
}

async function reader(option) {
  const [name, seconds] = ['extension', 'today'].includes(option) ? ['whisper-base'] : option.split('@');
  const run = await pipeline('automatic-speech-recognition', name, {
    dtype: 'q8',
    session_options: { intraOpNumThreads: 1, interOpNumThreads: 1, enableCpuMemArena: false, enableMemPattern: false },
  });
  const encode = async (inputs) => {
    const { last_hidden_state } = await run.model.sessions.model.run(inputs);
    return new Tensor(last_hidden_state);
  };
  if (name.startsWith('moonshine'))
    return async (audio) => {
      const { input_values } = await run.processor(audio);
      const encoder_outputs = await encode({ input_values: input_values.ort_tensor });
      const ids = await run.model.generate({ input_values, encoder_outputs, max_new_tokens: Math.ceil((audio.length / 16000) * 6.5) });
      const { logits } = await run.model({ encoder_outputs, decoder_input_ids: ids });
      return { text: run.tokenizer.decode(ids.tolist()[0], { skip_special_tokens: true }), sure: certainty(logits, ids.tolist()[0].map(Number)) };
    };
  const config = run.model.generation_config;
  const languages = config.lang_to_id;
  const named = (id) => Object.keys(languages).find((k) => languages[k] === id)?.slice(2, -2) ?? 'unknown';
  if (option === 'extension') {
    const { listen } = await loadModule('src/model/speech.ts');
    const encoder = run.model.sessions.model;
    const encode = encoder.run.bind(encoder);
    let encoded = 0;
    encoder.run = (...args) => (encoded++, encode(...args));
    return async (audio) => {
      encoded = 0;
      const { detectedLanguage, text } = await listen(run, Tensor, audio);
      if (encoded !== 1) throw new Error(`The sound was encoded ${encoded} times`);
      return { language: detectedLanguage, text };
    };
  }
  if (option === 'today')
    return async (audio) => {
      const { input_features } = await run.processor(audio);
      const ids = await run.model.generate({ inputs: input_features, decoder_input_ids: [config.decoder_start_token_id], max_new_tokens: 1 });
      const language = named(Number(ids.tolist()[0][1]));
      if (language !== 'en') return { language, text: '' };
      const { text } = await run(audio, { language: 'en', task: 'transcribe', max_new_tokens: 64, do_sample: false });
      return { language, text };
    };
  const quiet = config.no_speech_token_id ?? 50362;
  return async (audio) => {
    const { input_features } = await run.processor.feature_extractor(audio, seconds ? { max_length: seconds * 16000 } : {});
    const encoder_outputs = await encode({ input_features: input_features.ort_tensor });
    const { logits } = await run.model({
      encoder_outputs,
      decoder_input_ids: new Tensor('int64', [BigInt(config.decoder_start_token_id)], [1, 1]),
    });
    const scores = logits.data;
    let top = -Infinity;
    for (const s of scores) top = Math.max(top, s);
    let all = 0;
    for (const s of scores) all += Math.exp(s - top);
    let best = 0;
    for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i;
    const language = named(best);
    const english = Math.exp(scores[languages['<|en|>']] - top) / all;
    const silent = Math.exp(scores[quiet] - top) / all;
    // Every language against the others, leaving out "no speech", which is scored apart.
    const heard = Object.entries(languages).map(([k, id]) => [k.slice(2, -2), Math.exp(scores[id] - top) / all]);
    const total = heard.reduce((n, [, p]) => n + p, 0);
    const languagesHeard = Object.fromEntries(heard.map(([k, p]) => [k, +(p / total).toFixed(4)]).filter(([, p]) => p >= 0.005));
    if (language !== 'en' && !(languagesHeard.en > 0.15)) return { language, english, quiet: silent, languages: languagesHeard, text: '' };
    const ids = await run.model.generate({
      inputs: input_features, encoder_outputs, language: 'en', task: 'transcribe', max_new_tokens: 64, do_sample: false,
    });
    return {
      language,
      english,
      quiet: silent,
      languages: languagesHeard,
      text: run.tokenizer.decode(ids.tolist()[0], { skip_special_tokens: true }),
    };
  };
}

if (command === 'run') {
  const [at, of] = part.split('/').map(Number);
  const read = await reader(option);
  const out = [];
  for (const [n, clip] of clips.entries()) {
    if (n % of !== at - 1) continue;
    const start = performance.now();
    const answer = await read(load(clip.file));
    out.push({ file: clip.file, ...answer, ms: Math.round(performance.now() - start) });
  }
  writeFileSync(`${results}/${option}~${groups ?? 'all'}~${at}-${of}.json`, JSON.stringify(out));
  console.log(option, part, out.length, 'clips');

} else {
  const answers = {};
  for (const file of readdirSync(results)) {
    const name = file.split('~')[0];
    for (const a of JSON.parse(readFileSync(`${results}/${file}`, 'utf8'))) (answers[name] ??= {})[a.file] = a;
  }
  const { cleanSpeech } = await loadModule('src/shared/fusion.ts');
  if (command === 'same') {
    const pairs = clips.map((c) => [answers.today?.[c.file], answers.extension?.[c.file]]);
    const missing = pairs.filter(([a, b]) => !a || !b).length;
    const other = pairs.filter(([a, b]) => a && b && (a.language !== b.language || cleanSpeech(a.text) !== b.text)).length;
    console.log(`${clips.length} clips: ${missing} missing, ${other} different`);
    process.exit(missing || other ? 1 : 0);
  }
  const asked = process.argv.slice(4);
  const options = {};
  for (const name of asked.length ? ['today', ...asked] : Object.keys(answers)) {
    const [models, ...limits] = name.split(':');
    const limit = Object.fromEntries(limits.map((l) => [l.split('=')[0], Number(l.split('=')[1])]));
    const [first, writer = first] = models.split('+');
    options[name] = Object.fromEntries(
      Object.entries(answers[first]).map(([file, a]) => [file, kept({ ...a, text: answers[writer][file].text, sure: answers[writer][file].sure }, cleanSpeech, limit)]),
    );
  }
  const signed = (n) => `${n > 0 ? '+' : ''}${n.toFixed(1)}`;
  for (const { name, ...groups } of score(clips, options)) {
    console.log(`\n${name}`);
    for (const [group, g] of Object.entries(groups))
      console.log(
        `  ${group.padEnd(17)}`,
        g.error === undefined
          ? `${g.worded}/${g.clips} gave words`
          : `${g.error.toFixed(1)}% wrong (${signed(g.change)}, ${signed(g.spread[0])} to ${signed(g.spread[1])}), ${g.lost}/${g.clips} lost`,
      );
  }
}
