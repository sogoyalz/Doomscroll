import { cleanSpeech } from '@shared/fusion.js';
import type { AutomaticSpeechRecognitionPipeline, Tensor } from '@huggingface/transformers';

// Kept apart from loading the model so scripts/compare-speech.mjs measures this
// very code, not a copy of it.

/** Whisper's answer for "no speech". The library never lets the model choose it, so its score is read here. */
const NO_SPEECH = 50362;
/** Above this score a sample is not read. Chosen in docs/research/SMALL_SPEECH_MODEL.md. */
const LIKELY_SILENCE = 0.5;

function firstAnswer(scores: Float32Array, languages: Record<string, number>) {
  let best = 0;
  for (let i = 1; i < scores.length; i++)
    if (i !== NO_SPEECH && scores[i]! > scores[best]!) best = i;
  const top = Math.max(scores[best]!, scores[NO_SPEECH] ?? -Infinity);
  let all = 0;
  for (const score of scores) all += Math.exp(score - top);
  const name = Object.keys(languages).find((k) => languages[k] === best);
  return {
    detectedLanguage: name?.slice(2, -2) ?? 'unknown',
    silence: Math.exp((scores[NO_SPEECH] ?? -Infinity) - top) / all,
  };
}

export async function listen(
  { model, processor, tokenizer }: AutomaticSpeechRecognitionPipeline,
  makeTensor: new (...args: ConstructorParameters<typeof Tensor>) => Tensor,
  audio: Float32Array,
  seconds: number,
) {
  // Encoding is most of the work, and it grows with the length of the sound. So give
  // the model a short window instead of 30 seconds, and use one encoding for both
  // finding the language and writing the words.
  const { input_features } = await processor.feature_extractor!(audio, {
    max_length: seconds * 16_000,
  });
  const { last_hidden_state } = await model.sessions.model.run({
    input_features: input_features.ort_tensor,
  });
  const encoder_outputs = new makeTensor(last_hidden_state);
  // Transformers.js defaults to English when no language is supplied. So ask for the
  // first answer after Whisper's start token, which scores every language and silence.
  const config = model.generation_config as NonNullable<typeof model.generation_config> & {
    lang_to_id: Record<string, number>;
  };
  const { logits } = await model({
    encoder_outputs,
    decoder_input_ids: new makeTensor('int64', [BigInt(config.decoder_start_token_id!)], [1, 1]),
  });
  const { detectedLanguage, silence } = firstAnswer(logits.data, config.lang_to_id);
  // Only English is used. Published word error rates for this model size in
  // Hindi are above 100%, so its words, transcribed or translated into
  // English, are not evidence of what was said. Stop before decoding rather
  // than keep text that looks usable; the report says which language it was.
  if (detectedLanguage !== 'en') return { detectedLanguage, language: 'other' as const, text: '' };
  // Music and noise can still be scored as English, and the model then invents words.
  if (silence > LIKELY_SILENCE) return { detectedLanguage, language: 'en' as const, text: '' };
  const written = await model.generate({
    inputs: input_features,
    encoder_outputs,
    language: 'en',
    task: 'transcribe',
    max_new_tokens: 64,
    do_sample: false,
  });
  if (!('tolist' in written)) throw new Error('Invalid speech output');
  const raw = tokenizer.decode(written.tolist()[0], { skip_special_tokens: true });
  return { detectedLanguage, language: 'en' as const, text: cleanSpeech(raw) };
}
