# Recognition engines

The rest of the extension does not know how a caption is read. It sees an engine only through its description in `src/shared/engines.ts`: a saved name, the exact version of its files, which languages it may read, and how sure it must be. Tracking, storage and reminders need no change when an engine is added.

| Part | File |
|---|---|
| Description, and recognising old rows from any engine | `src/shared/engines.ts` |
| What an engine must do: caption in, scored labels out | `src/model/engines/engine.ts` |
| Today's engine (`nli`) | `src/model/engines/nli.ts` |
| Comparing meanings, for any sentence model | `src/model/engines/meaning.ts` |
| E5 Small (`e5`) | `src/model/engines/e5.ts` |
| Thresholds, staying silent, mixing with the word lists | `src/shared/model-labels.ts` |
| Which engine a build carries | `scripts/lib/build-variant.mjs` |

The normal build carries no engine. The experimental build carries `nli`. E5 is only in a build made for it:

```sh
DOOMSCROLL_MODEL=1 DOOMSCROLL_ENGINE=e5 npm run package
DOOMSCROLL_MODEL=1 DOOMSCROLL_ENGINE=e5 npm run test:browser
```

`DOOMSCROLL_ENGINE=e5-mini` is the same model with words for English and Hindi only. It answers the same and needs half the memory, but has to be [made first](research/SMALL_TEXT_MODEL.md#making-it).

That build has its own file name and build ID, so a tab from one build is refused by the other.

## What E5 does here

- It reads the caption once and compares it with "This text is about cooking." and so on for all 22 topics, plus one line for no particular subject.
- It reads Hindi and Hinglish. Today's engine is kept from both.
- It never names a tone, so it cannot start a reminder by itself. The word lists still can.
- The score is a share between the topics, spread with the model's own training temperature. It is not a probability. The 0.60 and 0.15 limits are the ones of the other engine and were not fitted.

**There is no accuracy result.** The checks show that it runs on the device, sends nothing, and is saved under its own name. An [earlier comparison](https://github.com/sogoyalz/Doomscroll/blob/3e758cdd465a7c985c4f99774576b56a9df031d9/docs/doomscroll-2/25_SEMANTIC_MODEL_FEASIBILITY.md) on developer-written captions found this method worse than the word lists in English. Choosing an engine waits for human labels (B12, B14).

Do not share the full E5 build. The converted copy of the model states no licence of its own, and it needs about [1 GB of memory](research/TEXT_MODELS.md) at peak.

## Adding another

1. Pin its files and hashes in `scripts/encoder-models.json` and list it in `TEXT_MODELS`.
2. Describe it in `src/shared/engines.ts` with a new `id`. Never reuse an old one: history is read by it.
3. Write its adapter. A sentence model needs only an `embed` function for `byMeaning`.
4. Add it to the choice in `src/model/inference.ts`. `tests/engines.test.js` checks that the lists agree.
