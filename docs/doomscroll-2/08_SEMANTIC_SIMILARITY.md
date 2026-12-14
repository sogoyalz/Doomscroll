# Semantic similarity (experimental, report-only)

`src/shared/similarity.ts`: hashed (FNV-1a, 1024 dimensions, sign bit) word, hashtag (weight 2)
and character-trigram (weight 0.3) vectors from caption and hashtags. Audio titles are excluded
(one trending sound would make unrelated reels "similar").

- Used for: per-session "near duplicates", "longest run of similar reels", "diversity" in the session view.
- Never persisted: vectors are computed on read and discarded. No embeddings are stored or exported.
- Cosine is **not** a probability. Thresholds (near-duplicate 0.9, similar 0.5, look-back 3,
  max gap 2) are **provisional**: they were not fitted to dev data because there is none with
  similarity labels. They must be re-derived from annotated pairs before any user-facing claim.
- Cost: bounded by the sessions shown (≈ 45 ms for 15 sessions × 40 reels in Chromium).
