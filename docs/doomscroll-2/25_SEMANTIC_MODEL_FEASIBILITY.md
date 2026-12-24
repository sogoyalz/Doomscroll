# Semantic embedding models: feasibility

**Recommendation:** do not ship an embedding model now. Keep the rules as the default build and
the zero-shot model as the experimental build. If multilingual recognition becomes a priority
*and* labelled Hindi and Hinglish data exists, revisit multilingual-e5-small as a separate opt-in
build. It is the only option that showed a multilingual advantage in this check, and that
advantage was measured on eight sentences.

## Candidates

Sizes are the ONNX int8 files in the public model hub, read from its API on 2026-12-14. Licenses
are those of the base models. Hindi coverage is as listed on the model card.

| Model                                     | int8 ONNX | License    | Hindi listed |
| ----------------------------------------- | --------- | ---------- | ------------ |
| all-MiniLM-L6-v2                          | 23 MB     | Apache-2.0 | no (English) |
| paraphrase-multilingual-MiniLM-L12-v2     | 118 MB    | Apache-2.0 | yes          |
| multilingual-e5-small                     | 118 MB    | MIT        | yes          |
| LaBSE                                     | 471 MB    | Apache-2.0 | yes          |
| Zero-shot NLI (current experimental build) | 73.9 MB package | (see 05) | no (English NLI) |

LaBSE is excluded on size alone. Every candidate runs in transformers.js (WASM, with optional
WebGPU), the same runtime the experimental build already uses. An extension would need the model
bundled, since there is no remote download in the package. That makes the package roughly 25–120
MB larger.

## Bounded prototype (`scripts/embedding-feasibility.mjs`, not shipped)

The classifier takes the cosine similarity between the caption and the same category descriptions
the zero-shot build uses. Its abstention margin was chosen on dev only; the chosen margin was 0
for all three models.

The run used Node with onnxruntime-node on the CPU of an Apple M5, after a warm disk cache. This
is **not** a browser measurement: WASM in an extension worker is slower and WebGPU can be faster,
so these numbers are lower bounds for load time and memory.

| Model                  | Cold load | RSS added | Latency median / p95 | Dev acc (rules 0.866) | Holdout acc (rules 0.854) | Hindi/Hinglish probes (rules 5/8) |
| ---------------------- | --------- | --------- | -------------------- | --------------------- | ------------------------- | --------------------------------- |
| all-MiniLM-L6-v2       | 0.1 s     | 78 MB     | 1.3 / 1.6 ms         | 0.746                 | 0.688                     | 2/8                               |
| paraphrase-multi-L12   | 0.6 s     | 576 MB    | 2.7 / 3.3 ms         | 0.716                 | 0.729                     | 5/8                               |
| multilingual-e5-small  | 0.6 s     | 596 MB    | 2.9 / 3.6 ms         | 0.687                 | 0.604                     | 7/8                               |
| Zero-shot NLI (shipped experimental) | — | —     | —                    | 0.91                  | 0.938                     | 1/8                               |

The probes are eight romanised-Hindi and Devanagari sentences written for this check: breakup,
sadness, exam anxiety, anger, food, cricket. They show whether a model maps the phrase near the
right description at all. They are not an accuracy estimate.

## Reading the results

- On English captions, no embedding model beats the rules or the zero-shot model. The
  nearest-description method is cruder than NLI.
- On the multilingual probes, multilingual-e5-small does best (7/8). The rules get 5/8 and the
  zero-shot model 1/8, which is effectively English-only. This is the one place embeddings help,
  and it is the case the current builds handle worst.
- The resident memory of the multilingual models (about 0.6 GB in Node) is the main cost for a
  browser extension worker that Chrome may evict at any time.
- A hybrid is plausible: rules first, an embedding model only for readable non-English text the
  rules abstain on. It needs labelled Hindi and Hinglish data to set its threshold. Without that
  data, any threshold would be tuned on the eight probes.

Not done:
- Browser (WASM/WebGPU) timings in the extension.
- Quality on real captions.
- Any labelled Hindi or Hinglish evaluation.
