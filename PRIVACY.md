# Privacy Policy

**Last updated:** 24 December 2026

This page describes **version 1.9.2 and later**. Your version is shown at
`chrome://extensions` under Details. Version 1.1.0 saves and asks differently:
read [its policy](docs/privacy-1.1.0.md) until your copy updates.

Doomscroll is a Chrome extension that counts the Instagram Reels you watch and,
when you ask it to, reminds you at your own time or Reel limit, or when recent
Reels repeat similar wording.
It is not affiliated with, endorsed by, or made by Instagram, Meta, or Google.

## The short version

On a new install nothing is recorded until you
press **Start tracking** in Settings, beside a list of what will be saved. If you
update from a version before 1.9.2, tracking waits until you have seen a list of what
is new in Settings and chosen to continue, to save less, or to keep it off. Whether
that question is still open, and whether tracking was on, is stored until you answer.

Everything stays on your computer. There is no server, no account, and no
analytics. Reel text and reviews are never sent to a server. The standard build
contains no machine-learning model. A separate experimental developer build can
bundle local text, OCR and speech models. Building it downloads pinned public model files
from Hugging Face, but an installed extension never downloads models or code.

**Optional local media analysis (experimental build only).** In standard mode you can
enable on-device OCR and speech recognition. While tracking a focused Reel on a
Reels page, Doomscroll may look at up to three frames in
memory, keep only the one most likely to show words, and sample up to five seconds of that
player’s audio. It never uses the microphone. Tesseract, multilingual Whisper Base and
DeBERTa run inside the extension. Samples and recognized words are handled in
memory and excluded from history, pending backups and ordinary history exports. Channel status,
speech language mode, retained source names, caption recovery status, derived labels and scores stay in local history. Ordinary page-provided text
is handled separately. For a collapsed caption, a longer version already present on the same Reel can be saved when its opening text matches. Select local rules or minimal mode to disable sampling.

**Temporary inspector.** In standard mode you can opt in from Settings for five minutes. The latest new view can display captions, tags, on-screen text, soundtrack title, local OCR and speech text when enabled, language, scores and decisions. Anyone looking at that settings page can see the text. Stop and clear the inspector, close the page or switch to minimal collection to end inspection. Up to 20 rows stay in memory. You may download a separate diagnostic CSV manually or select automatic download after ten completed views. The default diagnostic export includes build and decision summaries. The separate private option adds Reel IDs, timestamps, captions, recognition text and normalized model input. Standard history stores build versions, capture decisions, language, channel outcomes and candidate scores when available. It stays on disk until you delete it. No audio or frames are exported. Standard history remains subject to the retention policy below.

**Retention.** Per-reel history (captions, on-screen text, hashtags, audio names, creator
handles, timings and content labels) is kept for 7, 30 or 90 days, as you choose
in Settings. New installs default to 30 days; installs updated from version
1.1.2 or earlier keep 90 days until changed. Daily summaries (counts per
category) are kept until you delete history.

**Minimal collection mode.** Off by default (Settings → Tracking and your data). When
on, each new reel is classified on your device and then saved with its category
(topic or tone), scores, timings, time zone and session, and how the label was made:
the versions used, which kinds of text were present, and why there is no label. The caption, on-screen text, hashtags, audio name,
creator handle and matched keywords are not saved. The reel itself is stored as
a keyed pseudonym (HMAC-SHA-256 with a random secret kept in this browser), so
repeat views can be counted without storing the reel's ID. This is
pseudonymization, not anonymization: someone with both the secret and a reel ID
could test for a match. Deleting all history also deletes the secret. Reels
saved before you switched it on keep their text until retention removes them.
The text of a new reel goes to the extension's background process in memory
only, to be classified. The backup copy kept while a view waits to be saved
(normally under a second, at most 24 hours) holds only timings and session, no
text or reel ID. Switching minimal mode on also strips text from any backup
copies already waiting. If live delivery fails and a view is recovered from
that backup, it is saved with its viewing time but no category.

**Activity.** To stop counting time when nobody is interacting, the page script
keeps only the time of your most recent scroll, key, pointer or touch event. It
does not record which key, where, or on what.

**Detectability.** Processing is local, but Instagram's page can observe the
attributes the extension adds to its DOM, so the fact that you use Doomscroll is
not hidden from Instagram.


## What is stored

Stored locally in your browser (IndexedDB and `chrome.storage.local`):

| Data                                                                                                                           | Why                                                                                 |
| ------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------- |
| Reel identifier (shortcode, or creator handle + video filename when no shortcode resolves)                                     | To tell one reel from another                                                       |
| Caption text, hashtags, audio track name | Text signals used to categorise content. The caption includes the part behind "more" when the page already holds it or you open it |
| On-screen text, when the page already exposes it as text: the quoted words after "text that says" in Instagram's own image description, or subtitle lines the video player has already loaded. Instagram's description of people or objects is discarded, not stored. This page-text channel never fetches subtitles | Words shown in the video are often the only readable signal when a reel has no caption |
| Focused watch duration, start and end time, capture time zone, and milliseconds per local date                                                                                             | Daily watch-time totals and session duration                                                |
| Session identifier (a random UUID)                                                                                             | To group a continuous stretch of scrolling                                          |
| Assigned category and confidence                                                                                               | The dashboard breakdown                                                             |
| Detection log entries from earlier builds                                                                                                          | So you can review or delete earlier checks                              |
| Creator handle                                                                                                                 | Per-creator watch-time stats on the options page                                    |
| Interruption records (level, what prompted it, what you did about it, how far delivery got and why it ended, and any request to end a break early) | So you can review intervention decisions and responses                              |
| Per-reel analysis: status (for example "no recognized topic" or "caption cut off"), topic, tone of the content, which inputs were present, writing system, classifier versions | To explain each label and count what could not be understood. Labels and counts only, no text; in minimal mode the writing system is not kept |
| Reminder status: for each kind of reminder (time, Reel count, daily, repetition, test), the last decision and the last delivery step with its reason, plus counts per step (enums and times) | So Settings can say why a reminder did or did not appear |
| Daily limit, only while one is on: for today and at most two earlier days, the viewing time, the number of saved views, and whether the reminder or warning was given | So the limit covers all sessions of the day and reminds once. Pausing tracking keeps it; deleting history removes it |
| Limit record, while a time or Reel limit is on: how often viewing time was added or refused, how often a due reminder was held back, the reason for each from a fixed list (for example “another window was in use”), and when | So **Why no reminder?** can name the cause. **Copy reminder report** puts these numbers and your reminder settings on the clipboard, only when you press it. Nothing about a Reel is in it |
| Whether you have made a reminder choice in the setup card, and when | So the card is shown once and not again after "Not now" |
| Whether the last save failed                                                                                                   | So the dashboard can say "reels aren't being saved" instead of showing an empty day |
| Your settings                                                                                                                  | To remember your preferences                                                        |

Capture-health counters and the last observation time help identify missing captions, creator handles, audio, or Reel identifiers. Deleting history clears these diagnostics.

Human topic/tone reviews, model identifiers, and uncertainty/fallback status are
stored with each reel and included in exports. Reviews are deleted with history
and are not automatically used for training. A label you give is shown in place of
the automatic one in session details and exports. It does not
change daily totals or past reminders.

**Repetition reminders.** With standard collection and this option enabled, the worker
compares up to six recent views in memory. It uses Reel identifiers, document and
session scope, times, words and numeric text vectors. The window clears on tracking
or reminder pause, switching to minimal collection, disabling repetition, deleting
history or worker restart. The vectors and matching words are never written to the
reminder log. The saved log marks the mechanism. One local record holds the latest
automatic reminder type, timestamp and reminder ID for deduplication and spacing.
It is replaced on the next reservation and removed when you delete history.

**Pausing reminders.** When you pause reminders from the popup, the time the pause
ends is stored with your settings. Nothing else is recorded about it.

**Creator handles are included.** They are stored alongside each reel for the
per-creator breakdown, and when a reel's shortcode cannot be resolved the
identifier itself falls back to `creator-handle|video-filename`. Either way the
handles of accounts whose reels you watched are present in stored data and in
exports.

## What is not stored

- No saved screenshots, images, video, or audio
- No direct messages — tracking stays off on `/direct/`; a navigation listener can start it after you leave
- No account credentials — tracking stays off on `/accounts/` too, and never
  reads form fields, cookies, or your Instagram login
- No browsing history outside instagram.com
- Nothing at all from any other website

## Permissions, and why each one is needed

| Permission                   | Reason                                                                                                                                                                                                                                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `offscreen` | **Experimental developer build only** (not the store build): runs local text inference, optional OCR and player speech recognition in a hidden extension document. |
| `storage`                    | Save your settings and viewing history locally                                                                                                                                                                                                                                                                  |
| `alarms`                     | Run daily maintenance (rolling up stats, deleting old data) — a Manifest V3 background worker is shut down when idle and cannot use timers for this                                                                                                                                                             |
| `notifications` _(optional)_ | Show a desktop break reminder when you enable interventions, or a single sample when you choose **Test desktop notification** in versions with that control. A repetition prompt uses recent wording in standard mode. An optional Reels timer works from the first session and saves elapsed active time, its target and delivery status locally. An optional Reel limit saves the current session's ID, its number of saved views, its target and delivery status locally. Pausing tracking, changing the timer or limit, or deleting viewing data clears this progress. The sample uses fixed text and creates no viewing or intervention record; only its delivery step appears under Reminder status. |
| `https://www.instagram.com/*`  | Read reel captions on the page. This is the only site the extension runs on                                                                                                                                                                                                                                     |

## How long data is kept

Daily maintenance removes raw views older than your retention setting (7, 30 or 90 local days). Daily summaries contain counts and viewing time and remain until you delete your history.

Completed views may temporarily be queued in local storage to recover failed
message delivery. Pending copies expire after **24 hours** and are removed
when tracking is paused or history is deleted. In minimal collection mode they
contain no caption, hashtags, audio, creator or reel ID. A break with no recorded early
end does not establish that scrolling stopped.

## Your control

- **Export** — Settings, as separate CSV files: your reels under Tracking and
  your data; the detection log and any interruptions under Advanced
- **Delete** — Settings → Delete history removes all tracked history
- **Uninstalling** the extension removes everything, including settings

## Sharing and limited use

Nothing is sold, shared, or transmitted. There is no backend and no third
party.

The data listed above is used only to show you your own Reels history and to
decide, on your device, whether a reminder you switched on is due.
This use complies with the Chrome Web Store User Data Policy, including the
Limited Use requirements. The data is not sold. It is not used for advertising, credit, lending, or any
purpose unrelated to that. It is not transferred to anyone,
except for a CSV you choose to export onto your own computer.

## Changes

Material changes to this policy will be noted here with an updated date.

## Contact

Open an issue at https://github.com/sogoyalz/Doomscroll/issues
