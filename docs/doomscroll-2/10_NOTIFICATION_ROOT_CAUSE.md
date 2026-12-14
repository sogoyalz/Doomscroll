# Notification root cause

Four independent causes, each sufficient to produce "no reminder":

1. **Off by default.** `interventionEnabled: false`, `timeReminderMinutes: 0`. Unchanged on purpose:
   reminders are opt-in. The dashboard now says so ("Personalized reminders need more viewing
   history: …", "Your time-based reminders are ready: …").
2. **Desktop-only gentle rung.** The pattern "notify" level was sent only through
   `chrome.notifications`; the content script answered `shown: false`. Without the optional
   permission, or with the OS hiding Chrome's banners (macOS routes extension notifications
   through the system notification centre, see Chrome docs below), nothing appeared, and the worker
   retried every 60 s with no record of why.
3. **Run-length gate.** The ladder required 5 consecutive matching reels. Simulation (seed 9001):
   a sudden shift was _detected_ in 94.5% of sessions but reached a run of 5 in 3.6%.
4. **Acceptance ≠ seen.** For the time reminder, Chrome accepting a desktop notification suppressed
   the in-page dialog, even if the OS never showed it.

Sources: [chrome.notifications API](https://developer.chrome.com/docs/extensions/reference/api/notifications),
[native notifications on macOS](https://developer.chrome.com/blog/native-mac-os-notifications).
