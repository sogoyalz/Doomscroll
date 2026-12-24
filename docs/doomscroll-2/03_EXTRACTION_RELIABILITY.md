# Extraction reliability

No extraction code was changed in this work. What was verified:

- Recycled-container identity tests exist and pass (tests/extractor*, content-orchestrator*, main-world\*):
  a reel's caption cannot be attributed to the next reel when Instagram reuses a container.
- Classification runs in the worker on the same payload that is stored, and pause/delete is rechecked
  under the history lock after (possibly slow) inference, so a view classified during a pause is not saved.
- Caption completeness (`complete` / `truncated` / `missing`) already existed and now drives explicit
  statuses instead of silent nulls.

What changed in how extraction gaps are **reported**: every analysis carries `inputs`
(caption completeness, hashtag count, audio present, emoji-only, script) and the coverage panel
counts them across history: "no caption", "caption cut off", "emoji only", "no hashtags",
"no audio name". This turns "the classifier is bad" into a measurable split between missing input
and missed recognition.

Not done (needs live Instagram): measuring extraction completeness on real feeds. Protocol in 16.
