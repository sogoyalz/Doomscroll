# Live validation protocol (to be run by the owner; not yet run on this tree)

No live Instagram results are claimed. Use a personal account, normal manual scrolling only.

1. Build `npm run package`; load `doomscroll-1.3.0.zip` unpacked in a fresh Chrome profile.
2. Settings: tracking on, standard mode, "Remind me after 5 minutes", channel "On the Instagram page".
3. Open instagram.com/reels, scroll manually for ~40 reels.
4. Record: Settings → "What Doomscroll could understand" counts; for 20 reels, open the session
   strip and note status and explanation vs. what the reel was actually about (human judgement,
   written by the owner).
5. Time reminder: confirm the in-feed dialog appears at 5 min; Reminder status shows "Shown on the page".
6. Click "Test reminder on the Instagram page" with Instagram open in another tab; confirm the card.
7. Repeat 5 with channel "As desktop notifications": with permission granted and OS notifications
   on, then with OS notifications for Chrome turned off — Reminder status must say
   "Accepted by Chrome (the system may still hide it)", not "shown".
8. Personalized reminders cannot be live-tested until 7 active days exist; use the simulator and
   the packaged e2e for now.
9. Minimal mode: switch, scroll 10 reels, export CSV, confirm no caption text and no
   `analysisScript` values for those rows.

Record results in docs/beta-results-template.md format. Do not record other people's content.
