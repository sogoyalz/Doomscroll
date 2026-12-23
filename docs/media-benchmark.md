# Media safety and benchmark

Experimental build only. The normal build has no image, sound or model code, and both kinds of analysis are off until switched on in Settings.

## Hindi speech is no longer evidence

Published word error rates for this speech model in Hindi are above 100%. The extension used to keep its Hindi output, or an English translation of it. Now it detects the language first and stops unless it is English. The view records `unsupported-language` and the detected language, and classification continues from the text. Hindi captions, hashtags and on-screen text are unaffected.

If Hindi speech is mistaken for English, wrong words can still get through.

## Benchmark

`scripts/bench-media.mjs` had stopped working because it skipped the build, revision and request ID check. It now uses the production check, confirms that requests with a wrong build, wrong revision, missing ID or invalid sample are refused, and rejects a build without the model.

```sh
DOOMSCROLL_MODEL=1 npm run package
node scripts/bench-media.mjs speech.pcm --json out.json   # add --only text for the text model alone
```

One run each, Apple M5, headless Chrome 156.0.8078.4, generated speech and a drawn frame:

| Step | First, ms | Second, ms |
| --- | --- | --- |
| Read one video frame | 198 | 122 |
| English speech, 2.8 s | 7,321 | 5,125 |
| Hindi speech, 3.8 s, detected then stopped | 3,246 | 2,307 |
| Text model | 1,267 | 659 |

Four views at once took up to 30 ms with rules and 2,621 ms with the text model. Summed process memory rose from about 1,105 MiB before the models to at most 2,355 MiB. The sum counts shared memory more than once.

Since then English speech encodes the sound once instead of twice, about 44% less time with the same answers ([results](research/SMALL_SPEECH_MODEL.md)). The table above is from before that.

To time speech alone, add `--only speech --repeat 3`. On macOS the script also reports the memory footprint and its peak, because resident memory misses what the system has compressed.

These are timings from clean generated samples on one computer. They say nothing about accuracy, music, noise, or slower devices. Real Instagram audio was not tested.

## Assets

Model files are pinned by revision and SHA-256 and checked at build time. The packaged experimental build includes the licence files for the text model, the speech model and the text reader. The normal package contains none of these files. Redistribution has not had a legal review.
