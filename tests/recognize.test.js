import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The real recognizers are exercised by the packaged browser test and
// scripts/bench-media.mjs. This pins what is done with their answers.
const state = vi.hoisted(() => ({ language: 'en', text: '', decodes: [], encoded: [], windows: [], silence: 0.01 }));
vi.mock('tesseract.js', () => ({ createWorker: vi.fn(), OEM: {}, PSM: {} }));
vi.mock('@huggingface/transformers', () => ({
  Tensor: class { constructor(value) { this.value = value; } },
  pipeline: async () => ({
    processor: {
      feature_extractor: async (_audio, options) => {
        state.windows.push(options.max_length);
        return { input_features: { ort_tensor: 'features' } };
      },
    },
    tokenizer: { decode: () => state.text },
    model: Object.assign(async ({ encoder_outputs }) => {
      // Without the finished encoding the library would encode the sound again.
      expect(encoder_outputs.value).toBe('encoded');
      const scores = new Float32Array(50_400).fill(-30);
      scores[{ en: 2, hi: 3, ur: 4, none: 9 }[state.language]] = Math.log(1 - state.silence);
      scores[50_362] = Math.log(state.silence);
      return { logits: { data: scores } };
    }, {
      sessions: { model: { run: async (inputs) => { state.encoded.push(inputs); return { last_hidden_state: 'encoded' }; } } },
      generation_config: { decoder_start_token_id: 1, lang_to_id: { '<|en|>': 2, '<|hi|>': 3, '<|ur|>': 4 } },
      generate: async ({ encoder_outputs, ...options }) => {
        expect(encoder_outputs.value).toBe('encoded');
        state.decodes.push(options);
        return { tolist: () => [[5, 6]] };
      },
    }),
  }),
}));
const { recognize } = await import('../src/model/recognize.ts');
const { sourceOutcomes } = await import('../src/shared/provenance.ts');
const sample = { audio: 'sampled', pcm: btoa('\0'.repeat(64)) };

beforeEach(() => { state.decodes = []; state.encoded = []; state.windows = []; });
afterEach(() => { state.language = 'en'; state.silence = 0.01; });

it('uses English speech, transcribed and never translated', async () => {
  state.text = ' Today we will cook a simple meal. ';
  const { speech, report } = await recognize(sample);
  expect(speech).toBe('Today we will cook a simple meal.');
  expect(report).toMatchObject({ speech: 'read', detectedLanguage: 'en', language: 'en', speechTask: 'transcribe' });
  expect(state.decodes).toEqual([expect.objectContaining({ language: 'en', task: 'transcribe' })]);
});

it.each([['hi', 'hi'], ['ur', 'ur'], ['none', 'unknown']])('does not decode %s speech, and says why', async (language, detected) => {
  state.language = language;
  state.text = 'Today we will cook a simple meal.';
  const { speech, report } = await recognize(sample);
  expect(speech).toBe('');
  expect(state.decodes).toEqual([]);
  expect(report).toEqual({ ocr: 'unavailable', speech: 'unsupported-language', detectedLanguage: detected, language: 'other' });
  expect(sourceOutcomes({ mediaReport: report }).speech).toBe('unsupported-language');
});

it('reports English speech with nothing usable as empty, not unsupported', async () => {
  state.text = 'Thank you.';
  expect((await recognize(sample)).report.speech).toBe('empty');
});

it('encodes the sound once, in a short window that still holds the longest sample', async () => {
  state.text = 'Today we will cook a simple meal.';
  await recognize(sample);
  expect(state.encoded).toEqual([{ input_features: 'features' }]);
  expect(state.windows).toHaveLength(1);
  // The recorder never sends more than 220,000 base64 characters of 16-bit sound.
  expect(state.windows[0]).toBeGreaterThan((220_000 * 3) / 4 / 2);
  expect(state.windows[0]).toBeLessThan(30 * 16_000);
});

it('does not write words for a sample that is probably silence or music', async () => {
  state.text = 'Words the model made up.';
  state.silence = 0.6;
  const { speech, report } = await recognize(sample);
  expect(speech).toBe('');
  expect(state.decodes).toEqual([]);
  expect(report).toMatchObject({ speech: 'empty', detectedLanguage: 'en' });
  state.silence = 0.4;
  expect((await recognize(sample)).speech).toBe('Words the model made up.');
});

it('still names another language when silence scores higher', async () => {
  Object.assign(state, { language: 'hi', silence: 0.9 });
  expect((await recognize(sample)).report).toMatchObject({ speech: 'unsupported-language', detectedLanguage: 'hi' });
});
