import { cleanSpeech } from '@shared/fusion.js';
import type { AutomaticSpeechRecognitionPipeline, Tensor } from '@huggingface/transformers';

// Kept apart from loading the model so scripts/compare-speech.mjs measures this
// very code, not a copy of it.
export async function listen(
  { model, processor, tokenizer }: AutomaticSpeechRecognitionPipeline,
  makeTensor: new (...args: ConstructorParameters<typeof Tensor>) => Tensor,
  audio: Float32Array,
) {
  // Encoding the sound is most of the work. Do it once, and use the result both to
  // find the language and to write the words.
  // The library drops an encoding it is given, and encodes again, unless the model
  // lists it as an input. tests/speech.test.js counts this with the real library.
  if (!model.forward_params.includes('encoder_outputs')) model.forward_params.push('encoder_outputs');
  const { input_features } = await processor(audio);
  const { last_hidden_state } = await model.sessions.model.run({
    input_features: input_features.ort_tensor,
  });
  const sound = { inputs: input_features, encoder_outputs: new makeTensor(last_hidden_state) };
  // Transformers.js defaults to English when no language is supplied.
  // Generate just the language token from Whisper's start token first.
  const config = model.generation_config!;
  const ids = await model.generate({
    ...sound,
    decoder_input_ids: [config.decoder_start_token_id!],
    max_new_tokens: 1,
  });
  if (!('tolist' in ids)) throw new Error('Invalid language output');
  const token = Number(ids.tolist()[0][1]);
  const languages = (config as typeof config & { lang_to_id: Record<string, number> })
    .lang_to_id;
  const detected = Object.keys(languages).find((k) => languages[k] === token);
  const detectedLanguage = detected?.slice(2, -2) ?? 'unknown';
  // Only English is used. Published word error rates for this model size in
  // Hindi are above 100%, so its words, transcribed or translated into
  // English, are not evidence of what was said. Stop before decoding rather
  // than keep text that looks usable; the report says which language it was.
  if (detectedLanguage !== 'en') return { detectedLanguage, language: 'other' as const, text: '' };
  const written = await model.generate({
    ...sound,
    language: 'en',
    task: 'transcribe',
    max_new_tokens: 64,
    do_sample: false,
  });
  if (!('tolist' in written)) throw new Error('Invalid speech output');
  const raw = tokenizer.decode(written.tolist()[0], { skip_special_tokens: true });
  return { detectedLanguage, language: 'en' as const, text: cleanSpeech(raw) };
}
