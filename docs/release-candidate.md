# Release candidate: rules only

Prepared 23 December 2026. **Not released, not approved, not submitted.** The version number is unchanged at 1.9.2; the owner chooses a new one before any upload.

## What is in it

- A new install records nothing until **Start tracking** is pressed, beside a list of what will be saved. People who update from a version before 1.9.2, including the public 1.3.0, first see what is newly saved; tracking waits for their choice.
- Counting Reels and viewing time, the dashboard, exports and deletion.
- Text rules for topic and tone, with honest unknowns.
- Four optional reminders, all off until chosen: time limit, Reel limit, repeated wording, unusual pattern.

Not in it: any AI model, on-screen text reading, speech, or the new insights page. Do not advertise AI or an accuracy figure.

## The exact build

| | |
|---|---|
| Source ID | `1.9.2/rules/capture-2/3a4d5be1f091` |
| ZIP | `doomscroll-1.9.2.zip`, 154,182 bytes |
| SHA-256 | `e98a21157f155ce0a552300da2993796ca955c69695534a92e4aad43171b2c9d` |
| Classifier | word list 24 |
| Permissions | `storage`, `alarms`; `notifications` only if chosen; `https://www.instagram.com/*`. Unchanged from 1.9.2 |
| Network requests | None. The package check refuses source that makes one |

Rebuild with `npm ci && npm run package`, then `npm run package:verify`.

## Checks on this build

All on one Apple M5 Mac with made-up pages.

| Check | Result |
|---|---|
| Unit tests | 1,796 of 1,796. Two slow simulation tests in `detector-calibration.test.js` can fail on a busy computer; they pass in quiet runs |
| Browser tests on the packaged ZIP | 35 passed, 3 skipped (they need an experimental build), including the accessibility scan |
| The same on Chrome 116.0.5845.96, the oldest supported | 33 passed, 3 skipped, on the build just before the last change to the test builds; the 2 accessibility scans were not run there |
| Types, lint, private-data scan | Pass |
| Two independent builds are identical | Pass |
| Spreadsheet formulas in exports, hostile page text, forged messages, minimal mode on disk, old database versions | Covered by the unit tests above |
| Automatic accessibility scan (axe) | No problems in the first page, reminder setup, Settings (Advanced open) and popup. It runs only with `DOOMSCROLL_AXE` set, so GitHub does not run it |
| 50,000 saved views | Full history reports 0.32 s, sessions 0.02 s |
| GitHub checks | See the pull request to `main` |

**Not done:** a review by someone other than the author, a real screen reader, an ordinary 8 GB laptop, other operating systems.

## Blockers

1. **Live test.** Follow the steps below on this exact build.
2. **The 1-minute reminder** did not appear in the owner's own test on an earlier build. Two faults that could lose a reminder are now fixed, but neither matches that session, so it is [not explained for certain](reminder-visibility.md). The reminder did appear on the real page [for a visitor](#first-check-on-real-instagram-without-an-account); it still has to be seen while signed in.
3. **Hosted privacy policy is out of date.** The public page is the version of 24 November 2026. It has to match before release; it follows `main`.
4. **Owner decisions** below.

### Live test, 30 Reels

Use a separate Chrome profile so old records cannot mix in. Follow the [full protocol](live-session-protocol.md) for details. Write down only counts.

- [ ] Settings says tracking is off. Scroll two Reels: nothing is counted. Press **Start tracking**.
- [ ] Settings → **Advanced** shows the source ID above.
- [ ] Scroll 30 Reels, counting by hand. Include quick swipes, one long watch, one repeat, a tab switch and a visit to a profile. Compare with the popup.
- [ ] With only the time limit on: the reminder at 1 minute appears; snooze and dismiss work.
- [ ] With only the Reel limit on: the reminder at 10 Reels appears once. With both on, the time reminder waits at least a minute after the Reel one.
- [ ] Desktop reminders with permission refused: a clear message, nothing lost.
- [ ] Pause: the count stays fixed.
- [ ] Export and delete work.

Thirty Reels check that it works. They do not measure accuracy.

### First check on real Instagram, without an account

23 December 2026, build `3a4d5be1f091`, at the owner's request. A script opened instagram.com/reels as a visitor in a separate browser and moved with the arrow keys at a normal pace. Nobody was signed in, nothing was bypassed, and only counts were kept. Instagram stops visitors after a few Reels, so the run went back and forth between three.

| Check | Result |
|---|---|
| Views by the address bar / saved / in the popup | 30 / 30 / 30, none missing, none extra, all with the real Reel ID |
| 1-minute reminder | **Appeared after 64 s**, once. Snooze worked |
| Caption complete, creator found | 30 of 30, 30 of 30 |
| Sound name | None: the visitor page does not show it. The owner's signed-in session had it on 24 of 61 |
| Watched time | 120 s of a 125 s run |

**This is not the full live test.** Only three different Reels were seen, the signed-in page can be laid out differently, and a script does not scroll like a person. Still open: 30 different Reels while signed in, the Reel limit, pause, export and delete on Instagram.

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

1. **The public version.** The store version is older than all the fixes here. Keep it, pause it, or update it. Unlisting does not remove it from computers that have it.
2. **Instagram's terms.** They restrict automated collection without permission. Whether reading your own page locally counts needs a qualified person. The official page could not be read by a script on 23 December 2026, so this was not rechecked.
3. **Version number and release date.**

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

- Every reminder and the experimental parts are switches, so a faulty one can be turned off in Settings.
- Chrome does not install a lower version. To go back, publish the older code under a **higher** version number. It must still open the current database, so never lower the database version.
- Pause the listing while a fix is prepared if counting, deletion or privacy is affected.

## Known limits to state openly

- Labels come from captions and hashtags and are often unknown. Real accuracy has never been measured.
- Hindi and Hinglish topics are recognised by common words only; tones hardly at all.
- Personalized reminders can be wrong. In simulations up to 4.8% of sessions without a real change still got one, above the 3.5% limit set beforehand. They are off until chosen.
- Instagram can change its page and stop the counting until an update.
