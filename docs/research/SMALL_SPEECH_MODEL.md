# A lighter speech model

**Result:** no smaller model or shorter window was good enough, so the speech model stays. Encoding the sound once instead of twice makes English speech about 44% faster with identical answers. Memory is unchanged.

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

## Choice on the first set, written before the second set was looked at

**A correction.** A first version of this choice was wrong. The comparison let the model answer "no speech" when asked for the language, and counted that as a refusal. The extension never does: its library blocks that answer. So every shorter or smaller option had been measured with a stricter rule than today's code, and the choice was called "today's language rule" when it was not. Running today's real code on the same clips showed it: the language matched on 305 of 434 clips. Where both accepted a clip, the words were the same every time. The table below uses the extension's rule, and the choice was made again. The second set had been run but not looked at.

Words wrong, and clips in other languages or music that gave words. Some sources had fewer clips that fit than planned, so there are 74 Indian conversation clips here.

| Option | Indian talk | Indian sentences | Other talk | With music | Hindi | Punjabi | Tamil | Music |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `today` | 42.4% | 18.1% | 37.8% | 46.7% | 1/60 | 4/20 | 1/20 | 8/40 |
| 15 seconds | 40.4% | 20.6% | 38.4% | 45.4% | 3/60 | 3/20 | 0/20 | 12/40 |
| **15 seconds, refuse likely silence** | 43.2% | 20.6% | 38.7% | 48.2% | 2/60 | 2/20 | 0/20 | 3/40 |
| 12 seconds | 40.9% | 21.9% | 37.3% | 47.1% | 3/60 | 4/20 | 1/20 | 8/40 |
| 12 seconds, refuse likely silence | 43.2% | 21.9% | 37.7% | 49.6% | 2/60 | 2/20 | 0/20 | 5/40 |

"Refuse likely silence" means the model's own score for "no speech" is above 0.5.

Measured only with the stricter rule, which lowers the right side and raises the left: 10 seconds 44.5%, 28.0%, 42.0%, 49.3%; 8 seconds 48.3%, 33.5%, 44.3%, 54.9%; Whisper Tiny 74.9%, 51.3%, 64.5%, 77.3%. Moonshine alone got 44.6%, 19.7%, 43.2%, 51.5%, but turned 86 of 100 other-language clips into English words. With Whisper Tiny finding the language, its best limits gave 61.0% with music.

**Chosen: Whisper Base with a 15-second window, encoded once, today's language rule, and refusing likely silence.** The smaller models lost too many words or could not refuse other languages. Twelve seconds let more music through.

To avoid the same mistake again, the speech code is now one file (`src/model/speech.ts`) and the comparison runs that file itself.

## Second set, measured once: the shorter window failed

610 clips not used for any choice.

| Group | Today | 15 seconds, refuse likely silence | Difference, and its likely range | Limit |
| --- | ---: | ---: | ---: | ---: |
| Indian conversation, 150 | 26.3% | 26.8% | +0.5 (−2.0 to +3.4) | +3 |
| Indian sentences, 60 | 30.0% | 32.7% | +2.7 (−1.9 to +8.5) | +3 |
| Other conversation, 100 | 45.7% | 46.3% | +0.6 (−2.6 to +4.1) | +3 |
| **English with music, 80** | 36.4% | 42.6% | **+6.2 (+1.4 to +12.2)** | +3 |
| Hindi, Punjabi and Tamil turned into words, 160 | 7 | 4 | −3 | 0 |
| Music turned into words, 60 | 17 | 6 | −11 | 0 |

Rule 1 fails for English with music, so the shorter window is **not used**. Reels often have music behind speech, so this is not a group to overlook. The code that was measured is commit `6fe7719`. Rules 4 and 5 were not judged after that.

No smaller model or shorter window replaces today's.

Worth a separate test later, with new recordings: today's model gave words for 17 of 60 music clips. Some may be singing; that was not checked. Refusing likely silence cut that, but part of the lost English with music may come from the same check.

## Encoding once: used

`once` keeps the model, the 30-second window and the language rule, so its rule was that every answer must be the same as before. It is, on all 1,044 clips of both sets, and the sound was encoded exactly once for each.

Its first version was wrong: the library ignored the finished encoding and did the work again, so the sound was encoded three times. The answers were the same, so only the timing in the real extension showed it (11.5 s instead of 8.4 s). `tests/speech.test.js` now counts this with the real library.

The real extension, one generated 2.8-second English clip, three alternating rounds, Apple M5 on battery in low-power mode:

| | Before | Now |
| --- | ---: | ---: |
| First sample | 8.5 to 8.7 s | 5.1 s |
| Next sample | 7.7 to 7.8 s | 4.3 to 4.4 s |
| Processor time, next sample | 7.9 s | 4.5 s |
| Highest memory, whole browser | 2,349 to 2,374 MB | 2,392 to 2,429 MB |

Hindi speech takes as long as before (3.8 s), because it always stopped after one encoding. Memory did not improve.

## Doing it again

```sh
python3 scripts/collect-speech.py .dev/speech
node scripts/compare-speech.mjs run .dev/speech/first extension
node scripts/compare-speech.mjs same .dev/speech/first
```

Models go in `.dev/speech-models/NAME`. The shorter window needs an encoder changed by `scripts/lib/shorten-whisper.mjs`; no build uses it. `today` in the comparison is the code before this work.
