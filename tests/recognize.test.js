import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The real recognizers are exercised by the packaged browser test and
// scripts/bench-media.mjs. This pins what is done with their answers.
const state = vi.hoisted(() => ({ language: 'en', text: '', decodes: [] }));
vi.mock('tesseract.js', () => ({ createWorker: vi.fn(), OEM: {}, PSM: {} }));
vi.mock('@huggingface/transformers', () => ({
  pipeline: async () => {
    const run = async (_audio, options) => {
      state.decodes.push(options);
      return { text: state.text };
    };
    run.processor = async () => ({ input_features: [] });
    run.model = {
      generation_config: { decoder_start_token_id: 1, lang_to_id: { '<|en|>': 2, '<|hi|>': 3, '<|ur|>': 4 } },
      generate: async () => ({ tolist: () => [[1, { en: 2, hi: 3, ur: 4, none: 9 }[state.language]]] }),
    };
    return run;
  },
}));
const { recognize } = await import('../src/model/recognize.ts');
const { sourceOutcomes } = await import('../src/shared/provenance.ts');
const sample = { audio: 'sampled', pcm: btoa('\0'.repeat(64)) };

beforeEach(() => { state.decodes = []; });
afterEach(() => { state.language = 'en'; });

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
