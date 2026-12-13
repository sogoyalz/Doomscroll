# Manual Instagram test protocol — 1.3.0 candidate

**Status: not run.** Nothing in this repository has been validated on live Instagram. This protocol is how that changes. It supersedes `docs/live-session-protocol.md` for 1.3.0, which still names constants that no longer exist. It keeps that document's approach and the pass criteria of `docs/beta-acceptance.md`.

**Who:** you, on your own account, in your normal feed.

**Time:** about 2 hours over two days (Day 1: sections 0–8; Day 2: sections 9–11).

## Ground rules (privacy)

- Write down **no captions, creator handles, reel IDs, message content or screenshots of the feed**. Records contain counts, pass/fail and short neutral notes only ("caption cut off", not the caption).
- Do not seek out upsetting content to trigger anything. Scroll your normal feed.
- Exports and storage dumps you open during testing stay on your machine. Delete them afterwards, and never commit them (`scripts/check-sensitive.mjs` and CI will reject them).
- If any check shows text where the protocol says there must be none (sections 6–7), stop. That is a release blocker; note the section and nothing else.

## 0. Prepare

1. **Verify the candidate.** Run `shasum -a 256 doomscroll-1.3.0.zip`. It must equal the SHA-256 published in the pull request. Record it.
2. **Use two Chrome profiles:**
   - **Clean:** a new profile, never had Doomscroll.
   - **Upgrade:** your existing profile, with version 1.1.2 and its history.
3. **Note:** Chrome version, OS, and Instagram UI language.
4. **Before installing**, in the Upgrade profile: open the extension's Settings → **Export reels**, and keep the file locally as a backup (do not share it).

## 1. Install and upgrade

**Clean profile.** Unzip and load the unpacked folder at `chrome://extensions` (Developer mode → Load unpacked). Check:

| # | Check | Pass |
|---|---|---|
| 1.1 | Version shows 1.3.0. Permissions: storage, alarms, instagram.com only | Exact |
| 1.2 | Settings opens on install with the welcome panel | Yes |
| 1.3 | "Your data" states 30 days; the "Keep reel history" dropdown shows 30 days | Both 30 |
| 1.4 | Popup opens. Pattern detection shows 0/7 days | Yes |

**Upgrade profile.** Replace the files in the folder Chrome loads the extension from, then press **Reload** on the extension card. Do **not** use Remove, which deletes history. Check:

| # | Check | Pass |
|---|---|---|
| 1.5 | Version 1.3.0; previous history still visible in Sessions | Yes |
| 1.6 | Retention shows **90 days** (kept from ≤1.1.2) and the "Your data" text says 90 | Both 90 |
| 1.7 | Immediately after reloading, open Reels and scroll 10 reels while history is re-labelled in the background | All 10 recorded (popup count +10 within a minute). Nothing freezes |
| 1.8 | Service-worker console (Inspect views → service worker) shows no errors after 5 minutes | Clean |

## 2. Capture and identity (P0)

Turn on **Show the diagnostic panel on Instagram**. Note the popup's count for today and the panel's `saved` count. On `instagram.com/reels/`:

| # | Action | Pass |
|---|---|---|
| 2.1 | Scroll **50 reels** at your normal pace, counting each one you stay on for at least ~1 second (a tally on paper) | `saved` increase and popup increase match each other and are within ±5% of your tally (≥ 95% reconciled). Explain every mismatch |
| 2.2 | Flick past 5 reels very fast | Not counted (each < 250 ms) |
| 2.3 | Watch the panel for repeated identities: the same reel id twice in a row while the video changed | Zero |
| 2.4 | Panel never shows `bridge: no-fiber`, and does not show `fallback` on most rows | Correct |
| 2.5 | Scroll back up 3 reels | Export: those 3 reel IDs appear twice (repeat encounters), not as new IDs |

## 3. Timing

| # | Action | Pass |
|---|---|---|
| 3.1 | Let one reel loop for 3 minutes without touching anything, then scroll | That view is at most ~90 s in the export (idle cap) |
| 3.2 | Switch to another window for 1 minute, return | No time banked while away |
| 3.3 | Switch tabs for 3+ minutes, return | Previous view finalised; no inflated duration |
| 3.4 | Sleep the laptop for 2 minutes, wake, keep scrolling | No negative or huge durations |
| 3.5 | Popup: "Focused viewing" ≤ wall-clock time spent; "longest session (clock time)" can be larger | Holds |

## 4. Last view before leaving (sprint-2 regression check, P0)

| # | Action | Pass |
|---|---|---|
| 4.1 | Watch a reel for ~10 s, then **close the tab** | After reopening Settings, today's count includes that reel (export: last row with ~10 s) |
| 4.2 | Watch a reel ~10 s, then **type another site in the address bar** (navigate away) | Counted |
| 4.3 | Watch a reel ~10 s, then **reload** the tab | Counted once, no duplicate after reload |
| 4.4 | Watch a reel ~10 s, then open **Direct** messages | **Not** counted. By design, the open view is discarded on private pages |

## 5. Private pages and pause (P0)

| # | Action | Pass |
|---|---|---|
| 5.1 | Spend 2 minutes in Direct, then in Accounts → Edit profile | Nothing recorded; the panel disappears |
| 5.2 | Return to Reels without reloading | Tracking resumes |
| 5.3 | Pause tracking from the popup, scroll 10 reels, resume | None of the 10 recorded |
| 5.4 | Settings → Delete history; restart Chrome | History empty after restart; nothing reappears |

## 6. Minimal collection mode (P0 privacy)

Open the service-worker console (chrome://extensions → Doomscroll → "service worker") and paste the following. It prints each backup copy as it is written, **to your own console only**:

```js
chrome.storage.onChanged.addListener((c) => {
  for (const k in c) if (k.startsWith('doomscroll:pendingView:') && c[k].newValue)
    console.log('backup copy', JSON.stringify(c[k].newValue.event));
});
```

| # | Action | Pass |
|---|---|---|
| 6.1 | Standard mode: scroll 3 reels | Backup copies appear (they include text; expected in standard mode) |
| 6.2 | Turn on **Minimal collection**, then scroll 10 reels | Every printed copy has `captionText: null`, `hashtags: []`, `audioName: null`, `authorHandle: null`, `reelShortcode: "unknown|"`, `minimized: true` |
| 6.3 | Open DevTools on the service worker → Application → IndexedDB → `doomscroll` → `reelEvents`, newest rows | No caption, hashtags, audio or handle; `reelShortcode` starts with `p:`; category present for readable reels |
| 6.4 | Scroll back to a reel seen in 6.2 | Counted as a repeat (same `p:` value) |
| 6.5 | Export reels | Rows from 6.2 contain no text columns' content |
| 6.6 | Turn minimal off again | New reels store text again (standard) |

Clear the console afterwards (right-click → Clear console).

## 7. Caption completeness

Find 10 reels whose caption shows "… more". Note only their position in the session, nothing else.

| # | Check (export) | Pass |
|---|---|---|
| 7.1 | `captionCompleteness` is `truncated` for those rows | ≥ 9/10 |
| 7.2 | `complete` for short captions with no "… more" | ≥ 9/10 |
| 7.3 | For truncated rows whose visible line was a single weak emotional word, the category is a topic or empty (unknown), not that emotion | Spot-check 3 |

## 8. Dashboard and accessibility

| # | Check | Pass |
|---|---|---|
| 8.1 | Settings and popup reachable and operable with the keyboard only (Tab / Shift-Tab / Space / Enter); focus ring always visible | Yes |
| 8.2 | macOS VoiceOver (Cmd-F5) or NVDA: open a session row; the strip is read as "N reels in the order seen: …" with runs | Yes |
| 8.3 | Popup numbers are understandable without hovering: reels shown, watched 3s+, longest session | Yes / note confusion |

## 9. Day 2: detector log (after 7+ active days, otherwise record "baseline not ready")

| # | Check | Pass |
|---|---|---|
| 9.1 | Settings → Detection log has rows. The reasons are mostly "not enough history", "not dominant" or "could be chance" | Plausible |
| 9.2 | Export the detection log: the `clustering` column is filled for tested rows once you have ~40+ readable reels of earlier history | Present |
| 9.3 | Count rows with outcome detected in normal scrolling over the past week | Record the number. Every one you judge "not a real loop" is a false alarm; keep the tally for blocker 3 |

## 10. Interruptions (only after reviewing a week of logs)

Follow "Checking the interruptions, separately" in `docs/live-session-protocol.md`, with these 1.3.0 notes:

- The streak thresholds are not in the Settings page. Lower them from the service-worker console (defaults 5 / 10 / 20), and restore them afterwards:
  ```js
  const k = 'doomscroll:settings', s = (await chrome.storage.local.get(k))[k] ?? {};
  await chrome.storage.local.set({ [k]: { ...s, interventionLevels: { ...(s.interventionLevels ?? {}), notifyAfterStreak: 2, overlayAfterStreak: 3, blockAfterStreak: 4 } } });
  // restore: same, with 5 / 10 / 20
  ```
- P0: the block level's dismiss button becomes available after its countdown, every time.
- P0: "Take a break" leaves the feed even if the extension was just reloaded.
- Closing the tab while a prompt is up leaves that row at "no answer".

## 11. Record the result

Copy this into `docs/validation/results/YYYY-MM-DD.md` (counts only), and commit it only after re-reading it for private content:

```
Candidate SHA-256:            Commit:            Chrome:            OS:          UI language:
Profiles: clean / upgrade from 1.1.2
| Section | Checks passed / run | Failures (neutral description) |
| 1 Install/upgrade | | |
| 2 Capture/identity | | tally N=__, saved=__, popup=__ |
| 3 Timing | | |
| 4 Last view (P0) | | |
| 5 Private/pause (P0) | | |
| 6 Minimal mode (P0) | | |
| 7 Completeness | | truncated __/10, complete __/10 |
| 8 Accessibility | | |
| 9 Detector log | | days=__, detections=__, judged false=__ |
| 10 Interruptions | | |
Extraction health (Settings): creator __%, reel ID __%, text __%, audio channel: __
Decision: PASS / FAIL (list failing P0 checks)
```

**Pass rule:** every P0 check passes, and section 2 reconciles ≥ 95%. Any unexplained privacy violation, identity swap, lost last view or undismissable prompt fails the run, whatever the other results. Fix, then re-run the affected section. Do not write "passed" anywhere until this record exists.
