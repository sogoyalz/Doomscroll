# What is measured, written before any result

Set: `captions.json`, 46 made-up items, half for development and half for the check. Settings (cut-off, which text cleaning to keep) are chosen on development only. The check half is then measured once with every variant, and the choice is not changed.

- **Same topic kept:** share of rewrites with the same meaning whose nearest topic equals that of the original caption. Topics are found as in the E5 test build (`src/model/engines/meaning.ts`).
- **Topic moved:** share of `subject` edits whose nearest topic differs from the original. High is good. Always read with the line above: a model that jumps at random scores high here.
- **Order right:** over all pairs of one rewrite and one edit of the same item, how often the rewrite is closer to the original than the edit. 50% is chance. Reported per kind of edit.
- **Found in the other form:** for each caption in one form (English, Hindi, romanized), is its own twin the closest of all 46 captions in another form. Uses no topic.
- **No subject:** how often "nothing in particular" is nearest.

A text cleaning step is worth keeping only if it gains at least 3 points in the mean of *same topic kept* and *order right* on development, and does not lose on the check half.
None of this is accuracy on real Reels.

## Chosen on development, before the check half was cleaned

*Split hashtags by counted words, then write Hindi words in Devanagari*: +21.3 points for E5 Mini, +8.1 for `indic-e5-small`. Dropped: spelling folding (+3.2 and −2.3), Devanagari to Latin (0), hashtags cut by tokenizer pieces (+0.2 and +1.0). Every variant is still measured on the check half.
