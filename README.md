<p align="center">
  <img src="assets/icons/icon128.png" width="72" height="72" alt="Doomscroll icon">
</p>

# Doomscroll

**Count the Instagram Reels you watch, and get a reminder at a limit you choose.**

Doomscroll counts an **exposure** after 250 ms of focused time with a reel at the centre of the screen, and a **sustained exposure** at 3 s. Focused time stops after 90 s without any scroll, key, pointer or touch activity, so an unattended looping reel isn't counted as watching. None of this measures attention. A revisit in either scroll direction counts as a repeated encounter. Definitions: [`src/shared/measurement.ts`](src/shared/measurement.ts).

Doomscroll is a local Chrome extension that counts Reels and focused watch time,
and reminds you at your own time or Reel limit. It also guesses topics and tones
from captions and hashtags. A personalized reminder that compares your feed with
your own recent history is included as an experiment and is off by default.

All classification and storage run on your device. The extension has no backend,
telemetry, cloud model, or separate account. Its labels describe the content
shown in your feed, not your mood or mental health. Doomscroll is not
affiliated with Instagram, Meta, or Google.

Publishing to the Chrome Web Store follows [docs/store-listing.md](docs/store-listing.md).
Copy that listing as written. Do not add claims the privacy policy does not
already make.

**[Version 1.9.2 local candidate](docs/release-candidate.md) · Manifest V3 · Chrome 116+ · All rights reserved (source-available, not open source)**

> **Evidence status.** No real-world classifier accuracy has been measured. The only reproducible figure is 43/48 (89.6%, 95% CI 78–95%) on author-written *synthetic* captions (rules build, lexicon v17, unchanged from v16), which is a regression check, not an accuracy estimate. This previously examined set is now a regression fixture. The pattern detector's false-alarm rate has been validated **in simulation only** ([detector validation](docs/implementation/06_DETECTOR_VALIDATION.md)). See [evaluation protocol](docs/research/EVALUATION.md).

> **Release candidate:** automated tests cover the application and packaged
> extension. Live Instagram acceptance testing is only partially complete, and
> a multi-user beta is still pending. See the [tracker](docs/TRACKER.md)
> for the remaining gates.

[Install](#install-locally) · [Screenshots](#a-look-inside) ·
[How it works](#how-it-works) · [Privacy](#privacy-and-data-control) ·
[Development](#development-and-testing) · [Troubleshooting](#troubleshooting)

## A look inside

These screenshots show the actual extension using **synthetic demonstration
data**. They contain no personal viewing history.

### Your feed at a glance

![Doomscroll dashboard showing watch time, reel count, category breakdown, and baseline readiness using synthetic data](store-assets/dashboard-demo.png)

Switch between **Today**, **Week**, and **Month**. The popup shows focused
viewing time, reels shown, how many stayed on screen for 3 s or more, and the
longest session in clock time (which includes pauses, so it can exceed viewing
time), followed by one category bar. A trend
of emotionally charged share appears once enough days exist. Bars grow in and
the trend line draws itself; that motion stays off when the system asks for
reduced motion. Tracking can be paused from the popup.

The screenshot above is a synthetic capture of the report. Rebuild and reload
the extension to see the current layout and motion.

### Controls you can inspect

![Doomscroll settings showing tracking, diagnostic, and optional intervention controls using synthetic data](store-assets/settings-demo.png)

The settings page brings together tracking controls, pattern thresholds,
watched categories, sessions, creator statistics, detection logs, intervention
history, extraction health, and CSV exports.

## What you can do

| Feature                 | What it provides                                                                              |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| Track completed views   | Record the reel identifier, visible watch duration, timestamps, and available text metadata.  |
| Understand your feed    | Browse category breakdowns, daily trends, sessions, and creator statistics.                   |
| Spot unusual repetition | Compare recent content with a recency-weighted baseline from your own previous fourteen days. |
| Choose interruptions    | Enable notifications, full-screen prompts, or prompts with a short dismissal delay.           |
| Reel count reminder      | Choose a number of Reels per session. It counts saved views only, whatever they are about, with a ten-Reel snooze. |
| Reels time reminder      | Choose an active viewing limit from day one, shown on the Instagram page (or as a desktop notification if chosen) with a five-minute snooze. |
| Pause reminders         | Hold every reminder type for an hour or the rest of the day from the popup; tracking carries on. |
| Correct a label         | Give a reel your own topic and tone; your label is shown in session details and exports.      |
| Take a break            | Leave the Reels feed and receive a reminder if you return during a fifteen-minute break.      |
| Inspect decisions       | See detection reasons, delivered prompts, responses, and failed delivery counts.              |
| Diagnose extraction     | A page notice when reel identity cannot be read, plus health details in Settings.             |
| Control your data       | Pause tracking, export three separate CSV datasets, or delete tracked history.                |

## Install locally

### Requirements

- A current desktop Chrome browser; the manifest's minimum is **Chrome 116**.
- **Node.js 22.12+ within the 22.x line, or Node.js 24+**, with npm.
- Git to clone the repository.
- `zip` and `unzip` for release packaging and packaged browser tests.

Chrome's minimum API version is not a guarantee that every older release has
been tested. See [browser compatibility](docs/browser-compatibility.md).

### Build and load

```sh
git clone https://github.com/sogoyalz/Doomscroll.git
cd Doomscroll
npm ci
npm run build
```

1. Open `chrome://extensions` in Chrome.
2. Turn on **Developer mode**.
3. Choose **Load unpacked** and select the generated **`dist/`** directory.
   Settings opens. Press **Start tracking**; nothing is recorded before that.
4. Pin Doomscroll from Chrome's Extensions menu for quick access.
5. Open Instagram Reels at `https://www.instagram.com/reels/` and browse normally.
6. Open the popup to inspect recorded views; use **Settings** for the detailed dashboard.

Load `dist/` from the repository. After rebuilding, open the Doomscroll popup.
If Chrome is running a different version, select **Reload Doomscroll**.
For a rebuild with the same version number, reload Doomscroll on
`chrome://extensions`. In both cases refresh open Instagram tabs afterward.
Until Chrome reloads the extension, it can keep requesting scripts removed
by the rebuild, even when the dashboard opens normally.

### What to expect on the first day

Nothing is recorded until you press **Start tracking**. Reminders and the on-page
diagnostic panel start switched off. The popup reports saved views, focused time, sustained exposures, classification coverage and supported themes for the active session.
Choose any combination of four reminders in Settings.

- A time limit works immediately, including in minimal collection mode.
- A Reel limit counts saved views in the session, whatever they are about, and also works in minimal collection mode.
- A daily limit, in minutes or Reels, adds up all sessions of the day ([how it counts](docs/reel-limit.md)).
- A gentle repetition reminder can appear when five distinct Reels among six recent views share meaningful wording in one document. It needs standard collection. Replaying one Reel or sharing hashtags alone cannot qualify. Templates can match, and different descriptions of the same subject can be missed.
- Experimental: personalized reminders compare your current feed with your own history. They need clear labels on 7 of the last 14 days and 20 Reels with a clear emotional tone. Many Reels have no such label, so they may never start; the popup and Settings then say so.

Different reminder types are spaced ten minutes apart, except that a limit you set waits only one minute after another reminder (the session's Reel limit waits ten after the session's time limit). Both content reminders share a single gentle prompt per session. Only personalized patterns can escalate. A timer that comes due during a pause or cooldown waits for eligible activity.

A view is recorded when it finishes, such as when you move to another reel.
Very fast passes under **250 milliseconds** are ignored. The watch-time clock
excludes hidden-tab time and time spent under an extension overlay; it does not
measure attention or whether you actually watched the video.

## How it works

![Four-stage workflow: observe reel metadata, save completed views locally, compare with personal history, and optionally offer a break](docs/images/how-it-works.png)

<details>
<summary>Animated workflow (optional)</summary>

![Animated illustration highlighting each stage of the local reel-processing workflow](docs/images/how-it-works.gif)

Illustration only; this is not a recording of Instagram activity. The animation
plays twice. The static diagram above contains the same workflow.

</details>

### 1. Observe the active reel

The content script identifies the reel around the viewport midpoint and reads
its caption, hashtags, audio attribution, and creator handle when available. When
the page already exposes words shown in the video as text (the quoted part of
Instagram's own image description, or subtitle lines the player has loaded), it
reads those too. The default build never fetches subtitles, reads pixels or captures audio.
A separate MAIN-world bridge reads the identity from React's player data,
supporting both `media.code` and numeric `mediaId` layouts. If that fails, the
extractor uses a creator/video-filename fallback.

Focused time banks only while the tab is visible, the window is focused, no
Doomscroll overlay is open, and there has been user activity in the last 90 s.
Only the time of the last interaction is kept, never keys, positions or targets.

Metadata that arrives late is merged with the initial reading. A view's recorded
watch duration is capped at ten minutes to limit runaway timers. Sessions use
a configurable inactivity gap, defaulting to two minutes.

### 2. Save and deliver together

When a view finishes, the content script starts the local queue write and the
message to the service worker in the same moment. It does not wait for the
save to finish before sending. The worker assigns the session, classifies the
view, and writes history to IndexedDB. Unique event IDs make a retry safe: it
does not add another view or inflate session totals.

Recovery runs when the worker starts and through a periodic alarm. Historical
recovery updates history without interrupting an unrelated tab. A recent live
message can still deliver an eligible prompt if recovery saved its view first.

### 3. Classify the available text

The classifier uses a local weighted lexicon: curated hashtags, phrases,
individual words, and emoji. Audio titles receive a lower weight than authored
caption text. It produces a category, a heuristic confidence score, and matched
terms; that score is not a calibrated probability.

| Category group                                     | Labels                                                                                                         |
| -------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Emotional categories, called “charged” in the code | Joyful, sad, breakup, anxious, angry, motivational, romantic                                                   |
| Topics                                             | Comedy, music, dance, food, fitness, sports, tech, fashion, travel, gaming, pets, art, entertainment, learning, finance, news, science, relationships, beauty, family, home, vehicles |
| Neutral                                            | Readable text that did not produce a qualifying category match                                                 |
| Unclassified                                       | No usable text signal; stored separately from neutral                                                          |

The production classifier uses **local rules**. Only the experimental build offers a trained local
DeBERTa model (`local-ml`) for new views. The model build also offers optional local text recognition and player audio transcription on Reels pages.

A category written in the caption or hashtags decides the reel. A song title,
or hearts used as decoration, does not replace that category. A caption that
is only a heart is still romantic, and a song title is used when the caption
names no category.

### 4. Compare with your own baseline

Detection uses the current session's recent views and the previous fourteen
local calendar days, excluding today. Baseline counts are weighted toward
recent days with a seven-day half-life.

The default decision requires all of the following:

| Check                | Default requirement                                                                            |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| History              | At least 7 nonempty days within the previous 14 days                                           |
| Baseline sample      | At least 20 charged reels across those days                                                    |
| Recent window        | The latest 30 views in the current session (configurable)                                      |
| Readable sample      | At least 8 classified views in that window                                                     |
| Charged sample       | At least 5 charged views in that window                                                        |
| Dominance            | One category represents at least 60% of the window's charged content                           |
| Change from baseline | That category's share is at least 1.5 times its baseline share                                 |
| Watched category     | The dominant category is selected for detection; defaults are sad, breakup, anxious, and angry |
| Statistical evidence | The window is improbable under your own baseline: beta-binomial tail on readable reels, Bonferroni over watched categories, α = 0.01 per check |

In simulation (1,000 sessions per scenario, held-out seed) this keeps chance
detections at or below 5% for unchanged feeds with 5–60% emotional content, down
from 46–73% without the gate, while still catching 90% of sudden shifts. It
assumes reels are independent: a feed where each reel repeats the previous
category 30% of the time showed 32% false alarms. Real-feed behaviour is unmeasured.

**The denominator matters:** dominance is measured among charged categories,
not all watched reels. Topics, neutral content, and unclassified views do not
contribute to that denominator. Statistics in the popup can use a different
denominator because they describe the full feed.

The log records why detection did not fire as well as positive findings.
Repeated matching outcomes are collapsed into entries with occurrence counts.

## Optional prompts and breaks

Detection and intervention are separate. A detected pattern only leads to a
prompt when interventions are enabled, the streak threshold is met, and the
cooldown and session limits permit it.

| Level               | Default classified streak | Behavior                                                         | Cooldown between sessions |
| ------------------- | ------------------------- | ---------------------------------------------------------------- | ------------------------- |
| Notification        | 5 in a row, or 5 in the window including 2 of the last 5 classified once a pattern is detected | A small card on the Instagram page (default), or a desktop notification if chosen | 10 minutes                |
| Full-screen prompt  | 10                        | Offers **Take a break** or **Keep scrolling**                    | 20 minutes                |
| Prompt with a delay | 20                        | Keeps **Take a break** available; delays dismissal by 10 seconds | 30 minutes by default     |

Each level can fire at most once per session. The strongest eligible level is
chosen directly; a long streak does not have to pass through every weaker
prompt first. Unclassified reels neither extend nor break a classified streak.
Streak counting spans the session independently of the 30-view window.
The ladder values above are defaults in code; not every value is exposed as a
settings control.

Accepting a break leaves the Reels feed for Instagram's home page and stores a
**fifteen-minute break**. Returning to Reels during that interval can show a
reminder, with an option to end the break. It does not lock the browser or track
activity on other devices.

Failed delivery is retried with a one-minute delay per level and does not spend
the once-per-session allowance. The history panel separates failed delivery
attempts from shown prompts; legacy records without delivery metadata remain
included. “No early end recorded” means no early-ending request was received,
not proof that scrolling stopped.

## Architecture

```mermaid
flowchart TD
    Page["Instagram Reels page"] --> Bridge["MAIN-world bridge: reel identity"]
    Page --> Content["Content script: active reel, metadata, dwell time"]
    Bridge --> Content
    Content --> Queue["Chrome local storage: pending views"]
    Content --> Worker["Background service worker"]
    Queue -->|Startup and alarm recovery| Worker
    Worker --> Rules["Local rules classifier"]
    Rules --> DB[("IndexedDB: views and sessions")]
    DB --> Daily["Daily aggregates"]
    DB --> Detection["Session pattern detector"]
    Daily --> Detection
    Detection --> Logs[("Detection and intervention logs")]
    Detection --> Gate["Opt-in, streak, break, and cooldown checks"]
    Gate --> Prompt["Notification or page overlay"]
    DB --> UI["Popup and settings"]
    Daily --> UI
    Logs --> UI
```

The worker serializes history writes and extraction-health updates, so two tabs
cannot drop a sample by saving at the same time. Settings reads can bypass that
queue. Statistics requests stay inside it because they also refresh daily
aggregates. Exports, deletion, and settings changes are accepted only from
extension pages.

| Location                               | Responsibility                                                                                           |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| [`src/content/`](src/content/)         | DOM extraction, identity bridge, dwell clock, overlays, navigation, diagnostic HUD                       |
| [`src/background/`](src/background/)   | Message routing, session assignment, IndexedDB, aggregation, detection, interventions, maintenance       |
| [`src/shared/`](src/shared/)           | Classifier and lexicon, detection rules, settings validation, CSV encoding, analytics, message contracts |
| [`src/popup/`](src/popup/)             | Watch time, category bar, trend, and detection status                                           |
| [`src/options/`](src/options/)         | Settings, sessions, creators, logs, extraction health, tuning, data controls                             |
| [`tests/`](tests/)                     | Unit and integration tests, including IndexedDB and message-pipeline behavior                            |
| [`e2e/`](e2e/)                         | Packaged-extension tests in isolated Chromium profiles                                                   |
| [`scripts/`](scripts/)                 | Packaging, private-data checks, evaluation, labeling support, demonstration screenshots                  |
| [`tools/label.html`](tools/label.html) | Local manual labeling interface for evaluation                                                           |
| [`docs/`](docs/)                       | Architecture, internals, live validation, beta criteria, and release guidance                            |

Built with **TypeScript, React 18, Vite, the CRXJS Vite plugin, and `idb`**.
Tests use **Vitest, jsdom, fake-indexeddb, and Playwright**.

## Privacy and data control

The extension's processing is local. It does not send viewing data to a server.
Instagram itself still operates as a networked website; the extension does not
make Instagram browsing offline.

| Data                                                                                     | Storage and retention                                                            |
| ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| Per-view identifiers, captions, hashtags, audio names, creators, timings, and categories | IndexedDB; kept for 7, 30 or 90 days (Settings). New installs default to 30; installs updated from ≤1.1.2 keep 90 |
| Sessions, detection logs, intervention logs                                              | IndexedDB; pruned with the same retention setting                                  |
| Minimal collection mode (optional)                                                      | Saves only category, confidence, timings, session and a keyed reel pseudonym; no caption, hashtags, audio or creator |
| Daily summaries                                                                          | IndexedDB; retained until you delete history                                     |
| Settings, session state, cooldowns, diagnostics, break state                             | Chrome local storage                                                             |
| Pending completed views                                                                  | Chrome local storage; expire after 24 hours and are removed on pause or deletion. Text-free in minimal mode |

Use the settings page to export reels, detection logs, and intervention logs as
**three separate CSV files**. Export encoding guards against spreadsheet formula
injection. Exports still contain sensitive viewing information, including
creator handles and captions, and should remain outside the repository.

Pausing stops observation and recording while keeping existing history.
Deleting history also clears pending views and associated break/session state;
preferences remain. Direct and Accounts surfaces are excluded on fresh loads
and in-app navigation. No mobile Instagram or other-device activity is tracked.

Permissions in the default (store) build are limited to `storage`, `alarms`,
Instagram host access, and optional `notifications`. The CSP allows no WASM. The
experimental model build (`DOOMSCROLL_MODEL=1`) adds `offscreen` and
`'wasm-unsafe-eval'`. Instagram can still tell the extension is present from its
DOM attributes; local processing doesn't make use of the extension undetectable. Read the [privacy policy](PRIVACY.md) and
[security documentation](docs/security.md) for details.

## Development and testing

```sh
npm ci
npx playwright install chromium
npm run verify
```

`verify` runs typecheck, lint, unit/integration tests, a production build,
packaging, and packaged Chromium tests. On Linux, Playwright may also need system
dependencies; use `npx playwright install --with-deps chromium`.

| Command                  | Purpose                                                                |
| ------------------------ | ---------------------------------------------------------------------- |
| `npm run dev`            | Start Vite for local extension development                             |
| `npm run build`          | Build the rules-only extension into `dist/` (offline after `npm ci`)   |
| `DOOMSCROLL_MODEL=1 npm run build` | Experimental build with the zero-shot model (downloads weights) |
| `npm run typecheck`      | Check TypeScript without emitting files                                |
| `npm run lint`           | Check source with ESLint                                               |
| `npm test`               | Run unit and integration tests and print V8 coverage                   |
| `npm run test:browser`   | Test the existing release ZIP in Chromium; run `npm run package` first |
| `npm run package`        | Build the rules-only `doomscroll-1.9.2.zip` with a SHA-256 sidecar |
| `DOOMSCROLL_MODEL=1 npm run package` | Build the experimental `doomscroll-1.9.2-model.zip` and sidecar |
| `npm run package:verify` | Build independently twice and check that archive bytes match           |
| `npm run security:check` | Scan committed Git history for secrets and private-data files          |
| `npm audit`              | Check dependency advisories                                            |
| `npm run assets:store`   | Capture synthetic-data UI screenshots from an existing `dist/` build   |
| `node scripts/simulate-detector.mjs` | Detector false-alarm / detection simulation (`--legacy`, `--calibrate`) |
| `node scripts/eval-classifier.mjs`   | Freeze and evaluate a blind-labeled dataset ([protocol](docs/research/EVALUATION.md)) |
| `python research/analyze.py`         | Session diversity / repetition analysis of an export ([research/](research/README.md)) |

Enable the local push guard when contributing:

```sh
git config core.hooksPath .githooks
```

The release ZIP contains the built extension rather than source files, test
results, or browsing exports. Packaging requires `zip`; browser tests extract
the archive using `unzip`. CI also verifies reproducible packaging and runs
security checks. See the [CI workflow](.github/workflows/ci.yml).

### What the automated tests cover

- Classification, confidence behavior, aggregation, and detection thresholds.
- Session boundaries, all intervention levels, cooldowns, and break reminders.
- IndexedDB schema migration, concurrent duplicate delivery, and recovery races.
- Worker/browser restart, missing-alarm restoration, and replay after deletion.
- Actual packaged content scripts reading synthetic reels and numeric media IDs.
- Popup/settings controls, pause behavior, CSV export, and history deletion.
- Delayed dismissal, navigation away for a break, and reminders on return.
- SPA privacy exclusions for Direct and Accounts.

The browser suite uses synthetic HTML at a mocked Instagram URL and temporary
browser profiles. It does not log in to Instagram. Passing fixtures establishes
behavior for those inputs, not compatibility with every live layout.

## Troubleshooting

| Symptom                              | What to check                                                                                                                                               |
| ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| No reels recorded                    | Load `dist/`, enable tracking, refresh Instagram after extension reload, and keep the Reel visible in the focused window for at least 250 ms before moving on.                            |
| Pattern detection is still learning  | It needs seven nonempty historical days and enough charged samples within the trailing fourteen days; today does not count toward that baseline.            |
| No prompt despite a detected pattern | Check opt-in, the selected categories, streak length, current break, per-session limits, and cooldowns.                                                     |
| Notifications do not appear          | All four reminder types start off; a new install shows a **Choose your reminders** card, which can be reopened from Settings. Open Settings → **Reminders** → **Why no reminder?** for the reasons in plain words. **Full status** shows whether each reminder type is on, whether personalized reminders have enough history, the last decision and the last delivery step. **Test reminder on the Instagram page** shows a sample on an open Instagram tab without recording anything. For desktop delivery, set **Show reminders** to desktop notifications and click **Test desktop notification**. You can run the test before you have a viewing baseline. If Chrome accepts it but no banner appears, check system notification settings for Chrome and Focus or Do Not Disturb. |
| Missing audio or reel identities     | A notice appears on the page when identity cannot be read. Settings still has the full extraction health. Some reels simply have no caption or song credit. |
| Stats say saves are failing          | Inspect the storage warning and extension service-worker errors. Available disk/storage and extension reloads can affect persistence.                       |
| Old behavior after an update         | Rebuild, reload the extension, and refresh open Instagram tabs.                                                                                             |
| Browser tests cannot launch          | Install Playwright Chromium and its system dependencies, then rebuild the release ZIP.                                                                      |

Use the [manual Instagram validation protocol](docs/doomscroll-2/16_LIVE_VALIDATION_PROTOCOL.md) for a structured
manual check. Report reproducible issues with browser/extension versions and
sanitized steps; do not attach private exports, credentials, or feed captures.

## Known limits and release status

- **Instagram can change its DOM and React internals.** The numeric media-ID
  fallback addresses one observed layout; it cannot guarantee future layouts.
- **Text rules have limited understanding.** They cannot reliably interpret
  visual-only reels, sarcasm, context, or every language. Neutral and unreadable
  content must not be interpreted as evidence about a person's emotional state.
- **Audio extraction needs live validation.** Reels may lack visible attribution,
  and a missing field can also mean a selector failed. Synthetic tests alone do
  not distinguish these cases in production.
- **Storage is resilient, not lossless.** The save and the worker message start
  together, so a closing page is less likely to lose the view. If both fail
  before they leave the tab, that view is still gone.
- **A changing baseline can absorb a sustained shift.** Detection measures
  unusual content relative to recent history, not a universal healthy-feed target.
- **Effectiveness is unproven.** A prompt acceptance or unbroken reminder does
  not establish reduced scrolling or improved well-being. Exploratory
  single-person classifier results are not a general accuracy guarantee.

Earlier builds (October 2026) verified some extraction and save behavior. The latest public
layout check resolved all four mounted reel identities and readable captions
and authors; comments required login and were not validated. Full live
acceptance, a multi-user beta, and public-release gates remain open.

## Further reading

- [Architecture](docs/architecture.md) and [implementation internals](docs/INTERNALS.md)
- [DOM extraction notes](docs/dom-notes.md)
- [Current status](docs/CURRENT_PROJECT_STATUS.md), [older reports](docs/archive/README.md) and [browser compatibility](docs/browser-compatibility.md)
- [Beta tester guide](docs/beta-tester-guide.md) and [acceptance criteria](docs/beta-acceptance.md)
- [Research background](docs/PAPER.md)
- [Privacy policy](PRIVACY.md) and [security safeguards](docs/security.md)
- [Screenshot generation](store-assets/README.md)

## License

[All rights reserved](LICENSE) · Copyright © 2026 Sourav Goyal.

You may install and run a copy that is offered to you, including from the
Chrome Web Store, for your own use. Copying the source, changing it, or
shipping it as another product needs written permission. The notice does not
allow unlawful use.

### Review classification mistakes

In Settings → Sessions, open a session and expand a reel. Watch the linked
reel, choose its topic and emotional tone independently, and save the review.
For example, a romantic song can have topic **music** and tone **romantic**.
These suggestions use caption and hashtag words only; soundtrack titles and
decorative emoji cannot establish either label. Ties show **Uncertain**.
The existing summary bars and alert detector still use the legacy single category.

Reviews stay in local history, survive automatic reclassification, and are
removed with history (including when raw views pass their configured retention limit). Export reels includes
human labels, predictions at review time, and the classifier version. Reviews
are evaluation examples; saving them does not automatically train a model or
rewrite past alerts. The rules' confidence is not measured accuracy.

Evaluate an exported file with:

```sh
node scripts/eval-reviews.mjs /path/to/doomscroll-reels.csv development
node scripts/eval-reviews.mjs /path/to/doomscroll-reels.csv holdout
```

The script deduplicates reels and assigns a stable approximately 20% holdout by
reel identity. Tune using development examples only, then evaluate the holdout.
It reports separate correct, labeled, and uncertain counts for topic and tone;
blank human labels are excluded. Review a broad sample, including correct
predictions, rather than only obvious mistakes. Selected reviews alone do not
establish overall feed accuracy. An experimental zero-shot model exists in a separate developer build; no remote inference is used.

### Experimental zero-shot model (developer build only)

Not in the default build. Build with `DOOMSCROLL_MODEL=1 npm run build` (downloads
pinned, checksum-verified weights; needs huggingface.co). Then
Settings → Advanced → Classification engine → **Experimental zero-shot language model** enables
pretrained natural-language inference for new reel views. The packaged model is
`Xenova/nli-deberta-v3-xsmall`, an ONNX quantization of
`cross-encoder/nli-deberta-v3-xsmall`, trained on SNLI and MultiNLI (Apache-2.0).
It was not trained on your viewing history or Instagram videos.

It reads up to 600 characters shared among captions, hashtags and available on-screen and speech text and predicts topic and tone
separately. Background music titles are excluded. Ambiguous predictions abstain.
The selected category combines rules and model evidence. Weak or conflicting labels can suppress a personalized reminder.
Model scores are not calibrated accuracy. For English and Hindi text and
English speech, enable **Use local OCR and speech recognition** in standard mode.
This also selects the semantic model. The extension samples one frame and up to five
seconds of the active player's audio per focused Reel on /reel/ or /reels/.
Tesseract and multilingual Whisper Base run on-device. Hindi and other speech is detected but not used, because this model is not accurate enough in Hindi. Repeated subtitles are filtered and each distinct source gets space in the model input. Short views, protected media,
music, multilingual speech and stylized text may yield missing or incorrect results.
The session details show which channels provided text. Samples and recognized
words are transient. Existing page-provided captions and subtitles follow
the normal retention setting. To return to the original setup, select Local keyword rules.

In standard collection, **Inspect new Reels for 5 minutes** shows the latest newly completed view and available evidence in Settings. It does not enable sampling. Export diagnostics saves up to 20 recent results locally. Identifiers, timestamps, raw text and normalized model input require the separate private export checkbox. Select automatic CSV download before starting to save the first ten results and stop. Clear or expiry discards unexported rows. Use **Stop and clear inspector** to clear it early. Keep the inspector closed during blind reviews.

Inference runs in a dedicated worker hosted by a hidden extension document with bundled WASM. No reel text,
model request, or correction leaves the device. Model errors or a 20-second text timeout fall back to rules. Media processing has a separate 35-second timeout.
Old history is not re-run through the model; saved model predictions are only
re-combined with updated word lists. Switching engines can affect
category distributions used by existing baselines; review alerts before enabling
interruptions. The experimental ZIP is about 125 MiB, including the models and local ONNX/WASM runtime (a
pre-release `onnxruntime-web` pulled in by `@huggingface/transformers`). It has no
measured accuracy on real reels and isn't a store candidate.

`DOOMSCROLL_MODEL=1 npm run build` prepares pinned, SHA-256-verified model assets using
`scripts/model-assets.json` and `scripts/whisper-assets.json`; the first developer build needs network access.
An installed extension runs offline. Model assets are generated and ignored by Git.
Run `node scripts/eval-model.mjs` after preparation for a synthetic development
benchmark against the rules. Those authored examples are smoke tests, not an
independent or representative estimate of Instagram accuracy.

`node scripts/eval-benchmark.mjs [dev|holdout] [rules|model|both] [--errors]`
scores the final stored category for both engines against 115 labeled,
Instagram-style captions (`tests/fixtures/model/benchmark-*.json`), including
love-song music reels, Hinglish, hashtag-only posts, and captions cut off with
"… more". Use `dev` for tuning and reserve `holdout` for evaluation. Both sets use fictional
examples. Measuring accuracy on Instagram requires separately reviewed real reels.

In model mode the stored category combines both engines: a category written in
the caption or hashtags stands, otherwise the model's topic names the reel, a
model tone with no written support counts only at 0.9 or above, and a romantic
tone never replaces a music or dance topic. The soundtrack is not read by
either side of the combination.

To evaluate saved model predictions against your own reviews, export reels and run
`node scripts/eval-reviews.mjs /path/to/doomscroll-reels.csv holdout model`.
This excludes rules/fallback reviews and compares the saved model prediction with
the human label. Blank human labels are excluded, so this measures agreement on
labeled dimensions, not false positives on verified neutral content. Collect a
representative sample before interpreting it as feed performance.
