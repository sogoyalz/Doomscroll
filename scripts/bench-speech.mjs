// Synthetic PCM only, signed 16-bit mono 16 kHz. Prints model output to stdout.
import { readFileSync } from 'node:fs';
import { pipeline, env } from '@huggingface/transformers';
env.allowRemoteModels = false;
env.localModelPath = process.cwd() + '/public/models/';
const start = performance.now();
const model = await pipeline('automatic-speech-recognition', 'whisper-base', { dtype: 'q8' });
const elapsed = (t) => Math.round(performance.now() - t);
console.log('init ms', elapsed(start));
const pcm = process.argv.slice(2).map((f) => {
  const b = readFileSync(f);
  return Float32Array.from(
    new Int16Array(b.buffer, b.byteOffset, b.byteLength / 2),
    (x) => x / 32768,
  );
});
const [en, hi, mix] = pcm;
const tune = Float32Array.from(
  { length: 80000 },
  (_, j) =>
    0.045 *
    Math.sin((2 * Math.PI * [330, 440, 523, 392][Math.floor(j / 4000) % 4] * j) / 16000),
);
for (const [id, audio] of Object.entries({
  en,
  hi,
  mix,
  short: hi.slice(0, 26000),
  mixedMusic: mix.map((s, i) => s + tune[i]),
  music: tune,
  switched: Float32Array.from([...hi.slice(0, 32000), ...en]),
})) {
  const t = performance.now();
  const { input_features } = await model.processor(audio);
  const token = Number(
    (
      await model.model.generate({
        inputs: input_features,
        decoder_input_ids: [50258],
        max_new_tokens: 1,
      })
    ).tolist()[0][1],
  );
  console.log(
    id,
    'auto',
    Object.keys(model.model.generation_config.lang_to_id).find(
      (k) => model.model.generation_config.lang_to_id[k] === token,
    ),
    elapsed(t),
  );
  for (const language of ['en', 'hi']) {
    const time = performance.now();
    console.log(
      language,
      (
        await model(audio, {
          language,
          task: 'transcribe',
          max_new_tokens: 64,
          do_sample: false,
        })
      ).text,
      elapsed(time),
    );
  }
}
console.log(process.resourceUsage());
