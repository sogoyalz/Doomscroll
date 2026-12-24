# Live validation protocol

**Not yet run on this tree. No live Instagram results are claimed.** Run by the owner on their
own account with normal manual scrolling only: no automation, no scripted scrolling, no other
people's accounts. Record what is observed, not what is expected.

For each step record PASS / FAIL / NOT RUN, the time, Chrome version, OS and its notification or
Focus settings. Never copy other people's captions, handles or Reel links into the record; write
"matched" / "did not match" and a short reason in your own words.

## 0. Preparation
1. `npm ci && npm run package`; check `shasum -a 256 -c doomscroll-1.6.0.zip.sha256`.
2. New Chrome profile. Unzip the package; chrome://extensions → Developer mode → Load unpacked.
3. Confirm no permission is requested at install beyond storage, alarms and instagram.com.

In Settings, the lines this protocol calls "Reminder status" are under **Reminders → Full status**. While the **Choose your reminders** card is open it stands in
for the reminder controls and status; answer it to see them.

## 1. Clean install and settings
4. Settings opens once. Expected: "Tracking has started", reminders off until chosen, and a
   **Choose your reminders** card.
5. Click **Not now**, reload Settings. Expected: card hidden, Reminder status says all three types are
   off, settings unchanged.
6. Click **Walk me through choosing reminders**: the card starts from current settings (all three off).

## 2. Time reminder setup and test
7. In the card choose **Remind me in a session after 5 minutes**, channel **On the Instagram
   page**, click **Preview a reminder** with no Instagram tab open → "No open Instagram page answered".
8. Open instagram.com/reels in another tab; preview again → sample card on that tab; Reminder
   status "Last test" says it was shown; the session view shows no new views.
9. **Save my reminders** → 5-minute limit set; personalized reminders still off.

## 3. Pattern reminder setup (needs history)
10. Turn personalized reminders on in the card ("After 5 similar Reels", **Hold back full-screen
    prompts**). Reminder status says it is waiting for history (7 active days). Repeat 30–33 after
    a week.

## 4. Normal and rapid scrolling
11. ~40 Reels at a normal pace (≥ 2 s each): popup count rises by about 40.
12. 20 Reels rapidly (< 1 s each): note how many counted and whether capture health in Settings
    reports missing identities.
13. After 5 active minutes the in-feed time dialog appears. **Snooze** → "Last time reminder:
    snoozed". Next time **Keep scrolling** → "dismissed". A third left untouched settles to
    "expired, no response" within 30 minutes or after a worker restart.

## 5. Per-Reel diagnostics
14. Settings → Sessions: expand today's session, hover 20 strip segments, record the diagnosis
    (classified with sources; no text recorded — "cannot be told apart" absent vs unread; caption
    cut off; emoji only; language not supported; uncertain; model failure in the experimental build).
15. For each, write whether the label matched what the Reel was about.

## 6. Content conditions (as encountered; do not seek sensitive content)
16. Repeated content (same audio or topic several times running).
17. No caption; no hashtags.
18. Caption cut off at "… more".
19. English, Devanagari Hindi, romanised Hindi, and an uncovered script (expect "language not
    supported", not a label).
20. On-screen text (1.5): with **Show capture diagnostics** on, the HUD row reads
    `on-screen text: image-description`, `subtitles` or `—`. Record how many of 50 Reels show a
    source. In DevTools, confirm no request is made for a `.vtt` or subtitle file that the player
    did not already load. Do not copy the text.

## 7. Errors, idle, tabs and the worker
21. Stop interacting for > 90 s while a Reel plays: active time stops growing.
22. Close the Instagram tab while a card is showing: within 30 minutes (or on reopening Settings
    after a worker restart) the status reads "expired, no response", never "shown" for ever.
23. Navigate from Reels to the home feed with a card showing → "cancelled, left the feed".
24. Pause tracking in the popup with a card showing → card disappears, "cancelled, tracking paused".
25. chrome://extensions → service worker → **Stop**, keep scrolling: views keep recording, no
    duplicates (export count = popup count).
26. Reload the extension with a card showing: afterwards the status is settled, not "requested".

## 8. Desktop channel
27. Channel **As desktop notifications**, allow the permission, **Test desktop notification**:
    status says Chrome accepted it and the system may still hide it. Record whether a banner appeared.
28. Disable Chrome notifications in the OS or enable Focus/Do Not Disturb; test again. Status must
    still say "accepted", never "shown"; record that no banner appeared.
29. Revoke the permission in chrome://extensions and let the time reminder trigger: it appears on
    the page once, and the status says it was shown there because desktop notifications were not allowed.

## 9. Pattern reminder (after a week)
30. Reminder status says personalized reminders are ready.
31. Scroll normally. If a card appears, record the category, whether it matched recent Reels,
    roughly how many reels after the run began, and whether the run had already ended (22, finding 4).
32. Do not try to trigger it by seeking sad or angry content.
33. Record the Reminder status lines after each reminder.

## 10. Reporting misclassifications (local and voluntary)
34. Settings → Sessions → a Reel's review card. The prediction stays hidden until saved. Choose the
    correct topic and tone (or "Other") and save.
35. **Export reels** writes a CSV with your review columns. `node scripts/coverage-report.mjs
    doomscroll-reels.csv` separates extraction gaps from classification errors locally. Nothing is
    uploaded. If you choose to share the file, remove captions and handles first, or use minimal mode.

## 11. Deletion and minimal mode
36. Minimal mode on, scroll 10 Reels, export: no caption, hashtags, audio, handle or
    `analysisScript` in those rows.
37. **Delete history**: popup and Settings show zero, Reminder status cleared, any card still on a
    tab reports nothing afterwards, export empty. Settings (including the reminder choice) are kept.

## 12. Added in 1.5
38. Popup → **Pause for 1 hour**: the popup says "Paused until …" and Reminder status shows the
    pause. Let a time reminder fall due while paused: nothing appears. **Resume reminders now**:
    it appears on the next scrolled Reel.
39. Two Instagram tabs open, **Test reminder on the Instagram page**: dismiss the sample in one tab;
    it disappears from the other. Reminder status shows one "dismissed".
40. With a test sample showing, let a real reminder appear on that tab: Reminder status shows the
    test as "cancelled, superseded".
41. Review a Reel with a wrong label, save: its strip cell now says "(your label)", and the export
    row's `effectiveCategory` is yours.
42. Hindi and Hinglish: record five romanised Hindi captions with spelling variants (for example
    "udas", "pyaar"/"pyar") and whether each was labelled correctly.
43. After at least 100 reviews: `node scripts/selective-accuracy.mjs doomscroll-reels.csv`. Record
    accuracy when answered, coverage and the calibration error, with the sample size.

## 13. Version 1.6.0

44. On upgrade with a timer and personalized reminders enabled, verify both survive and repetition starts off. On a fresh install enable only repetition in standard mode.
45. Compare completed views, sustained count, focused time and coverage in the popup and session details. Check sparse or missing text. Record any identity swaps and unexplained duplicates. Independently count at least 50 qualifying views per participant.
46. If a natural sequence of five distinct Reels with meaningful similar wording occurs within six views in two minutes in the same tab, record whether one gentle card appeared after a view ended. Check the newest view matched. Record generic, hashtag-only, replay, templated and unrelated sequences separately. Never seek sensitive material. Mark an unobserved scenario NOT RUN.
47. Confirm no repetition escalation. Try a pause, document reload, second tab, break, disabling repetition, minimal collection and deletion. Old evidence must not trigger a card. Check for missing or repeated delivery after worker restart.
48. Enable a timer as well. Record actual times and whether a due timer waits during a different reminder's ten-minute cooldown. Test snooze. Compare desktop API acceptance with OS visibility and page fallback when denied.
49. Check an English, Hindi and Hinglish sample when available. Compare caption, subtitle and image-description availability against extraction and classification separately. Mark ambiguous text and corrections. Check screen-reader announcements, keyboard dismissal and focus.
50. Verify the intervention CSV mechanism, no statistical metrics for repetition, local deletion and the absence of raw fields on new minimal rows. Keep exports local.

Record results in [the beta template](../beta-results-template.md) with candidate hash and aggregate counts only.
