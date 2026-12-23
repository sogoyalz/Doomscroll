import { cleanSpeech } from '@shared/fusion.js';
import { createWorker, OEM, PSM, type Worker } from 'tesseract.js';
import { pipeline, type AutomaticSpeechRecognitionPipeline } from '@huggingface/transformers';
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
  await reader.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT });
  const { data } = await reader.recognize(frame, {}, { text: true, blocks: true });
  const words = (data.blocks ?? []).flatMap((b) =>
    b.paragraphs.flatMap((p) => p.lines.flatMap((line) => line.words)),
  );
  const text = words.length
    ? words
        .filter((w) => w.confidence >= 65)
        .map((w) => w.text)
        .join(' ')
    : data.confidence >= 65
      ? data.text
      : '';
  return /(?:[a-z]{3}|[\u0900-\u097f]{3})/iu.test(text) ? text.trim().slice(0, 350) : '';
}

async function transcribe(pcm: string) {
  const bytes = Uint8Array.from(atob(pcm), (c) => c.charCodeAt(0));
  const audio = Float32Array.from(new Int16Array(bytes.buffer), (n) => n / 32768);
  whisper ??= await pipeline('automatic-speech-recognition', 'whisper-base', {
    device: 'wasm',
    dtype: 'q8',
  });
  // Transformers.js defaults to English when no language is supplied.
  // Generate just the language token from Whisper's start token first.
  const { input_features } = await whisper.processor(audio);
  const config = whisper.model.generation_config!;
  const ids = await whisper.model.generate({
    inputs: input_features,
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
  const result = await whisper(audio, {
    language: 'en',
    task: 'transcribe',
    max_new_tokens: 64,
    do_sample: false,
  });
  const raw = (Array.isArray(result) ? result[0]?.text : result.text) ?? '';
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
