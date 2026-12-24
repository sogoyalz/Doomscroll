# Annotation guidelines — caption-level content labels (v1.0)

These are for the older single-label tool, `tools/label.html`. The pilot uses the short form and the [labels 2.0](ANNOTATION_WORKFLOW.md); do not mix the two.

**Unit of annotation:** one exposure's *available text*: the caption as captured (often collapsed), hashtags and audio title. You label what the **text** says, not the video. Video-level labeling is a separate, later procedure (below).

**Blindness:** annotate with `tools/label.html`, which never shows the classifier's prediction. Never pre-fill labels from predictions.

## Labels
Give one **primary category**. Optionally give a **topic** and a **tone** separately (the extension's review UI supports both).

| Group | Labels |
|---|---|
| Emotional tone ("charged") | sad, breakup, anxious, angry, joyful, motivational, romantic |
| Topic | comedy, music, dance, food, fitness, sports, tech, fashion, travel, gaming, pets, art, entertainment, learning |
| Other | `neutral` = readable text with no category; `unclassifiable` = no usable text, or a language you can't read |

**Charged vs. not:** a label is charged only if the text *expresses or centres* that emotion. Mentioning an emotion word isn't enough.

## Decision rules
1. **Primary purpose wins.** "How to manage anxiety before exams — tips" → `learning` (topic), tone none. Educational, news or advocacy discussion of a hard topic is **not** charged unless the text itself is emotional ("I can't stop panicking").
2. **Marketing** ("Sad this sale ends!") → the product topic or `neutral`, never charged.
3. **Negation** ("not sad anymore") → not that emotion. "Never felt so alone" *is* sad.
4. **Sarcasm / hyperbole / laughter** ("crying 😂", "I'm dead lol") → `comedy` if humorous, else `neutral`.
5. **Music:** a love-song cover is `music`; captions about heartbreak over a song are `breakup`/`sad` only if the text is about the feeling.
6. **Multi-topic:** pick the dominant one; if truly tied, use the earlier one in the caption and set the `ambiguous` flag.
7. **Truncated captions** (end in "… more"): label only the visible text and set `truncated = yes`. Don't open the reel to read more for caption-level labels.
8. **Code-mixed / Hinglish / Devanagari:** label if you understand it confidently; otherwise `unclassifiable` + `language = other`.
9. **Irrelevant hashtags** (#fyp #viral #explore) carry no signal.
10. **Ambiguous** after these rules → choose your best label **and** set `ambiguous = yes`. Report agreement with and without ambiguous items.

## Fields per row
`id, goldCategory, topic, tone, ambiguous (yes/no), truncated (yes/no), language (en/hi-latn/hi-deva/other), annotator, guidelineVersion`

## Two annotators
At least 100 items are labeled independently by a second person who has read these guidelines and **not** seen the first person's labels. Report Cohen's κ (`scripts/eval-classifier.mjs`). Disagreements are adjudicated into a separate `goldAdjudicated` column. The original labels are never overwritten.

## Caption ↔ video disagreement (separate procedure, not yet run)
On a subsample, an annotator watches the reel **in their own logged-in browser** and labels the video's actual topic and tone. The mismatch rate is a validity finding (RQ5). No video, frame or audio is downloaded or stored.

## Changing these guidelines
Bump the version. Labels made under different versions are reported separately.
