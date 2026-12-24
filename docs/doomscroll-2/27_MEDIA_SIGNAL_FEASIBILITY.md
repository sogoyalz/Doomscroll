# Subtitles, accessibility text, OCR, speech recognition and visual classification

**Decision:** none of these is implemented. Some could be done responsibly only under conditions
the project does not currently meet. Where a technique cannot be supported responsibly, the
limitation is documented here instead of worked around.

| Signal | How it could be read | Permissions | Platform terms and controls | Consent | CPU / memory | Local only? | Retention | Privacy cost | Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Instagram captions on the video (subtitle track) | Only if exposed as a DOM text track | None beyond the existing host access | Reading visible page text is what the extension already does; fetching hidden tracks or private endpoints is not | Already covered by the existing disclosure if visible | Negligible | Yes | Same as captions | Low | **Possible later**, if a visible text track exists. Needs live DOM inspection (16) first. Do not call private APIs |
| Accessibility text (`alt`, `aria-label`) | Visible DOM attributes | None extra | Public page content | Would need a listing and privacy update | Negligible | Yes | Same as captions | Low–medium (may describe people) | **Possible**, behind a disclosure update. Often absent or generic on video |
| OCR of video frames | Capturing frames from the `<video>` element or the tab | Cross-origin media taints the canvas; reading pixels would need tab capture (`tabCapture`/`desktopCapture`) | Capturing the feed sidesteps cross-origin protection and likely conflicts with Instagram's terms | Explicit, per-session | High (an OCR model in the worker) | Possible | Would need frame and text discard rules | High: frames contain faces and other people's content | **Not supported.** Requires capturing screen content. The tainted-canvas protection must not be circumvented |
| Speech recognition (ASR) | Capturing the tab's audio | `tabCapture` | Same as OCR | Explicit, per-session, visible indicator | High (a speech model) | Possible with a local model | Audio must never be stored | High: other people's voices | **Not supported.** Silent audio capture is ruled out, and visible capture of a social feed is disproportionate to the goal |
| Visual classification | Frames, as OCR | As OCR | As OCR | As OCR | High | Possible | As OCR | High, and close to inferring traits of people shown | **Not supported** |

## Why

- Each pixel or audio approach needs either a capture permission that shows a "sharing this tab"
  indicator for the whole session, or a way around cross-origin media protection. The first is
  disproportionate. The second is not acceptable.
- The extension's promise is that it reads the text the person can see, on one site, and keeps it
  on the device. Pixels and audio would break the store listing's "no tabs API" statement and the
  privacy policy.
- The cheap options are subtitle tracks and accessibility text, and both depend on markup nobody
  has observed yet. The next step is a live DOM check, written into 16 as an observation-only
  step. No code reads them.
