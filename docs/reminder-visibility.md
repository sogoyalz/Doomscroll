# The 1-minute reminder that did not appear

In the owner's first live test (rules build `de228e3c8312`) a 1-minute reminder was expected and did not appear. This is what was tried on 23 December 2026. Each run waited a real minute on made-up pages in Chromium; none used Instagram.

| Situation | Test build `de228e3c8312` | Newer build `dbd7f2f49221` |
|---|---|---|
| Limit set in Settings, normal scrolling | Appeared, 62–67 s | Appeared, 63–74 s |
| Quick swipes | Appeared | Appeared |
| Instagram already open when the limit was set | Appeared | Appeared |
| Diagnostic panel on | Appeared | Appeared, 63 s (run on `9c0ceb45526c`, the build with the changes below) |
| Limit chosen in the setup box and saved | 1 minute was not offered; the smallest was 5 | Appeared |
| Limit chosen in the setup box, **Save not pressed** | **No reminder** | **No reminder**; the box says "Not saved yet" |
| Visit to a profile, or switching tabs | Not run | Appeared |

**Likely cause:** the time was picked in the setup box and not saved, or could only be set to 5 minutes there. This is the only situation that reproduced a missing reminder. It is not confirmed.

By design, a reminder also does not appear when Instagram is not the window in use, after 90 seconds without moving the pointer, typing or scrolling, or a second time in one session.

## Found on the way

Small reminder cards opened behind the diagnostic panel, which covers the same corner. The panel is now below every reminder and warning. The full-screen time and Reel-limit reminders share its old layer, so this does not explain the missing one.

Unsaved choices in the setup box now have a marked background.
