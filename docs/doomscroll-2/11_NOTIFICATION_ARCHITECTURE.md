# Notification architecture

## Two independent reminder types

| Type                   | Trigger                                                                         | Needs history?                          |
| ---------------------- | ------------------------------------------------------------------------------- | --------------------------------------- |
| Time                   | Active Reel time ≥ chosen limit (5 s samples, snooze 5 min)                     | No — works from the first session       |
| Personalized (pattern) | Detector finds the session's mix significantly differs from the user's baseline | Yes — 7 active days and 20 tone samples |

Neither depends on the other; time reminders do not read content at all.

## Channels

- **Page (default):** pattern "notify" shows a non-blocking corner card (`src/content/notice.ts`,
  `role=status`, Dismiss + "Take a break", 30 s timeout, no outcome recorded on timeout). Overlay and
  block rungs are unchanged. Time reminder uses the existing in-feed dialog.
- **Desktop (opt-in):** "Show reminders: As desktop notifications". The optional `notifications`
  permission is requested only when this is chosen. If Chrome refuses, the failure is recorded and
  the page is used instead.

Rendering requires the tab to be focused with a reel in view; otherwise the worker records
`tab-not-ready` and retries under the existing retry throttle.

## Delivery states (`src/shared/notification-health.ts`)

`eligible`/`suppressed` (decision, with reason) → `api-accepted` (desktop: Chrome took it; the OS
may still hide it) | `rendered` (page confirmed it is showing) → `interacted` | `failed`
(permission-required, blocked, api-failed, tab-not-ready, tab-unreachable, no-instagram-tab).
`requested` and `expired` are defined in the schema but not yet written: the request and its
outcome happen in one step, and a card that times out leaves its log row `pending`. Records hold enums
and timestamps only; identical decisions within 60 s are not rewritten.

## Idempotency

Unchanged guarantees: once per level per session, persisted cooldowns (notify 10 min, overlay
20 min), a reminder id per time budget, action validation before `interacted` is recorded.

## Test reminder

"Test reminder on the Instagram page" writes a short-lived request (`doomscroll:testNotice`,
valid 10 s) to extension storage; open Instagram pages show a sample and record `rendered` with
kind `test`. It writes no view, intervention row, cooldown or detector input, and uses no tab API
(the listing states the extension does not query tabs). A browser test verifies all of this.
