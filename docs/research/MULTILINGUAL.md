# Multilingual experiments, 23 December 2026

Keep the encoders in research. The next comparison with human labels should include Indic E5 with and without hashtag splitting and transliteration.

The [protocol](../../research/multilingual/MEASURES.md) uses 23 fictional items for development and 23 for checking. Each retrieval searches its own half, so there are 23 possible matches per query. The check has 92 rewrites and 276 pair comparisons. Stability measures how often the nearest topic stays the same. Ranking measures how often a rewrite is closer than an edit. Neither measures correctness on Reels.

| Encoder | Stability % | Ranking % | Matching translation % | Model files MB | Load ms | Median inference ms | Peak added RSS MB |
|---|---:|---:|---:|---:|---:|---:|---:|
| Full multilingual E5 Small | 44.6 | 51.8 | 73.2 | 135.4 | 828–1594 | 42–52 | 547–556 |
| E5 Mini rebuilt from original | 45.7 | 51.8 | 73.9 | 59.4 | 365–790 | 40–66 | 275–333 |
| Indic E5 Small | 43.5 | 71.4 | 97.9 | 57.4 | 411–520 | 47–59 | 288–326 |
| Hinglish Embed Small | 51.1 | 52.2 | 80.4 | 40.6 | 713–734 | 60–66 | 141–164 |
| Multilingual MiniLM | 40.2 | 50.4 | 64.5 | 135.4 | 990–1536 | 44–61 | 330–609 |
| Character groups | 45.7 | 53.6 | 21.7 | — | — | — | — |

The cleaning chosen on development raised Indic stability to 59.8% but reduced ranking to 70.7%. E5 Mini reached 47.8% and 67.4% respectively. Stripping hidden spaces restored all 23 E5 Mini topics from 6. The transliteration rules matched only 20.8% of 3,647 Aksharantar test spellings exactly. Avoid automatic rewriting of visible text. Context improved Hindi detection on invented captions but lowered recognition of borrowed English words from 90.7% to 60.5%.

Chromium 160 on an Apple M5 with 16 GB, two fresh browsers per model, 30 synthetic inputs each, single-thread WASM. These are ranges on a busy machine. Peak RSS sums browser processes sampled every 150 ms, which can double-count shared memory or miss peaks. Final deltas sometimes went negative as memory was reclaimed. [Raw results](../../research/multilingual/results/browser-time.json) include p95.

[Failure tests](../../research/multilingual/results/browser-break.json) found that the same worker still failed after restoring a truncated model, missing or truncated WASM, or simulated missing SIMD. After the fault was removed, replacing the worker on the same page returned the reference vector in all nine cases (cosine 1.0000 to four decimals). This includes restoring simulated SIMD support. A new worker cannot add SIMD to unsupported hardware. Fall back to rules there. Altering 2,000 model bytes produced no error on one input. Keep file checks before loading.

## Reproduction

The Python 3.11 clean build matched all four pinned outputs. The original 470.3 MB ONNX file became 118.3 MB at eight bits before vocabulary trimming. Across 138 fictional inputs, median vector cosine to full precision was 0.99906, minimum 0.99804. The original source is pinned separately from the earlier converted copy. Check upstream data rights before distribution, especially the alignment data and GooAQ cited by Hinglish Embed Small. No model or downloaded text ships here.

Run from the repository root with dependencies installed and Chromium available. The first two commands download models and public data. Word experiments also require the macOS dictionary at `/usr/share/dict/words`. The [data preparation script](../../research/multilingual/prepare-data.py) pins COMI-LINGUA and Aksharantar. The latter uses only the four source subsets in [word-data](../../research/multilingual/lib/word-data.mjs).

```sh
sh research/multilingual/make-small-encoder.sh .dev/rebuild
python3 research/multilingual/prepare-data.py .dev/multi
cp -R .dev/rebuild/multilingual-e5-small-en-hi-original .dev/multi/set/
node research/multilingual/quantization.mjs .dev/rebuild
node research/multilingual/run.mjs words
node research/multilingual/run.mjs compare --split check --encoder indic-e5-small
node research/multilingual/run.mjs clean --split check --encoder indic-e5-small
node research/multilingual/run.mjs table
node research/multilingual/browser.mjs time --encoder multilingual-e5-small-en-hi-original,indic-e5-small,multilingual-e5-small,paraphrase-multilingual-MiniLM-L12-v2,hinglish-embed-small --runs 2 --views 30
node research/multilingual/browser.mjs break --encoder multilingual-e5-small-en-hi-original
```

## Is the licence question settled?

For the full model, yes. Its original repository states MIT and carries the full-precision ONNX file. With onnxruntime 1.17.3 and the settings in `make-small-encoder.py`, that file gives all 347 number tables of the converted copy bit for bit, so the unlicensed copy is no longer needed. Two empty folders (Python 3.10 and 3.11) gave identical files, and on the 90 captions of [SMALL_TEXT_MODEL.md](SMALL_TEXT_MODEL.md) every vector equals the present small copy. A newer onnxruntime gives another file. The test build still uses the old copy: switching means changing its folder name in `scripts/lib/build-variant.mjs`.

## Continue or stop

Points are the mean of stability and ranking on the check half; one caption is about four points of stability, so small differences mean nothing. *Open sentences* are 500 of COMI-LINGUA, mostly news, searched among each other in all six directions. English and romanized text share names there: letter groups alone find 95%, but only 9% between Devanagari and romanized.

| Idea | Verdict | Number that decided |
|---|---|---|
| E5 Mini from the original files | Continue, replace the present copy | same vectors on 90 of 90 captions |
| Indic E5 Small | Continue, best candidate | open sentences 99.8% against 94.5% for E5 Mini; similar size and speed. Overlap with its training text was not checked |
| Hindi words to Devanagari by rule, for the model only | Continue | E5 Mini: ranking 51.8 → 64.5, open sentences 94.5 → 98.0%, but stability 45.7 → 43.5 |
| Splitting hashtags by counted words, on top | Continue | E5 Mini 54.0 → 57.6 points, Indic 61.4 → 65.3 |
| Removing invisible characters | Continue | one between every letter: topic kept 6 of 23, after removal 23 of 23 |
| Language of each word, letter groups | Continue as a helper | 89% English, 88% Hinglish on words tagged by people; 93% and 84% on unseen words |
| Naming topics by nearest description in Hinglish | Stop as the only method | 40 to 51% stable for every model, letter groups 46% |
| Folding spelling variants before the model | Stop | open sentences 94.5 → 87.9% for E5 Mini |
| Devanagari to Latin | Stop | twins 73.9 → 66.6% for E5 Mini |
| NFC, NFKC, nukta | Stop | the tokenizer already does the first two; without nukta 22 of 23 topics stay |
| Multilingual MiniLM | Stop | open sentences 74.4% |
| Hinglish Embed Small | Stop for now | open sentences 96.3%; the licence of one training set could not be confirmed by others who used it |
