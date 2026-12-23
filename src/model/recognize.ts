import { cleanSpeech } from '@shared/fusion.js';
import { keepNearWhite, PAGE_MODE, readFrame } from '@shared/reading.js';
import { createWorker, OEM, type PSM, type Worker } from 'tesseract.js';
import { pipeline, Tensor, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
import { SPEECH_SECONDS } from '@shared/runtime.js';
import type { MediaSample, MediaReport } from '@shared/media.js';

let reader: Worker | undefined;
let whisper: AutomaticSpeechRecognitionPipeline | undefined;
async function read(frame: string) {
  const root = new URL('/runtime/', location.href).href;
  reader ??= await createWorker(['eng', 'hin'], OEM.LSTM_ONLY, {
    corePath: root + 'ocr-core.wasm.js',
    workerPath: root + 'ocr-worker.js',
    workerBlobURL: false,
    langPath: root,
    cacheMethod: 'none',
    errorHandler: () => undefined,
  });
  const worker = reader;
  return readFrame(async (look) => {
    await worker.setParameters({ tessedit_pageseg_mode: PAGE_MODE[look] as PSM });
    const image = look === 'blocks' ? frame : await nearWhite(frame);
    return (await worker.recognize(image, {}, { text: true, blocks: true })).data;
  });
}

async function nearWhite(frame: string): Promise<Blob> {
  const bytes = Uint8Array.from(atob(frame.slice(frame.indexOf(',') + 1)), (c) => c.charCodeAt(0));
  const picture = await createImageBitmap(new Blob([bytes], { type: 'image/jpeg' }));
  const canvas = new OffscreenCanvas(picture.width, picture.height);
  const context = canvas.getContext('2d')!;
  context.drawImage(picture, 0, 0);
  picture.close();
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  keepNearWhite(image.data);
  context.putImageData(image, 0, 0);
  return canvas.convertToBlob({ type: 'image/png' });
}

async function transcribe(pcm: string) {
  const bytes = Uint8Array.from(atob(pcm), (c) => c.charCodeAt(0));
  const audio = Float32Array.from(new Int16Array(bytes.buffer), (n) => n / 32768);
  whisper ??= await pipeline('automatic-speech-recognition', 'whisper-base', {
    device: 'wasm',
    dtype: 'q8',
  });
  const { model, processor, tokenizer } = whisper;
  // Encoding is most of the work, and it grows with the length of the sound. So give
  // the model a short window instead of 30 seconds, and use one encoding for both
  // finding the language and writing the words.
  const { input_features } = await processor.feature_extractor!(audio, {
    max_length: SPEECH_SECONDS * 16_000,
  });
  const { last_hidden_state } = await model.sessions.model.run({
    input_features: input_features.ort_tensor,
  });
  const sound = { inputs: input_features, encoder_outputs: new Tensor(last_hidden_state) };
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

export async function recognize(sample: MediaSample) {
  const report: MediaReport = {
    ocr: 'unavailable',
    speech: sample.audio === 'sampled' ? 'empty' : sample.audio,
  };
  let ocr = '';
  let speech = '';
  if (sample.frame) {
    try {
      const text = await read(sample.frame);
      report.ocr = text ? 'read' : 'empty';
      ocr = text;
    } catch {
      report.ocr = 'failed';
      await reader?.terminate().catch(() => undefined);
      reader = undefined;
    }
  }
  if (sample.pcm) {
    try {
      const { text, language, detectedLanguage } = await transcribe(sample.pcm);
      report.detectedLanguage = detectedLanguage;
      report.language = language;
      if (language === 'en') report.speechTask = 'transcribe';
      report.speech = text ? 'read' : language === 'other' ? 'unsupported-language' : 'empty';
      speech = text;
    } catch {
      report.speech = 'failed';
    }
  }
  return { report, ocr, speech };
}
