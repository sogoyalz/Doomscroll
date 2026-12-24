# A smaller text model

## Rules set before measuring (23 December 2026)

The candidate is E5 Small with words of other languages removed ([how](../../scripts/shrink-encoder.py)). The number of Latin word pieces is chosen on the captions already in this repository. The result is then measured once on captions not used for the choice. It passes if all of these hold:

1. Files at most 60 MB together (E5 today: 135 MB).
2. Browser memory added at peak at most half of E5's, measured the same day.
3. Typical caption at most 150 ms and slow caption (95th percentile) at most 500 ms.
4. The same first topic as the full model for at least 98% of captions, and at least 95% in each of English, Hindi and Hinglish.

This compares the small model with the large one. It says nothing about whether either is **right**.

## Result: all four rules passed

| Rule | Full E5 | Small copy | Passed |
|---|---|---|---|
| 1. Files | 135 MB | 59.4 MB | Yes |
| 2. Memory added at peak, test page | 1,314 / 1,304 MB | 631 / 626 MB, **with a smaller runtime as well** | Yes, at 48% of 50% |
| 3. Typical / slow caption, test page | 30 / 71 ms | 30 / 70 ms | Yes |
| 4. Same first topic, 90 unseen captions | – | 89 of 90: English 30/30, Hindi 30/30, Hinglish 29/30 | Yes |

On the owner's 61 test Reels, 56 with a caption, the first topic was the same for 55. Those captions stay private.

**The first attempt failed rule 2.** The small model alone added 962 / 949 MB, 73% of the full one. Part of the rest was the runtime: the build carried the one with graphics card support, which is never used. The plain one is now used by every test build. Runtime memory settings made no useful difference.

### In the real extension

40 made-up captions one after another, no image or sound, two runs each, Apple M5, 16 GB:

| Test build | Memory added at peak | Per Reel, typical / slow |
|---|---|---|
| Today's model (DeBERTa), old runtime | 752 / 936 MB | 1,356 / 1,717 ms |
| Today's model, plain runtime | 716 / 747 MB | 1,337 / 1,705 ms |
| Full E5, old runtime | 1,074 / 995 MB | 51 / 101 ms |
| **Small E5, plain runtime** | **495 / 491 MB** | **55 / 103 ms** |

With image and sound switched on, speech recognition decides the memory (about 2 GB for the whole browser) and the small model hardly helps. The plain runtime did not slow down speech or the text model in three alternating runs.

### How many words to keep

406 captions from this repository, share with the same first topic:

| Latin pieces kept | Files | Same first topic |
|---|---|---|
| 10,000 | 32.7 MB | 130 |
| 30,000 | 40.8 MB | 208 |
| 45,000 | 46.9 MB | 295 |
| 65,000 | 55.3 MB | 319 |
| 70,000 | 57.3 MB | 398 |
| **75,000** | **59.4 MB** | **404** |
| All plain Latin pieces | 61.6 MB | 406, every number identical |

## What this does not show

- **Whether the topics are right.** An earlier comparison on developer-written captions put E5 slightly below today's model and below the word lists in English. Only labelled Reels can settle it.
- An ordinary 8 GB laptop. Not measured.
- Other languages. Text mostly in another script is refused and left to the word lists. French or Turkish in Latin letters is read badly.

It never names a tone, like the full E5. Its files now come straight from the original repository, whose card says MIT. That repository holds no licence text with a copyright line, so settle the notice to ship before sharing the build.

## Making it

The file is not published anywhere, so GitHub does not build it. The script needs Python 3.11 and 1.5 GB, downloads the pinned original from its own repository, and stops if any file differs.

**Update, 23 December 2026.** The numbers above were measured on a copy made from another person's conversion, which stated no licence. The new files give the same vector for each of 120 made-up captions, to the last digit, as that copy. Against the full model, on 600 made-up captions, the first topic is the same for 597: English 244 of 244, Hindi 151 of 151, Hinglish 202 of 205. Rule 4 passes.

```sh
sh research/multilingual/make-small-encoder.sh .dev/small-model
mkdir -p .dev/model-cache && mv .dev/small-model/multilingual-e5-small-en-hi-original .dev/model-cache/
DOOMSCROLL_MODEL=1 DOOMSCROLL_ENGINE=e5-mini npm run package
```

The result is the same file every time; its hashes are pinned in `scripts/small-encoder.json`. Compare it again with `scripts/compare-encoders.mjs`, and time it with `scripts/bench-encoder.mjs --model multilingual-e5-small-en-hi-original`.
