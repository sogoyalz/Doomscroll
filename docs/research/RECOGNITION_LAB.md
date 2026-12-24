# Recognition lab

## Rules set before measuring (23 December 2026)

The captions, their split and this section were committed before any classifier read them.

**Data.** 1,200 captions written for this lab: 40 for each of 27 topics, 60 with a clear subject outside those topics (`other`), 60 with no subject. English, Hindi and Hinglish. The label is **the topic the author meant while writing a made-up sentence. It is not a human annotation of a Reel.** The author did not look up the word lists while writing. The overlap is measured below.

**Split.** Half `dev`, half `heldout`, drawn by a seeded hash inside every topic and language (`research/lab/captions/split.json`).

1. All choices use `dev` only: 5 folds, 3 repeats, the same folds for every candidate. Settings of a candidate are chosen inside its training folds.
2. `heldout` is opened at the end, once for all candidates, trained on the whole of `dev`. Every opening is recorded in `research/lab/results/heldout-openings.json`.
3. Main number: topic right, out of captions that have one. Always shown with: right when answered, share answered, macro F1, and a 95% interval that redraws whole groups.
4. Knowing when to stay silent: area under the risk–coverage curve, AUROC of in-scope against out-of-scope, and share answered at 75% right. The threshold comes from the training folds, so the share right that is actually reached is shown too. The best score is the one with the lowest area on `dev`.
5. Rules against model: the policy to test first on real labels has the most topics right on `dev` among those that are at least 75% right when they answer, and not less right than today's policy on the repository's older fixtures. If none is, there is no recommendation.

**What none of this can show:** accuracy on real Reels. One author wrote the training and the test sentences, so learned candidates look better here than they will on real captions.

## Results in short

**Made-up text only. Nothing here is accuracy on real Reels.**

- Reading the meaning (E5 Small) names far more topics than the word lists on captions that avoid their words. On the older fixtures, whose words the lists mostly know, the lists are better. Which case real Reels resemble is unknown.
- Four averaged descriptions per topic, with no labels at all, do as well as 20 labelled captions per topic. Labels mostly teach the model to recognise "no subject".
- When rule and model conflict, each is right about equally often on dev (23 against 24); on heldout and the older fixtures the rule is right more often. **Do not let the model overrule rules. Let both stay silent when the evidence is weak.**
- No candidate comes near naming every caption. At about 75% right, 20 to 30% of captions get a topic.

### Main table

Topic right in percent [95% interval]. `heldout` was opened once, after all choices. Encoder: E5 Small, 8-bit.

| Candidate | Labels | dev | heldout | Right when answered, heldout | Answered, heldout |
|---|---|---|---|---|---|
| **`mix`**: descriptions and examples averaged (chosen on dev) | yes | **50.2** [46.2, 54.0] | 45.3 [41.3, 49.8] | 46.2 | 93.0 |
| `ridge-described`: ridge, descriptions as extra examples | yes | 49.2 [45.4, 53.3] | 47.0 [42.8, 50.8] | 48.0 | 93.0 |
| `describe-average`: four sentences per topic, averaged | **no** | 47.1 [43.2, 51.2] | 43.9 [39.8, 48.3] | 44.0 | 94.7 |
| `blend`: `mix` and `ridge` | yes | 46.1 [42.7, 50.0] | 47.7 [43.5, 51.7] | 48.9 | 92.7 |
| `ridge` head | yes | 43.3 [39.7, 47.1] | 41.0 [36.9, 45.0] | 42.7 | 91.3 |
| `describe-centred`: nearest of four sentences | no | 41.9 [37.9, 46.0] | 40.2 [35.9, 44.3] | 39.4 | 97.0 |
| `softmax` head | yes | 39.3 [36.0, 43.1] | 40.7 [36.5, 44.6] | 41.3 | 93.7 |
| `two-steps`: group, then topic | yes | 37.2 [33.6, 41.1] | 41.2 [37.3, 45.2] | 41.5 | 94.3 |
| `describe`: one sentence, as in the E5 test build | no | 33.7 [29.7, 37.5] | 32.6 [29.0, 36.6] | 34.1 | 91.0 |
| `centroid` | yes | 32.1 [28.8, 35.8] | 40.5 [36.8, 44.4] | 41.2 | 93.5 |
| `neighbours` | yes | 22.9 [20.2, 26.2] | 25.1 [21.4, 28.7] | 25.9 | 91.8 |
| `rules`, unchanged | – | 12.3 [9.5, 15.2] | 13.2 [10.4, 15.9] | **62.0** | 20.2 |
| `words-letters`: TF-IDF | yes | 7.5 [5.6, 9.4] | 6.0 [4.0, 8.0] | 7.3 | 77.3 |

The first four overlap: this does not separate them. Hinglish is the weakest language for every sentence-vector candidate (`mix`, heldout: English 52.8, Hindi 52.8, Hinglish 31.0). The smaller English–Hindi copy of E5 gives the same picture (`mix` 49.9 on dev). All numbers: `node research/lab/run.mjs table`.

### How many labels

| Topic right, heldout | 1 per topic | 3 | 5 | 10 | 20 |
|---|---|---|---|---|---|
| `mix` | 46.3 | 46.2 | 46.2 | 46.3 | 49.6 |
| `ridge` | 10.9 | 20.1 | 26.2 | 35.7 | 44.4 |
| `softmax` | 9.3 | 18.7 | 25.8 | 35.7 | 44.3 |
| `centroid` | 9.3 | 16.3 | 21.3 | 30.8 | 43.1 |
| `neighbours` | 9.3 | 12.4 | 13.7 | 15.7 | 15.0 |

27 topics only, 10 draws (one for 20). A learned head without descriptions needs about 20 labelled captions per topic to catch up.

### On text not written for this lab

| Set | Rules | `describe` | `describe-average` | `mix` |
|---|---|---|---|---|
| Older fixtures, 240 captions with a topic: right whenever the rules name one (231) | **216** | – | 169 | 170 |
| SIB-200 English, 6 broad topics | 20.8% | 77.5% | 76.1% | 77.1% |
| SIB-200 Hindi | 16.4% | 70.7% | 69.8% | 73.4% |

**Why the sets disagree:** a word from the lists for the right topic is in 18% of the made-up captions and 90% of the older fixtures. One set is hard on the rules, the other was largely used to write them. Trained on SIB-200 itself, `ridge` and `softmax` reach 90% in English and, taught in English only, 86 to 87% in Hindi. TF-IDF reaches 67% and 25%.

## Rules against model

Topics as the 22 old ones, so that a rule's "learning" can be right for education. Policy settings come from other captions than the ones judged. Model: `mix`.

| Rule named a topic | Captions | Rule right | Conflicts | Only rule right | Only model right | Neither |
|---|---|---|---|---|---|---|
| dev | 152 | 87 | 72 | 23 | 24 | 25 |
| heldout | 148 | 90 | 72 | 33 | 19 | 20 |
| older fixtures | 231 | 216 | 56 | 47 | 4 | 4 |

Some older fixtures accept two topics; in one conflict there both were right.

One matching word is the usual evidence (134 of 152 on dev), and is right 57% of the time there. Stronger evidence is too rare here to judge: 10 of 18 on dev, 19 of 21 on heldout.

| Policy, heldout | Topic right | Right when answered | Answered | Right rule changed / silenced | Wrong rule repaired / silenced |
|---|---|---|---|---|---|
| Rules only | 15.8 | 60.8 [53, 68] | 24.7 | 0 / 0 | 0 / 0 |
| Rule wins (today) | **31.2** | 67.4 [62, 73] | 44.0 | 0 / 0 | 0 / 0 |
| Model wins above a margin | 22.5 | 66.3 [60, 73] | 32.2 | **18** / 0 | 17 / 0 |
| Silent when they disagree | 25.4 | 75.5 [69, 81] | 32.0 | 0 / 33 | 0 / 39 |
| **Learned arbiter** | 23.0 | **78.9** [73, 85] | 27.7 | 0 / 37 | 4 / 38 |
| Rule as prior | 21.6 | 80.4 [74, 87] | 25.5 | 1 / 35 | 6 / 39 |
| Weighted sum | 20.2 | 78.8 [72, 85] | 24.3 | 2 / 43 | 7 / 38 |
| Model only | 17.4 | 81.1 [74, 88] | 20.3 | 2 / 59 | 7 / 46 |
| `scripts/decide.mjs`, fused | 16.1 | 80.0 [72, 87] | 19.2 | 0 / 37 | 0 / 42 |

**Test first on real labels: the learned arbiter with `mix`**, by rule 5 (dev: 17.7% right, 76.5% when answered; older fixtures: 92.1% when answered against 87.9% today). Take **silent when they disagree** along: it needs nothing fitted and is close (75.6% on dev with `describe-average`, but 87.9% against 88.2% on the fixtures, so it missed the rule). Both give up right answers for fewer wrong ones: on the older fixtures the arbiter silences 59 of 216 right rules and changes 2. Rule 5 said "less right", read here as right when answered; by topics right, no policy beats today's.

## Knowing when to stay silent

Models that never saw other subjects. AURC: lower is better. AUROC: 0.5 is guessing.

| `mix`, heldout | AURC | AUROC, other subject | AUROC, no subject | Answered / right at the 75% limit |
|---|---|---|---|---|
| **Highest share** (best on dev too) | 0.338 | 0.68 | 0.80 | 31.2 / 76.5 |
| Entropy | 0.342 | 0.67 | 0.87 | 30.0 / 73.9 |
| Margin | 0.347 | 0.67 | 0.68 | 31.2 / 74.3 |
| Energy | 0.391 | 0.69 | 0.89 | 27.3 / 72.0 |
| Topic against "nothing" sentences | 0.426 | 0.53 | 0.76 | 3.8 / 78.3 |
| Mahalanobis, relative | 0.425 | 0.69 | 0.79 | 56.8 / 49.9 |
| Mahalanobis | 0.609 | 0.63 | 0.83 | 0 / – |
| Nearest training caption | 0.581 | 0.51 | 0.69 | 0 / – |

- The plain share is as good as anything cleverer. On dev the limit gave 19.3% answered, 75.0% right.
- **Other subjects are not recognised well by any signal.** Of 720 unrelated voice commands (MASSIVE), 23% still got a topic at the 75% limit; the rules named one for 14%.
- Showing the softmax head captions without a subject lifts AUROC for those from 0.73 to 0.98, but for other subjects only from 0.58 to 0.66.
- A fitted temperature cuts the calibration error (`ridge` 0.26 to 0.05). It does not improve which captions are answered.

## What did not work

- **TF-IDF** with 16 captions per topic: barely above guessing. The repository's own trainer gives the same.
- **"Not about X" sentences**: 13.0% on dev against 33.7% without. Neighbouring subjects as a contrast: 38.6% against 41.9%.
- **Group first, then topic**: no better than a flat head within the intervals.
- **A yes-or-no per topic** for secondary topics: finds more on dev (59% against 48% for `mix`'s main topic alone) but is wrong more (32% right against 56%). One limit per topic is worse still.
- **Tone**: a separate head is right 60%, the same as always saying "none evident". Of its 9 answers naming a sad, breakup, anxious or angry tone on dev (over three repeats) none was right; of the rules' 18, 6 were. No tone result here supports a reminder.
- **Format**: 45% on dev against 38% for always saying "tutorial".
- Adding TF-IDF to `blend` makes it worse: 43.8% against 46.1% on dev, 43.3% against 47.7% on heldout.

## Changed after the first look at dev

A bug that let "no subject" win in `describe-not`, the penalty range of the softmax head, and four added candidates (`describe-average`, `ridge-described`, `blend`, `blend-words`). Silence uses one round of folds, not three. All before `heldout` was opened.

## Public data

Official pages read on 23 December 2026.

| Set | Licence | Access | Languages | Use here |
|---|---|---|---|---|
| [SIB-200](https://huggingface.co/datasets/Davlan/sib200) `38977a66` | CC-BY-SA-4.0 | open | 200+, English and Hindi used | Yes, outside check only. Share-alike, so no text, vector or model made from it is in the repository, only counts |
| [MASSIVE](https://github.com/alexa/massive) 1.1 | CC-BY-4.0 | open | 52, English and Hindi used | Yes, as text on other subjects. Voice commands, not captions |
| [3MASSIV](https://github.com/ShareChatAI/3MASSIV) | non-commercial research only | videos need an agreement signed by a supervisor | 11, with Hindi | **No.** The closest match (short videos), but the terms do not fit a product. A person would have to decide |
| [L3Cube HingCorpus, HingLID](https://github.com/l3cube-pune/code-mixed-nlp) | CC-BY-NC-SA-4.0 | open | Hinglish | No: non-commercial, and no topics |
| [SemEval-2020 SentiMix](https://zenodo.org/record/3974927) | not verified, the page refused the request | open | Hinglish, Spanglish | No: licence unknown; sentiment, not topic |
| [AG News](https://huggingface.co/datasets/fancyzhx/ag_news) | non-commercial | open | English | No |
| [20 Newsgroups](https://archive.ics.uci.edu/dataset/113/twenty+newsgroups) | CC-BY-4.0 | open | English | Allowed, not used: 1990s posts, few shared topics |

SHA-256 of the MASSIVE archive: `4cba5faa11c71437928e17cb1b9b3d8b8e727e7ea363a3a9a8045e19c0491577`. MASSIVE goes in `.dev/public-data/massive/files/`, SIB-200 in `.dev/public-data/sib200/LANGUAGE-SPLIT.tsv`. Without them, that part is skipped.

## Running it

```sh
node research/lab/run.mjs list                      # candidates and what they need
node research/lab/run.mjs cv --part 1/3             # parts 1 to 3 can run side by side, about a minute each
node research/lab/run.mjs override                  # also: silence, curve, elsewhere, table
```

The encoder files go in `.dev/model-cache`. Another encoder: `--encoder NAME` if pinned in `scripts/encoder-models.json`, or `--encoder ./file.mjs` that exports `open()` returning `{ id, version, embed, close }`. A new candidate is one `register({ id, about, needs, confidenceKind, make })` in `research/lab/lib/candidates.mjs`.

**On human labels** (a folder made with `scripts/annotation.mjs`):

```sh
D=~/doomscroll-data/set-1
node research/lab/run.mjs cv --data $D              # also silence, override, curve. Never reads the test split
node scripts/evaluate.mjs predict $D --split dev    # the rules, as rules-dev
node research/lab/run.mjs predict $D --split dev --candidate mix
node scripts/evaluate.mjs compare $D rules-dev lab-mix-dev
```

Results stay in `$D`, vectors in memory, and no caption is printed.

**Labels needed**, in this order: (1) captions as they come, not chosen by topic, because the share that contains list words decides between rules and model; (2) about 150 captions where a rule names a topic, to measure one-word evidence; (3) captions with no subject or another subject; (4) 20 per topic only for a learned head. `describe-average` can be judged with none for training.

## Limits

One author, short captions, almost no hashtags (which the rules weigh most), invented names instead of real celebrities, equal topic sizes. The author's intended topic is the only label. Nothing was timed in a browser.
