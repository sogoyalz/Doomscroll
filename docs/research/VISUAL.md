# Reading and recognising pictures

**Result:** choosing up to three frames and reading only the places that look like text finds two and a half times as many texts on made-up clips, in about the same total reading time. Recognising the subject from the picture is not ready.

Research only. Nothing here is in any build. Everything was measured on **made-up clips** (drawn text over openly licensed photographs) and 80 photographs. **None of it is accuracy on Instagram**, and no real Reel was used.

## Recommendation

| Part | Decision | The number that decided it |
|---|---|---|
| Up to three frames that follow the picture | **Continue** | 88% of texts shown, against 65% for three fixed looks with more frames |
| The same with one frame | Stop | 55% against 52%: no real gain |
| Reading only text regions, enlarged, black on white | **Continue** | Letters wrong 45% → 34%, typical time 202 → 109 ms |
| Skipping frames without text, on its own | Stop | Saved 10% of reading time; the mark was 25% |
| Enlarging or sharpening the whole frame | Stop | Sharpening: 50% wrong against 47%. Enlarging: four times slower on training clips |
| Joining repeated lines, dropping app buttons | **Continue** | 97% of repeats and 95% of buttons gone, no real line lost |
| Recognising the subject from a picture | Stop for now | No model met accuracy and size together; all fell to 73% or less under captions and buttons |

Before any of this goes into the experimental build it needs permitted real frames with labels (B16, B17).

## How it was judged

[Marks and settings](../../research/visual/choices.mjs) were committed before the test clips were made. The first test (54 clips) missed two marks narrowly: skipping lost 2.1% of words (limit 2%), and one word was invented on a photograph without text. The detector and the certainty bar were changed, then judged once on 54 clips with new photographs and seeds. **That second round repeats the sentences of the first.**

| Unseen clips | First test, today → new | Second round, today → new | Mark met in the second round |
|---|---|---|---|
| Texts shown by the kept frames, 3 fixed → up to 3 chosen | 66 → 88% | 65 → 88% | Yes |
| Scenes shown | 73 → 89% | 73 → 89% | Yes |
| Frames kept per view | 2.7 → 2.2 | 2.7 → 2.2 | Yes |
| Letters wrong, English | 37 → 24% | 40 → 29% | Yes |
| Letters wrong, Hindi | 54 → 34% | 61 → 48% | Yes |
| Letters wrong, Hinglish | 52 → 32% | 37 → 29% | Yes |
| Invented words, frames without text | 0 → 1 | 1 → 0 | Yes |
| Invented words, frames with text | 10 → 31 | 14 → 17 | No mark set |
| Words lost by skipping / reading time saved | 2.1% / 26% | 1.7% / 10% | **No** |
| Texts found, whole path, 1 frame → up to 3 | 26 → 71 of 126 | 26 → 65 of 126 | No mark set |
| Total reading time, whole path | 29.0 → 33.0 s | 18.2 → 17.7 s | No mark set |

One look takes 1.1 ms in Chromium (95th percentile 2.0), plus 2.2 ms to copy the frame, up to 34 times per view. Subtitles were told from fixed text in 69 of 69 cases that could be read, on one simple layout.

**Still bad:** small, pale or tilted text (5 of 18 found). Yellow text needed its own rule. Text narrower than about 80 of 540 pixels is not looked for.

## Image models

80 photographs in nine groups, one sentence per group, never tuned. The group is the search each picture came from, checked by the program's author and not by independent readers. With so few pictures, a difference of five or less means little. Movies, talking heads and educational demonstrations were **not measured**: too few suitable openly licensed pictures.

| Model and image file | Size | Runs on | Typical time | Memory added at peak | Right | Right as a tall frame with captions |
|---|---|---|---|---|---|---|
| TinyCLIP 8M | 9 MB | WASM | 75 ms | 471 MB | 62 of 80 | 58 |
| TinyCLIP 8M | 17 MB | WebGPU | 13 ms | 333 MB | 63 | 55 |
| CLIP B/32 | 89 MB | WASM | 315 ms | 693 MB | 69 | 58 |
| CLIP B/32 | 53 MB | WebGPU | 19 ms | 506 MB | 73 | 58 |
| SigLIP2 B/16 | 95 MB | WASM | 696 ms | 686 MB | 51 | 44 |
| SigLIP2 B/16 | 55 MB | WebGPU | 32 ms | 945 MB | 51 | 41 |
| SigLIP2 B/16, full quality | 186 MB | WASM | 1,416 ms | 967 MB | 69 | 51 |
| SigLIP2 B/16, full quality | 186 MB | WebGPU | 32 ms | 1,001 MB | 59 | 49 |

- TinyCLIP is small and fast enough but missed the 80% mark (78%), and got 1 of 9 animated pictures.
- CLIP is accurate enough on plain pictures, but its smallest file is 53 MB (mark: 30 MB).
- SigLIP2 answers much worse from its small files, and worse on WebGPU than on WASM with the very same file (59 against 69). The cause was not found. Anything on WebGPU must be compared with WASM before it is trusted.
- MobileCLIP was not downloaded: its licence is Apple's own, not one of the open licences allowed here.

Memory counts shared parts more than once. Timings are from one Apple M5 that other work was using, so treat differences under about a third as noise.

## Run again

Needs ffmpeg and Playwright's Chromium. Add `--json file` to keep a result. The first test used commit `6e5a174`.

```sh
node research/visual/fetch-pictures.mjs && node research/visual/make-clips.mjs second
node research/visual/frames.mjs second                            # frames
node research/visual/reading.mjs second --ways "today;chosen"     # reading, before the next line
node research/visual/regions-check.mjs second                     # skipping
node research/visual/whole.mjs second                             # lines and the whole path
node research/visual/make-clips.mjs test && node research/visual/look-speed.mjs
node research/visual/fetch-models.mjs                             # 920 MB, then split_tinyclip.py
node research/visual/images.mjs tinyclip                          # or clip-b32, siglip2-b16; --gpu, --image fp16
```
