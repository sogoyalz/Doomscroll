# Blind annotation workflow

Status: tooling only. **No real data has been collected or labelled.** The committed example is synthetic.

## Before collecting anything

1. Read [ETHICS.md](ETHICS.md). A second annotator, or anyone else's data, needs review by the ethics office first.
2. Decide whether the platform's terms allow this collection. That is open.
3. Write down the consent or authorisation and give it a reference. `prepare` will not run without one.

## Steps

```sh
D=~/doomscroll-data/pilot-1        # outside the repository
node scripts/annotation.mjs prepare export.csv --out $D --consent REF --limit 50
# Give annotators $D/tasks.json. Each opens tools/annotate.html and works alone.
node scripts/annotation.mjs agree $D/tasks.json labels-a.json labels-b.json
# Settle each listed disagreement together, in a labels file of the same shape.
node scripts/annotation.mjs build $D --labels labels-a.json,labels-b.json --decisions decisions.json --seed 2027
node scripts/annotation.mjs freeze $D
node scripts/annotation.mjs check $D
```

`--basis reel` adds a link so annotators judge the Reel itself, in their own browser. Use it only with authorisation. Nothing is downloaded.

## What the tools guarantee

- Annotators never see a prediction, handle, date or view time. With `--basis text` they see no Reel ID either.
- `key.private.json` links samples to the export. Only the coordinator keeps it.
- Disagreements are never settled automatically.
- One creator, and near-copies of a caption, stay in one split. `--test-from 2027-03` tests only on creators first seen from that month.
- Pilot samples (`--pilot ids.json`) are dropped, and nothing linked to them enters the test set.
- A frozen set that changes is reported.
- `withdraw` removes a sample from every file in the folder. It also breaks the freeze, on purpose: publish a new version.

Captions are stripped of handles, links, e-mail addresses and long numbers. **Names written in plain text are not removed.** Check by eye before sharing.

The labelling page keeps each answer in the annotator's browser, so a closed tab loses nothing. Labels and sample codes only, never captions. When finished or withdrawing, use **Erase my answers from this browser**; `withdraw` cannot reach that copy.

## Labels (2.0 draft)

`research/annotation/labels.json` holds the lists. Judge each axis alone:

- **Main topic:** what it is about. A place in the background is not travel. Use "no clear subject" instead of guessing.
- **Other topics:** only if a viewer would name them too.
- **Tone:** the content's tone, never the viewer's mood. An emotional word used literally is not a tone. Use "none evident" freely.
- **Format:** how it is made. A film edit is `film-tv` with format `edit`.
- **Language:** the words you judged by. Hinglish in Latin letters is `hi-latn`; use `mixed` when both scripts or languages carry meaning.
- **What you needed:** the signals without which you could not tell the topic. This decides what to build next.

These lists are a proposal for the pilot. Change them after it, raise the version, and never mix versions.

## Plan

| Set | Size | Rule |
|---|---|---|
| Pilot | about 50 | Two annotators. Improve the guidelines, then exclude it |
| Development | 150–300 | For early comparisons |
| Frozen test | about 600, natural order | Two annotators; at least 150 Hindi and 150 Hinglish; used rarely |
| Training | 1,500–2,500 | 50–100 per topic, a second annotator on 20% |

Go on after the pilot only if topic kappa is at least 0.70. If not, fix the guidelines or merge topics.

The older single-label tool (`tools/label.html`) still serves `eval-classifier.mjs`. Do not mix its labels with these.
