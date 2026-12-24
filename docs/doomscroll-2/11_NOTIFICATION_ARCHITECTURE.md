# Notification architecture

## Two independent reminder types

| Type                   | Trigger                                                                         | Needs history?                          |
| ---------------------- | ------------------------------------------------------------------------------- | --------------------------------------- |
| Time                   | Active Reel time ≥ chosen limit (5 s samples, snooze 5 min)                     | No — works from the first session       |
| Personalized (pattern) | Detector finds the session's mix significantly differs from the user's baseline | Yes — 7 active days and 20 tone samples |

Neither depends on the other; time reminders do not read content at all.

## Channels

- **Page (default):** pattern "notify" shows a non-blocking corner card (`src/content/notice.ts`,
  `role=status`, Dismiss + "Take a break", 30 s timeout recorded as `expired`). Overlay and
  block rungs are unchanged. Time reminder uses the existing in-feed dialog.
- **Desktop (opt-in):** "Show reminders: As desktop notifications". The optional `notifications`
  permission is requested only when this is chosen. If Chrome refuses, the failure is recorded and
  the page is used instead.

Rendering requires the tab to be focused with a reel in view; otherwise the worker records
`tab-not-ready` and retries under the existing retry throttle.

## Delivery states

Superseded by [21_NOTIFICATION_LIFECYCLE.md](21_NOTIFICATION_LIFECYCLE.md). Every state is now
written, including `requested` and `expired`, and every reminder ends in exactly one terminal
state. The earlier note in this section said a timed-out card left its row `pending`, which is no
longer true.

## Idempotency

Unchanged guarantees: once per level per session, persisted cooldowns (notify 10 min, overlay
20 min), a reminder id per time budget, action validation before `interacted` is recorded.

## Test reminder

"Test reminder on the Instagram page" writes a short-lived request (`doomscroll:testNotice`,
valid 10 s) to extension storage; open Instagram pages show a sample and record `rendered` with
kind `test`. It writes no view, intervention row, cooldown or detector input, and uses no tab API
(the listing states the extension does not query tabs). A browser test verifies all of this.
