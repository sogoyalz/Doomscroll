# Classification and taxonomy (taxonomy v2, lexicon v15)

## Dimensions of a reel analysis (`src/shared/analysis.ts`)

| Field                                            | Meaning                                                                                                                                            |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `status`                                         | classified · no-recognized-topic · low-confidence · ambiguous · incomplete-caption · missing-metadata · unsupported-language · not-analyzed        |
| `topic`, `secondaryTopics`                       | What the reel is about (topic categories only)                                                                                                     |
| `tone`, `toneStatus`                             | Emotional tone of the **content** (detected · none-detected · unknown). `none-detected` requires authored, untruncated text and no weak tone score |
| `score`, `sources`                               | Lexicon score; which inputs contributed (caption, hashtags, audio, emoji)                                                                          |
| `inputs`                                         | Caption completeness, hashtag count, audio present, emoji-only, script, romanised-Hindi flag (script fields dropped in minimal mode)               |
| `engine`, `classifierVersion`, `taxonomyVersion` | Provenance; stale analyses are recomputed                                                                                                          |

Tone describes content, never the viewer. Nothing infers the viewer's mental health, religion,
politics, orientation or any other personal trait.

## Taxonomy v2

Added topics: finance, news, science, relationships, beauty, family, home, vehicles. Ambiguous
terms were removed rather than added (beta, space, glow, skin, stock, shares, court, engine,
summit, budget, announcement, baby-as-word). No cross-category term collisions (checked).

**Detector invariance**: the detector reads only emotional-tone categories. The legacy decision is
made over the original 21 categories; a v2 topic can replace it only when the legacy result is a
topic and the v2 result is a different non-neutral topic. Consequences, measured on 135 synthetic
captions: 0 emotional or unknown labels changed; 13 neutral → topic; 3 topic → topic
(e.g. "makeup look": fashion → beauty); confidences of unchanged labels identical (tests).

## Status semantics (what the user sees)

| Status              | Dashboard text                                                   |
| ------------------- | ---------------------------------------------------------------- |
| missing-metadata    | "Not enough information to classify this Reel."                  |
| incomplete-caption  | "Topic uncertain because the caption was cut off."               |
| no-recognized-topic | Shown as "no recognized topic", never "neutral" as a category    |
| classified          | "Analyzed from caption." / "Analyzed from caption and hashtags." |

User corrections (reviews) are stored separately and never treated as unbiased training labels.
