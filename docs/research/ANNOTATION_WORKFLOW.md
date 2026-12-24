# Blind annotation workflow

Status: tooling only. **No real Reel has been labelled.** The committed example is synthetic.

<!-- how-to -->
## How to label the first 50

About 10 to 15 minutes. You can stop at any time and carry on later in the same browser.

1. Open `~/doomscroll-data/pilot-1/annotate.html` in Chrome (double-click it, or drag it into a Chrome window). It starts at the first Reel. Nothing is sent anywhere.
2. Read the words shown. Judge only those. Do not open the Reel, and do not use what you remember of it.
3. Press the number of your answer in the question with the frame. The frame moves on by itself:
   - **Main topic:** first the group, then the topic. Press 0 if you know the group but not which topic.
   - **Language**, then **tone** (the tone of the text, not your mood; "none evident" is often right).
   - **What told you:** caption, hashtags or audio title. One or more.
4. Press Enter. It saves and shows the next Reel. Z undoes the last save. ? shows every key.
5. At the end press D. The file `labels-reader-1.json` lands in Downloads.
6. In Terminal, run this one command. It copies your labels into the folder and writes the report:

```sh
node <repository>/scripts/evaluate-pilot.mjs ~/doomscroll-data/pilot-1 --labels ~/Downloads/labels-reader-1.json
```

Three answers that look alike and are not:
- **No clear subject** (N): you understood it, and it is about nothing in particular.
- **I can't tell** (U): what is shown is not enough, or you cannot read it.
- **Ambiguous** (A): pick your best topic, and mark that others could choose another.

An honest "can't tell" is worth more than a guess. Second topic, format and how sure you are can stay open.
Do not show your answers to a second reader. Do not share this folder or put it online.
<!-- /how-to -->

`<repository>` is the folder this repository is in.

## Before collecting anything else

1. Read [ETHICS.md](ETHICS.md). A second annotator, or anyone else's data, needs review by the ethics office first.
2. Decide whether the platform's terms allow this collection. That is open.
3. Write down the consent or authorisation and give it a reference. `prepare` will not run without one.

## All steps

```sh
D=~/doomscroll-data/set-1          # outside the repository
node scripts/annotation.mjs prepare export.csv --out $D --consent REF --limit 50
node scripts/annotation.mjs page $D --reader reader-1    # one page with the tasks inside; reader-2 for a second person
node scripts/annotation.mjs agree $D/tasks.json labels-a.json labels-b.json
# Settle each listed disagreement together, in a labels file of the same shape.
node scripts/annotation.mjs build $D --labels labels-a.json,labels-b.json --decisions decisions.json --seed 2027
node scripts/annotation.mjs freeze $D
node scripts/annotation.mjs check $D
```

- `page` also updates an older folder in place. It keeps the earlier files in `backup-DATE`, changes no sample code, and refuses to write real captions inside a Git repository.
- `register $D` marks every Reel of a folder as development only. `evaluate-pilot.mjs` does it by itself.
- `tools/annotate.html` without tasks inside still opens any `tasks.json`.
- `--basis reel` adds a link so annotators judge the Reel itself, in their own browser. Use it only with authorisation. Nothing is downloaded.

## Choosing what to label next

```sh
node scripts/pick-to-label.mjs export.csv --out ~/doomscroll-data/set-2 --consent REF --size 100 --labelled ~/doomscroll-data/pilot-1
```

It writes an ordinary blind folder. 30% is drawn at random first, as a control. The rest are Reels where the classifiers disagree or are unsure, spread over different subjects. Why a Reel was picked is only in `key.private.json`. Reels already registered are never picked, and only the random part can ever be in a test set.

## What the tools guarantee

- Annotators never see a prediction, handle, date or view time. With `--basis text` they see no Reel ID either.
- `key.private.json` links samples to the export. Only the coordinator keeps it.
- A question left open is stored as `null`, "not answered". It is never counted as "none", as a mistake, or as a disagreement.
- Disagreements are never settled automatically.
- One creator, and near-copies of a caption, stay in one split. `--test-from 2027-03` tests only on creators first seen from that month.
- Pilot Reels stay development for good. `development-registry.json`, next to the dataset folders, recognises them in a later export by row and by words. `prepare` leaves them out, `build` keeps them and everything linked to them out of test, and `freeze` checks again. It holds hashes, not text, but keep it private. Without that file the tools warn and cannot know.
- `--pilot ids.json` drops samples altogether.
- A frozen set that changes is reported.
- `withdraw` removes a sample from every file in the folder, the page and the backups included. It also breaks the freeze, on purpose: publish a new version. To remove a private page altogether, delete the file.

Captions are stripped of handles, links, e-mail addresses and long numbers. **Names written in plain text are not removed.** Check by eye before sharing.

The page keeps answers and unfinished choices in the annotator's browser: labels and sample codes only, never captions. When finished or withdrawing, use **Erase my answers from this browser**; `withdraw` cannot reach that copy.

## Labels (2.0 draft)

`research/annotation/labels.json` holds the lists. Judge each axis alone:

- **Main topic:** what it is about. A place in the background is not travel. The six groups are those of the [content contract](../taxonomy-contract.md), so a group answer is a coarser label, not a different one.
- **Second topic:** only if a viewer would name it too.
- **Tone:** the content's tone, never the viewer's mood. An emotional word used literally is not a tone. Use "none evident" freely.
- **Format:** how it is made. A film edit is `film-tv` with format `edit`.
- **Language:** the words you judged by. Hinglish in Latin letters is `hi-latn`; use `mixed` when both scripts or languages carry meaning.
- **What told you:** the signals without which you could not tell the topic. This decides what to build next. When only text is shown, only caption, hashtags and audio title are offered.

These lists are a proposal for the pilot. Change them after it, raise the version, and never mix versions.

## Plan

| Set | Size | Rule |
|---|---|---|
| Pilot | about 50 | Improve the guidelines and the tools. Development only, for good |
| Development | 150–300 | For early comparisons |
| Frozen test | about 600, natural order | Two annotators; at least 150 Hindi and 150 Hinglish; used rarely |
| Training | 1,500–2,500 | 50–100 per topic, a second annotator on 20% |

Go on after the pilot only if a second reader agrees with a topic kappa of at least 0.70. If not, fix the guidelines or merge topics.

The older single-label tool (`tools/label.html`, [its guidelines](ANNOTATION_GUIDELINES.md)) still serves `eval-classifier.mjs`. Do not mix its labels with these.
