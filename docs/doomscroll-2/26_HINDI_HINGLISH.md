# Hindi and Hinglish: assessment

**Status:** not measured on real data. No legitimate labelled Hindi or Hinglish Reel data exists
in this project. Everything below comes from probes written for this check. It shows failure
patterns; it is not an accuracy measurement. No external translation service is used or proposed.

## What the rules do today (lexicon v15)

- **Scripts:** the writing system is detected per Reel as Latin, Devanagari, mixed or other.
  - "Other", for example Tamil or Japanese, becomes the explicit status `unsupported-language`.
    This is the explicit uncertainty the brief asks for.
  - Mixed text is given the benefit of the doubt.
- **Vocabulary:** the lexicon has a curated set of romanised Hindi and Devanagari terms per
  emotional register and topic (`src/shared/lexicon.ts`).
- **Hinglish flag:** `looksHinglish` needs two distinct romanised-Hindi function words. It feeds
  only the coverage counts.
- **Normalisation:** lower-casing and whitespace only. There is no Unicode normalisation (NFC),
  no handling of variant spellings, and no folding of elongated letters.

## Probe results

| Probe                                | Rules                | Note                                          |
| ------------------------------------ | -------------------- | --------------------------------------------- |
| उदास / udaas / "bahut udaas hu"      | sad                  | lexicon hit                                   |
| udas, udaaas                         | not recognized       | spelling variant / elongation                 |
| "dil toot gaya", "dil tut gaya", दिल टूट गया | not recognized | common heartbreak idiom missing              |
| gussa / मुझे बहुत गुस्सा आ रहा है    | angry                | lexicon hit                                   |
| ghussa                               | not recognized       | spelling variant                              |
| akelaa, tanhaai                      | not recognized       | doubled-vowel variants of listed words        |
| "so saaad" vs "sooo sad"             | not recognized / sad | elongation handled only for some patterns     |
| मैं अकेला हूँ / हूं                  | sad                  | chandrabindu vs anusvara both fine here       |
| "Bas aise hi, window ke paas"        | Hinglish flag off    | only one marker word                          |

On the 8-sentence cross-model probe (25), the scores were:
- rules 5/8;
- zero-shot NLI 1/8;
- multilingual-e5-small 7/8;
- paraphrase-multilingual-MiniLM 5/8.

## Approaches compared

| Approach                                   | Pros                                                 | Cons                                                              |
| ------------------------------------------ | ---------------------------------------------------- | ----------------------------------------------------------------- |
| Add words to the lexicon                   | Small, transparent, offline                          | Endless variants; each word needs a precision check against English (e.g. "hi", "main", "to") |
| Variant folding (aa→a, ee→i, doubled letters, gh→g) applied to romanised terms only | Covers many spellings with no new words | Can merge distinct words; needs a precision evaluation on English captions first |
| Character n-gram model trained on labelled data | Learns spelling variants and code-mixing        | Needs labelled data that does not exist                           |
| Multilingual embedding model               | Best probe result (7/8)                              | 118 MB, about 0.6 GB memory, worse on English than the rules (25) |
| Transliteration to Devanagari then match   | One vocabulary for both scripts                      | Ambiguous romanisation; requires a model or large table           |

## Recommendation

1. Do not add thousands of words. The next useful change is NFC normalisation plus a small,
   evaluated variant-folding step for romanised terms. Accept it only if it adds zero false
   positives on the English benchmark captions and the English test corpora.
2. Collect labelled data before choosing between a lexicon and a multilingual model. That means
   the owner and consenting testers reviewing their own Hindi and Hinglish Reels in the blind
   review card, at least 200 per script. This is blocker B2.
3. Keep `unsupported-language` and `no-recognized-topic` as explicit outcomes. Never map an
   unreadable caption to "neutral".
