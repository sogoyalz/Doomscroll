# Text model candidates (B12)

Status: tools and speed only. **No model has been chosen**, because no human-labelled Reels exist yet.

## Candidates

| Model | Files | Licence (base model card, read 23 December 2026) | Hindi listed |
|---|---|---|---|
| multilingual-e5-small | 135 MB | MIT | yes |
| paraphrase-multilingual-MiniLM-L12-v2 | 135 MB | Apache-2.0 | yes |
| all-MiniLM-L6-v2 | 24 MB | Apache-2.0 | no |
| nli-deberta-v3-xsmall (used by the experimental build today) | see `scripts/model-assets.json` | see [earlier notes](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/doomscroll-2/05_MODEL_RESEARCH.md) | no |

Revisions and file hashes are pinned in `scripts/encoder-models.json`. The first two converted copies state no licence of their own. Settle that before shipping either.

## Speed inside Chrome

Made-up captions up to about 350 characters, one WASM thread in a worker as in the extension, Chrome 156, Apple M5, 16 GB. Two runs each, shown as first / second. Budget from the roadmap: typical 150 ms, slow 500 ms.

| Model | Load | Typical caption | Slow caption (95th percentile) | Browser memory added at peak |
|---|---|---|---|---|
| multilingual-e5-small | 0.7 / 1.3 s | 31 / 33 ms | 71 / 117 ms | 975 / 957 MB |
| paraphrase-multilingual-MiniLM | 0.6 / 0.8 s | 28 / 30 ms | 69 / 91 ms | 958 / 832 MB |
| all-MiniLM-L6-v2 | 0.3 / 0.4 s | 20 / 22 ms | 45 / 55 ms | 555 / 556 MB |
| Today's model (topic and tone questions) | 0.7 / 0.9 s | **1547 / 1683 ms** | **3101 / 4600 ms** | 1173 / 637 MB |

- Today's model misses the time budget by about ten times: it reads each caption once per label. The others read it once.
- Memory is the cost of the two multilingual models: almost 1 GB at peak.
- An ordinary 8 GB laptop was **not** measured. It will be slower.
- Speed is not quality. An [earlier check](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/doomscroll-2/25_SEMANTIC_MODEL_FEASIBILITY.md) on developer-written captions found that the embedding models without training were *worse* than the rules in English and that E5 was better on eight Hindi and Hinglish sentences. That method is `describe` below; the two trained methods have no real result.

```sh
node scripts/bench-encoder.mjs --models FOLDER --model multilingual-e5-small --views 90
node scripts/bench-encoder.mjs --nli public/models --views 24
```

## Comparing quality, once labels exist

```sh
node scripts/predict-encoder.mjs $D --split dev --model multilingual-e5-small --models FOLDER --method logreg --accept 0 --name e5
node scripts/evaluate.mjs score $D e5-dev
node scripts/evaluate.mjs compare $D rules-dev e5-dev
```

- `describe` compares a caption with a sentence about each topic. No training.
- `centroid` compares it with the average training Reel of each label.
- `logreg` trains logistic regression on the sentence vectors.

The last two learn topic, tone and format separately, only from the `train` split, and only labels with at least five training Reels. The model is never downloaded by the script, vectors are never saved, and nothing here is part of the extension.

All three ran from start to finish on 112 made-up captions with the real E5 model. That shows the tools work, nothing about accuracy.

A [smaller copy of E5](SMALL_TEXT_MODEL.md) gives the same answers with half the memory.

## Not done

- Any quality result, per language or at all.
- Full precision against the small (8-bit) files, and the same vectors in Chrome and Node.
