// @vitest-environment node
import { expect, it } from 'vitest';
import { Tensor as RuntimeTensor } from 'onnxruntime-node';
import { Tensor, WhisperForConditionalGeneration } from '@huggingface/transformers';
import { listen } from '../src/model/speech.ts';

// The real library with a made-up model of ten tokens, so this notices when the
// library stops accepting a finished encoding. It then encodes the sound again,
// which gives the same words and only shows as lost time.
const START = 1, EN = 2, HI = 3, WRITE = 4, PLAIN = 5, WORD = 6, END = 7;

function speaker(language) {
  const seen = { encoded: 0, steps: 0 };
  const floats = (dims, at) => {
    const data = new Float32Array(dims.reduce((a, b) => a * b, 1));
    if (at !== undefined) data[data.length - dims.at(-1) + at] = 9;
    return new RuntimeTensor('float32', data, dims);
  };
  const model = new WhisperForConditionalGeneration(
    { model_type: 'whisper', is_encoder_decoder: true, vocab_size: 10, decoder_layers: 1, decoder_attention_heads: 1, encoder_layers: 1, encoder_attention_heads: 1, d_model: 4, max_source_positions: 2, normalized_config: {} },
    {
      model: { inputNames: ['input_features'], outputNames: ['last_hidden_state'], run: async () => { seen.encoded++; return { last_hidden_state: floats([1, 2, 4], 1) }; } },
      decoder_model_merged: {
        inputNames: ['input_ids', 'encoder_hidden_states'],
        outputNames: ['logits'],
        inputMetadata: [],
        run: async ({ input_ids, encoder_hidden_states }) => {
          expect([...encoder_hidden_states.data]).toEqual([0, 0, 0, 0, 0, 9, 0, 0]);
          seen.steps++;
          const last = Number(input_ids.data.at(-1));
          return { logits: floats([1, input_ids.dims[1], 10], { [START]: language, [PLAIN]: WORD, [WORD]: END }[last]) };
        },
      },
    },
    { generation_config: {
      decoder_start_token_id: START, eos_token_id: END, is_multilingual: true, no_timestamps_token_id: PLAIN,
      lang_to_id: { '<|en|>': EN, '<|hi|>': HI }, task_to_id: { transcribe: WRITE },
    } },
  );
  const written = [];
  return {
    seen,
    written,
    model,
    processor: async () => ({ input_features: new Tensor('float32', new Float32Array(8), [1, 2, 4]) }),
    tokenizer: { decode: (ids) => { written.push(ids.map(Number)); return ' A good meal. '; } },
  };
}

it('encodes the sound once for both the language and the words', async () => {
  const whisper = speaker(EN);
  expect(await listen(whisper, Tensor, new Float32Array(16))).toEqual({ detectedLanguage: 'en', language: 'en', text: 'A good meal.' });
  expect(whisper.written).toEqual([[START, EN, WRITE, PLAIN, WORD, END]]);
  expect(whisper.seen.encoded).toBe(1);
  await listen(whisper, Tensor, new Float32Array(16));
  expect(whisper.seen.encoded).toBe(2);
});

it('stops after the language when it is not English', async () => {
  const whisper = speaker(HI);
  expect(await listen(whisper, Tensor, new Float32Array(16))).toEqual({ detectedLanguage: 'hi', language: 'other', text: '' });
  expect(whisper.seen).toEqual({ encoded: 1, steps: 1 });
});
