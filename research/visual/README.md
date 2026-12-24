# Offline visual experiments

Keep these experiments out of the extension. They use drawings over public photographs, never live Reels. The [manifest](pictures.json) records source, credit, licence and hashes. The [model list](models.json) records conversions and provenance limits. No weights, pictures or video files are committed.

## Findings on this machine

Apple M5, Node 22.20, ffmpeg 9.1. [Results](results/) include the complete breakdowns. The [criteria](choices.mjs) predate the first measurements.

- On the first 54 generated clips, across 162 simulated views, selecting up to three frames as the picture changed covered 87.8% of visible texts versus 66.1% with fixed looks. Scene coverage rose from 73.0% to 88.5%. One adaptive frame barely helped (53.9% versus 53.6%). The adaptive score took 2 ms at p95 in Chromium, plus a separate frame copy at 3.6 ms p95. Looking every 300 ms still means more work than three fixed looks.
- Across the first 54 clips, multi-frame OCR found 71 of 126 text overlays versus 26 with one frame. Median reading cost rose from 373 to 542 ms. A match requires at least 60% of the words, allowing near matches. Of 80 repeat lines, 77 were merged. Ten of 99 recognized interface lines survived filtering. Subtitle scoring excludes unreadable lines.
- The first detector missed the limit for lost words (2.1% versus 2%). The first reader invented one word on blank frames versus zero. After adjusting the detector and confidence threshold, the second 54 clips used **new photographs and seeds but repeated sentences**. The second run checks visual variation only.
- Across 157 second-run samples, best-matching character error fell from 40.1% to 28.7% in English, 61.3% to 48.3% in Hindi and 36.9% to 28.5% in Hinglish. Overall median reading time dropped from 202 to 109 ms. Invented words fell from one to zero on blank inputs but rose from 15 to 17 overall. Skipping frames without regions lost 6 of 345 readable words and would save just 10.4% of reading time, missing the 25% target. Timing varies with system load and parallel readers.
- In the second run, adaptive sampling covered 88.0% of visible texts versus 64.9% with fixed looks. Multi-frame OCR found 65 of 126 overlays versus 26, at a median 272 versus 190 ms. The line filter merged 70 of 72 repeats without joining different texts and removed 90 of 95 recognized interface lines.

The image study compared one sentence per category against 80 pictures with broad groups assigned by the fixture manifest. The tall version crops each picture and adds interface text. All runs used one Chromium WASM thread. RSS deltas include browser overhead and can count shared pages repeatedly.

| Image encoder | Vision MB | Median ms | Peak added RSS MB | Correct original | Correct tall |
| --- | ---: | ---: | ---: | ---: | ---: |
| TinyCLIP | 9 | 75 | 471 | 62/80 | 58/80 |
| CLIP B/32 | 89.1 | 315 | 693 | 69/80 | 58/80 |
| SigLIP2 B/16 | 94.6 | 696 | 686 | 51/80 | 44/80 |

None met the combined size, speed and correctness criteria. Movies, talking heads and educational demonstrations had too few examples. These measurements cannot establish Instagram accuracy.

## Reproduction

Run from the repository root after installing locked dependencies, Playwright Chromium and ffmpeg. Use the existing local picture cache or populate it with `node research/visual/fetch-pictures.mjs`. The first experiment used commit `6e5a174`. Current defaults implement the follow-up.

```sh
node research/visual/make-clips.mjs second
node research/visual/reading.mjs second --ways 'today;chosen'
node research/visual/regions-check.mjs second
node research/visual/frames.mjs second
node research/visual/whole.mjs second
```

Use `test` clips for `look-speed.mjs`. To repeat the image comparison, check the model provenance first, then use `fetch-models.mjs`, follow the setup in `split_tinyclip.py`, and run `node research/visual/images.mjs tinyclip` (also `clip-b32` and `siglip2-b16`). Each benchmark accepts `--json path`. Local graphics, fonts and CPU load affect the results.
