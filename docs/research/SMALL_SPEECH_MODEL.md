# A lighter speech model

For test builds only. The normal build has no speech reading.

## Plan and pass rules, written before any measurement

Speech is the heaviest part of the experimental build: about 77 MB of files, several seconds per sample and most of the added memory. Samples are 2.1 to 5.1 seconds long.

### Options

| Name | What it is | Files |
| --- | --- | ---: |
| `today` | Whisper Base, as the code runs it now: the sound is encoded once to find the language and again to write the words | 77 MB |
| `once` | The same model, encoding the sound once | 77 MB |
| `window` | `once`, with a shorter sound window than Whisper's fixed 30 seconds | 77 MB |
| `tiny` | Whisper Tiny, encoding once, with or without the shorter window | 41 MB |
| `moonshine` | Moonshine Tiny. English only, so it cannot refuse other languages by itself | 28 MB |
| `tiny+moonshine` | Whisper Tiny finds the language, Moonshine writes the words | up to 69 MB |

An option may also refuse a clip when the language score for English is below a limit. Any limit or window length is chosen on the first set only.

### Recordings

Real people, openly published, used only for measuring. They stay on the computer in `.dev/` and are never committed. Every clip is 2.1 to 5.1 seconds.

| Group | Source | First set (choosing) | Second set (measured once) |
| --- | --- | ---: | ---: |
| Indian English conversation | EdAcc | validation, up to 120 | test, up to 150 |
| Other English conversation | EdAcc | validation, 80 | test, 100 |
| Indian English, single sentences | Common Voice, many speakers | train, 80 | test, 100 |
| Hindi | FLEURS | dev, 60 | test, 100 |
| Punjabi and Tamil | FLEURS | dev, 20 each | test, 30 each |
| Music without speech, or sung | Free Music Archive, CC BY | 40 | 60 |
| English with music 10 dB quieter behind it | the English clips above | 60 | 80 |

English clips need at least four words and no overlap, foreign-word or unclear tags. Clips are taken in an order shuffled with seed 20261223. The two sets share no speaker in EdAcc and no recording anywhere.

EdAcc has only a few Indian speakers, so single sentences from Common Voice were added before anything was measured. Moonshine was trained on Common Voice, so that group flatters it and cannot be the reason to choose it.

### Rules

`once` may replace `today` if language and words are identical on every clip of both sets.

A smaller or shortened option may replace it only if all of these hold on the second set:

1. Word error rate is at most 3 points worse than `today`, separately for each English group: Indian conversation, Indian sentences, other conversation, and English with music. A refused English clip counts as every word lost.
2. No more Hindi, Punjabi and Tamil clips turn into English words than with `today`.
3. No more music clips turn into words than with `today`.
4. In the real extension, a warm sample takes at most half the time.
5. In the real extension, speech adds at least 25% less memory.
6. Its files are no larger than today's.

If nothing passes, the current model stays. These recordings are not Reels, so no result here is an accuracy figure for Reels.
