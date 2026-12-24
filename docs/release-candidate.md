# Release candidate: limits first

Prepared 23 December 2026. **Not released, not approved, not submitted.** The version number is unchanged at 1.9.2. That version was never published and is higher than the public 1.1.0, so it can be used as it is. A different number means a new build, and the live test has to run on the build that is uploaded.

## What is in it

- **Counting and limits come first:** Reels and viewing time, a time limit and a Reel limit for one session or [for the whole day](reel-limit.md), snooze and pause. All reminders are off until chosen.
- **Consent first:** a new install records nothing until **Start tracking** is pressed, beside a list of what will be saved. People who update from a version before 1.9.2, including the public 1.1.0, first see what is newly saved; tracking waits for their choice.
- The dashboard, exports and deletion.
- Topics and tones from captions and hashtags, called guesses in the popup and Settings, with honest unknowns.
- A repeated wording reminder, off by default.
- Personalized detection is confined to experimental model builds. The release ignores old opt-ins and retains earlier logs for export or deletion.

Not in it: any AI model, on-screen text reading, speech, or the new insights page. Do not advertise AI or an accuracy figure.

## What changes for people on 1.1.0

| | Public 1.1.0 | This build |
|---|---|---|
| Size | 77 MB, with an old language model | 163 KB, no model |
| Before the first click | Records | Records nothing |
| Permissions | `storage`, `alarms`, `offscreen`; all of `*.instagram.com` | `storage`, `alarms`; only `www.instagram.com` |
| After the update | – | History kept, tracking paused until they answer once |

## The exact build

| | |
|---|---|
| Source ID | `1.9.2/rules/capture-2/b7f80b752da2` |
| ZIP | `doomscroll-1.9.2.zip`, 164,166 bytes |
| SHA-256 | `67301fb826263e2ccadfe0cbfe402024834ba655de49c1c1ef5aab5f7984a919` |
| Classifier | word lists of version 25, read as version 27 (hidden characters, Hindi dots) |
| Permissions | `storage`, `alarms`; `notifications` only if chosen; `https://www.instagram.com/*`. Unchanged from 1.9.2 |
| Network requests | None. The package check refuses source that makes one |

This is the build the owner tested on 24 December (`d046193af5fa`, SHA-256 `15022bcfb38d…`) plus one change: [cut-off captions are completed](dom-notes.md#december-2026-captions-cut-at-the-first-line). That change has not been seen signed in. If it disappoints, the tested build can be released instead.

Rebuild with `npm ci && npm run package`, then `npm run package:verify`.

## Checks on this build

All on one Apple M5 Mac with made-up pages.

| Check | Result |
|---|---|
| Unit tests | 2,137 of 2,137, also in four shuffled orders and time zones. A fifth run timed out in one database test while other checks ran beside it; the same order passed alone |
| Browser tests on the packaged ZIP, with the accessibility scan | 42 passed, 10 experimental checks skipped. NLI build of the same source: 48 passed, 3 skipped because they belong to another build, then the three tests added or changed since. The E5 Mini build was not rerun |
| The same on Chrome 116.0.5845.96, the oldest supported | 41 passed, 11 skipped: the ten above, and the update test, which that Chrome cannot run |
| Update from a build of the real 1.1.0 source | Pass |
| Types, lint, private-data scan | Pass |
| Reproducibility | Two builds are identical. A fresh offline install gave the same ZIP on an earlier build |
| Spreadsheet formulas in exports, hostile page text, forged messages, minimal mode on disk, old database versions | Covered by the unit tests above |
| Worker recovery | On an earlier build: all 1,000 synthetic views saved and counted with 893 pending at interruption |

**Not done:** a review by someone other than the author, a real screen reader, an ordinary 8 GB laptop, other operating systems.

## Blockers

1. **Live test:** the core of it [passed while signed in](#signed-in-check-by-the-owner) on 24 December 2026. The open boxes below remain, and the completed captions need one look. The [validation record](validation/FINAL_RELEASE_VALIDATION.md) has a 15-minute list.
2. **The 1-minute reminder** now appeared for the owner while signed in, on this build. Why it was missing in the first test, on an earlier build, is [still not explained for certain](reminder-visibility.md).
3. **The public privacy page must change together with the store version.** It is the text of 24 November 2026, written for 1.1.0, and it follows `main`. Publish it when this version goes public, not weeks before.
4. **Owner decisions** below.

### Live test, 30 Reels

Use a separate Chrome profile so old records cannot mix in. Follow the [full protocol](live-session-protocol.md) for details. Write down only counts.

- [ ] Settings says tracking is off. Scroll two Reels: nothing is counted. Press **Start tracking**.
- [ ] Settings → **Advanced** shows the source ID above.
- [ ] Scroll 30 Reels, counting by hand. Include quick swipes, one long watch, one repeat, a tab switch and a visit to a profile. Compare with the popup.
- [ ] With only the time limit on: the reminder at 1 minute appears; snooze and dismiss work. **If it does not appear,** go straight to Settings → **Why no reminder?** → **Copy reminder report** and keep that text. It has no Reel in it.
- [ ] With only the Reel limit on: the reminder at 10 Reels appears once. With both on, the time reminder waits at least a minute after the Reel one.
- [ ] With only a daily limit of 10 Reels: scroll 6, leave Reels for three minutes, scroll 4 more. The reminder says it is the daily limit, and the popup shows the whole day.
- [ ] Desktop reminders with permission refused: a clear message, nothing lost.
- [ ] Pause: the count stays fixed.
- [ ] Export and delete work.

Thirty Reels check that it works. They do not measure accuracy.

### Signed-in check by the owner

24 December 2026, on build `d046193af5fa`, before cut-off captions were completed. The owner scrolled their own feed; only counts and times were kept here.

| Check | Result |
|---|---|
| Reels counted by hand / saved | 31 / 31. All different, no double, one session. The owner first said 30 and corrected it to 31 after seeing the saved number, so this is not a blind count |
| 1-minute reminder | **Appeared**, after about 63 s of counted viewing. Time stopped while it was open, and scrolling on was still recorded |
| Creator / whole caption / sound name | 31 / 10 / 10 of 31. The page showed only the start of the other 21 captions |
| Topic named | 11 of 31. Not a measure of accuracy |
| Time | 1.3 minutes counted of 5.8. The rest includes switching to other windows, which was not timed separately |
| Export | Worked twice; the second file held all 18 earlier views |

Not tried while signed in: Reel limit, daily limit, refused desktop permission, pause, delete, a repeat on purpose. The first two, pause and delete worked for a visitor.

### First check on real Instagram, without an account

23 December 2026, on the earlier build `3a4d5be1f091`, at the owner's request. A script opened instagram.com/reels as a visitor in a separate browser and moved with the arrow keys at a normal pace. Nobody was signed in, nothing was bypassed, and only counts were kept. Instagram stops visitors after a few Reels, so the run went back and forth between three.

| Check | Result |
|---|---|
| Views by the address bar / saved / in the popup | 30 / 30 / 30, none missing, none extra, all with the real Reel ID |
| 1-minute reminder | **Appeared after 64 s**, once. Snooze worked |
| Caption complete, creator found | 30 of 30, 30 of 30 |
| Sound name | None: the visitor page does not show it. The owner's signed-in session had it on 24 of 61 |
| Watched time | 120 s of a 125 s run |

**This is not the full live test.** Only three different Reels were seen, the signed-in page can be laid out differently, and a script does not scroll like a person. Still open: 30 different Reels while signed in, the Reel limit, pause, export and delete on Instagram.

### Second check on real Instagram, without an account

24 December 2026, on build `7f701ad8ef81`, at the owner's request. The present build differs only in Settings: an empty detection log is hidden. The run was done, in the same way: a script, a visitor, nobody signed in, only counts kept. At most five different Reels were seen.

| Check | Result |
|---|---|
| Before **Start tracking** | 4 moves, nothing saved |
| Views by the address bar / saved / in the popup | 30 / 30 / 30, none missing, none extra, all with the real Reel ID |
| Watched time | 114 s of a 118 s run |
| 1-minute reminder | Appeared once, after 62 s. Snooze worked |
| Limit of 10 Reels | Appeared once, at 10 saved Reels. Snooze worked |
| Pause | 4 moves, count unchanged |
| Export and delete, with the buttons | Every Reel ID in the file; nothing left after deleting |
| 1 minute and 10 Reels together | Reel reminder after 24 s, time reminder 64 s later; 38 of 38 views saved |
| Daily limit of 10 Reels: 6, two minutes 20 seconds away, 4 more | Two sessions, one reminder at 10 Reels, worded as the daily limit |

Still open: 30 different Reels while signed in, desktop reminders, and a person scrolling.

### Rehearsal on a made-up page

23 December 2026, the build before the sleep fix, real Chromium, a script instead of a person. **This is not the live test:** the page was drawn by us, so it says nothing about Instagram's real layout.

One run of 30 counted Reels each: 0.7 to 15 seconds a Reel, three swipes too quick to count, one Reel seen twice, a visit to a profile, then pause, export and delete.

| Check | Time limit only | Reel limit only | Both |
|---|---|---|---|
| Saved before Start tracking | 0 | 0 | 0 |
| Counted by the script / shown in the popup | 30 / 30 | 30 / 30 | 30 / 30 |
| Time reminder | 67 s after start (62 s of viewing) | – | 108 s, one minute after the Reel reminder |
| Reel reminder at 10 | – | Once | Once |
| Saved while paused | 0 | 0 | 0 |
| Rows exported, then left after delete | 30, 0 | 30, 0 | 30, 0 |

It found one fault: with both limits set, the time reminder was held back ten minutes. That is fixed. The Reel on screen at the moment of pausing is not saved; that is intended. Switching tabs could not be checked this way, because the automated browser keeps every tab visible.

### Harder situations

The same day and method, made-up page. Times are from single runs.

| Situation | Result |
|---|---|
| Computer asleep for 40 s with a Reel on screen (all browser processes frozen) | **Fault found:** the Reel was given 43 s. Now 3 s, the time it was watched |
| Asleep for 130 s | **Fault found:** 90 s. Now 2.9 s. In unit tests a whole night gave 10 minutes; now 4 s |
| Another tab in front for 20 s | Nothing counted while away |
| Two Instagram tabs, switching every 3 s | Every Reel saved once, one session. The due time reminder waited until one tab stayed in front for about 5 s |
| Background worker stopped 40 times in 72 s | 40 of 40 Reels saved, Reel reminder shown once |
| Browser closed, and browser killed, after 12 Reels | 12 of 12 kept, no duplicates, same session, timer continued, reminder shown after reopening |
| Page reloaded 14 times | 28 of 28 Reels saved. The timer loses up to a second at each load |
| 250 Reels in 111 s in five reused containers | 250 of 250 saved, page memory 2.2 → 2.5 MB |

If a page changes a container in the same moment as it is scrolled to, a view of a third of a second can be missed or given the previous Reel's name. The test page did this on purpose; it is not known that Instagram does.

## Decisions only the owner can make

1. **The public version, 1.1.0,** until this one is ready. It records from install without asking. Keep it or unpublish it. Unlisting does not remove it from computers that have it.
2. **Instagram's terms.** They restrict automated collection without permission. Whether reading your own page locally counts needs a qualified person. The official page could not be read by a script on 23 December 2026, so this was not rechecked.
3. **Release date,** and the version number if 1.9.2 is not wanted.

## Store rules read on 23 December 2026

| Rule | This build |
|---|---|
| [Limited use](https://developer.chrome.com/docs/webstore/program-policies/limited-use): browsing data only for a feature described prominently in the listing and the interface; state compliance on a public page | Described in both. The statement is now in `PRIVACY.md`, not yet public |
| [Prominent disclosure and consent first](https://developer.chrome.com/docs/webstore/program-policies/disclosure-requirements) | The first page lists what is saved and nothing starts before the button |
| [Local data must be disclosed too](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) | In the [listing](store-listing.md) |
| [Narrowest permissions](https://developer.chrome.com/docs/webstore/program-policies/permissions) | No new permission |
| [All code inside the package](https://developer.chrome.com/docs/webstore/program-policies/mv3-requirements) | Yes |
| [One narrow purpose](https://developer.chrome.com/docs/webstore/program-policies/quality-guidelines) | Yes: Reels viewing and reminders about it |

This is an engineer's reading, not legal advice.

## If something goes wrong after a release

- All reminders have switches, so a faulty one can be turned off in Settings.
- Chrome does not install a lower version. To go back, publish the older code under a **higher** version number. It must still open the current database, so never lower the database version.
- Pause the listing while a fix is prepared if counting, deletion or privacy is affected.

## Known limits to state openly

- Labels come from captions and hashtags and are often unknown. Real accuracy has never been measured.
- Hindi and Hinglish topics are recognised by common words only; tones hardly at all.
- A daily limit can only add up what was recorded in this Chrome profile. Another browser or the phone is not included.
- The experimental personalized reminder can be wrong. In simulations up to 5.0% of sessions without a real change still got one, above the 3.5% limit set beforehand. It is excluded from the release.
- Instagram can change its page and stop the counting until an update.
