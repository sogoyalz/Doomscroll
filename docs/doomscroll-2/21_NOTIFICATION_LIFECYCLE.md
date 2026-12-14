# Notification lifecycle

Status: **implemented and tested in automation and in packaged Chromium. Not validated on live
Instagram.** "Rendered" means the content script confirmed it inserted the card. It does not mean
a person saw it. "API accepted" means Chrome took a desktop notification. It does not mean the
operating system displayed it.

## States

Decisions (`decisions.<kind>`): `eligible` or `suppressed` with a reason (disabled, no level
earned, already fired this session, cooling down, on a break). Identical decisions within 60 s
are not rewritten.

Deliveries (`deliveries.<kind>`, one record per kind: `time`, `pattern`, `test`, each keyed by
the reminder's id in `ref`):

| State          | Terminal | Meaning                                                                      |
| -------------- | -------- | ---------------------------------------------------------------------------- |
| `requested`    | no       | Written before delivery starts                                               |
| `api-accepted` | no       | Chrome accepted a desktop notification; the OS may still hide it              |
| `rendered`     | no       | The page confirmed the card or dialog is on screen                            |
| `dismissed`    | yes      | The person closed it, chose "keep scrolling", or clicked through to Settings |
| `snoozed`      | yes      | Time reminder snoozed                                                         |
| `break-taken`  | yes      | The person accepted a break                                                   |
| `expired`      | yes      | Timed out (card 30 s, test 60 s), closed by the system, or no response in 30 min |
| `cancelled`    | yes      | Withdrawn: tracking paused, left the feed, reminders switched off, superseded |
| `failed`       | yes      | Permission required, blocked, API failed, tab not ready or unreachable, no Instagram tab, another reminder showing, interrupted |

The intervention log row of a pattern reminder carries the same `deliveryState` and
`deliveryReason`, and the CSV export includes them.

## Transition rules (`mayAdvance`)

- A record never repeats a state and never moves backwards. Terminal states are final, with three
  exceptions:
  - A real answer replaces an inferred expiry.
  - A failed attempt may be retried, starting again at `requested`.
  - A test that one tab showed outranks another tab's refusal.
- A report about a different reminder replaces the record. The exception is a late ending for an
  older reminder while a newer one is still open, which is ignored.
- Duplicate acknowledgements, late timeouts and answers after cancellation are therefore no-ops.

## How every reminder ends

| Situation                                   | Recorded as                              | Where                                   |
| ------------------------------------------- | ---------------------------------------- | --------------------------------------- |
| Card times out                              | `expired` / `timed-out`                  | content `onTimeout` → `REMINDER_ENDED`  |
| Dismiss / keep scrolling / take a break     | `dismissed` / `break-taken`              | content → worker                        |
| Time dialog snooze                          | `snoozed`                                | `TIME_RESPONSE`                         |
| Navigation away from Reels                  | `cancelled` / `left-feed`                | content `stopObserving`                 |
| Tracking paused                             | `cancelled` / `tracking-paused`          | content `stopObserving`                 |
| That reminder type switched off             | `cancelled` / `reminders-off`            | content settings listener               |
| Stronger rung or time dialog replaces card  | `cancelled` / `superseded`               | content                                 |
| Tab closed or crashed with a card up        | `expired` / `no-response` after 30 min   | worker settle pass                      |
| Worker stopped mid-delivery                 | `failed` / `interrupted` after 2 min     | worker settle pass (startup, log read)  |
| Desktop closed by the person                | `dismissed`                              | `notifications.onClosed` (byUser)       |
| Desktop closed by the system                | `expired` / `closed-by-system`           | `notifications.onClosed`                |
| Desktop clicked                             | `dismissed` / `opened-dashboard`         | `notifications.onClicked`               |
| History deleted                             | nothing; records are cleared with it     | `CLEAR_DATA`                            |
| Extension reloaded                          | as worker stopped or tab closed above    | settle pass                             |

The settle pass runs at worker start and before the log is read. Both runs, and the desktop
handlers, go through the same serial queue as other history writes.

## No duplicates

- A desktop notification that Chrome accepted is never also shown on the page.
- If Chrome refuses, the page card is shown instead, once. The record says
  `rendered` with the desktop refusal as its reason.
- A failed page delivery does not consume the once-per-session allowance. It is retried at most
  every 60 s, and only while the detection still holds on a later reel. A retry reuses the
  session's one gentle row and records the evidence it was shown for (fixed this round: it used to
  keep the first attempt's category).
- A tab refuses a reminder while another is on screen (`another-reminder`), and refuses when it
  is not focused (`tab-not-ready`).

## The test notice

The test writes `doomscroll:testNotice` (valid 10 s), and open Instagram tabs show a sample. It
writes only `deliveries.test`: no view, no intervention row, no cooldown, no detector or baseline
input, and nothing in the research exports. These are verified in unit tests and a packaged-browser
test. With several tabs open, a tab that shows it outranks a tab that refused it.

Since 1.5 (R-8 closed):
- A real reminder or time dialog replacing a test sample records it as `cancelled` /
  `superseded`.
- A sample answered or timed out in one tab is taken down in the other tabs through
  `doomscroll:testNoticeEnded`, without a second record.
- A break started in one tab withdraws an open pattern reminder in another as `cancelled` /
  `superseded`.
- A pause set from the popup holds both kinds of reminder. A held pattern decision is logged as
  `paused`, and a due time reminder is delivered on the first sample after the pause ends.

Known gaps:
- Only Chrome's `onClosed` distinguishes a person's close from a system close. Focus or Do Not
  Disturb modes may suppress a notification without any event.

## Evidence

- Unit tests:
  - `tests/notification-health.test.js`: transition rules, labels, settle.
  - `tests/background-intervene.test.js`: "every reminder reaches one terminal state", retry evidence.
  - `tests/time-reminder-worker.test.js`.
  - `tests/content-intervene.test.js`: "a reminder on screen always ends in a reported state".
  - `tests/background-router.test.js`: `REMINDER_ENDED` validation, desktop close and click.
- Packaged Chromium:
  - "a gentle reminder card on the page is recorded as rendered, then withdrawn when tracking is
    paused".
  - The page and desktop test reminders.
  - The reminder-setup flow.
- Mutation checks:
  - L1–L9 (lifecycle) are all caught. One test was added after L8 was first missed.
  - M1–M6 (this round) are all caught after a weak emoji-only test was fixed.

Not verified: real OS notification display, Focus modes, and behaviour on a live Instagram feed.
Those steps are in 16_LIVE_VALIDATION_PROTOCOL.md.
