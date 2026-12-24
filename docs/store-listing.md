# Chrome Web Store submission

Everything the listing form asks for, written out. Copy from here rather than
improvising in the form — the permission justifications in particular are
reviewed against what the manifest actually declares, and a mismatch is the
most common cause of rejection.

## Single purpose

> Doomscroll shows the user which Instagram Reels they watched, for how long and
> what those Reels were about, and, when they ask for it, reminds them about
> their own time or Reel limit, or when recent Reels repeat similar wording.

Since 1 August 2026 everything saved must be strictly necessary for this
purpose, so it names the content labels: they are why captions, tags, sound names
and creators are kept.

Reviewers reject listings whose stated purpose is broader than the code. This
one is narrow and matches: one site, one behaviour, no secondary features.

## Permission justifications

Each must match `manifest.json` exactly. Copy verbatim into the form.

| Permission                  | Justification                                                                                                                                                                                                                                                                                                      |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `storage`                   | Saves the user's settings and their local viewing history. No data leaves the device.                                                                                                                                                                                                                              |
| `alarms`                    | Runs daily maintenance — rolling up statistics and deleting history older than your retention setting (7, 30 or 90 days). A Manifest V3 service worker is terminated when idle and cannot use `setTimeout` for scheduled work, so alarms are the only mechanism available.                                                                           |
| `notifications` (optional) | Requested only when the user chooses desktop reminders (reminders appear on the Instagram page by default). Shows local desktop reminders for independently enabled time limits, Reel limits and repeated wording. The time and Reel limits work from the first session. In versions with a notification test, the user can also request one sample from Settings. |
| `https://www.instagram.com/*` | Reads the caption, hashtags, audio name, and any on-screen text the page already exposes as text (Instagram's own image-text description or subtitles the player has loaded) of the reel currently on screen in order to categorise it. This is the only site the extension runs on, and it is excluded from `/direct/` and `/accounts/`.                                                                                                           |

**Remote code:** none. Everything executes from the packaged bundle; the
extension sends no reel data externally. The store build includes no model weights or WASM.

**Data usage disclosures.** Select the following for this build. Google asks
developers to disclose data handled on the device as well. [User Data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq)

| Dashboard field | What Doomscroll handles locally |
| --- | --- |
| Personally identifiable information | The creator's Instagram handle, including in some fallback reel identifiers. |
| Web history | The sequence of Instagram Reels viewed, identified by reel ID and timestamp. |
| User activity | Time spent on each reel, viewing sessions and responses to break reminders. |
| Website content | Reel captions, hashtags, audio attribution and page-provided on-screen text read from the page. |

Google announced on 16 December 2026 that this form changes in January, with a
four-week transition: a data category or “I do not collect any user data” must be
selected, and a policy URL is always required. Never select that box: local data
counts. [Announcement](https://developer.chrome.com/blog/cws-updates-dec-2026)

Verify the current disclosures and certifications before submitting. Data stays on the
device and is used only for the extension's stated purpose.

## Listing copy

Paste this into the form. Do not add superlatives, health claims, or a claim
that the extension is official.

**Name:** Doomscroll

The name does not include "Instagram", "Google", or "Chrome". That is
deliberate. Store names that imply the product is made by the site it runs on
are rejected.

**Short description** (132 characters maximum):

> Counts the Instagram Reels you watch and reminds you at a time or Reel limit you choose. Everything stays on your device.

**Detailed description:**

> See how many Reels you really watch, and get a reminder at a limit you choose.
>
> After you press Start tracking, Doomscroll records which Instagram Reels you watch and how long each one stays on screen. The toolbar popup shows your time and Reels for today, the week and the month.
>
> Choose a Reels time limit, a number of Reels, or both. Limits work from your first session. Set them for one session, for the whole day, or both. A session ends after about two minutes away from Reels; a daily limit adds up all of them. The timer counts active viewing. You can snooze for five minutes or ten Reels, and pause all reminders for an hour or the rest of the day. All reminders are off until you turn them on.
>
> It also guesses what each Reel was about, in 29 text-based categories (7 emotional tones and 22 topics), and shows the mix.
>
> Local rules use available captions, hashtags, audio titles and page-provided text. Standard mode stores this text, Reel identifiers, creator handles and activity locally. Minimal mode omits those text fields for new views and replaces identifiers with pseudonyms. The extension does not analyse video frames or record audio. Labels can be missing or incorrect, including in Hindi and Hinglish.
>
> In standard mode, you can enable a gentle first-session reminder when several distinct Reels share similar wording. Repeated templates can also match. This works without a historical baseline.
>
> Nothing is sent anywhere. There is no account, no server, and no analytics. Tracking is disabled on Instagram direct messages and account settings, and it does not read your login or cookies.
>
> You can pause tracking, correct a reel's label, export your history as CSV, or delete it. Choose 7, 30 or 90 local days of raw history. New installs default to 30 days. Daily summaries remain until you delete your history.
>
> The categories describe the reel's text, not your mood. A reel with no usable text signal is left uncategorised.
>
> Doomscroll is not affiliated with, endorsed by, or made by Instagram, Meta, or Google.

**Suggested category:** Lifestyle → Well-being
**Language:** English

**Privacy policy URL**, entered exactly:

`https://sogoyalz.github.io/Doomscroll/PRIVACY`

## What to do when you submit

1. Sign in to the [Developer Dashboard](https://chrome.google.com/webstore/devconsole).
   First-time publishers register and pay Google's one-time fee. Enable
   2-Step Verification on the publisher account. For a new listing, select
   **New item**. Once the candidate passes the manual release gates, build with `npm run package` and select the rules ZIP named in the [release candidate](release-candidate.md). The separate model ZIP is experimental.
   Do not upload the repository folder or `dist/` by hand.
2. Paste the single purpose, the permission justifications, and the listing
   copy from this file.
3. Under **Privacy practices**, enter the policy URL, select the four data
   categories above, and complete the limited-use certifications.
4. Attach `store-assets/dashboard-demo.png` and `store-assets/settings-demo.png`.
   Both are 1280×800. Both use synthetic demonstration data. If the form has a
   caption field, say so.
5. Attach `store-assets/doomscroll-store-icon.png` where the form asks for the store icon.
6. The privacy policy URL above was reachable on 23 November 2026. Confirm
   it still opens before submission.
7. For the beta, choose **Distribution → Private** and add consenting
   testers' Google Account email addresses under the publisher account's
   trusted tester settings. Save the draft and select **Submit for review**
   when ready. Google reviews private items too. After private publication,
   share the item link with those testers. [Distribution settings](https://developer.chrome.com/docs/webstore/cws-dashboard-distribution)
8. When the live and beta checks in the release plan pass, change visibility
   to **Public** and submit the change through the dashboard.
   After approval, every later package upload needs a higher version in both
   `manifest.json` and `package.json`.

**Reviewer test instructions** (paste into the Test instructions tab)

> In desktop Chrome, use an Instagram account with access to Reels. After installing, Settings opens: press **Start tracking**, then open or refresh Instagram. Open the Doomscroll popup and note today's reel count. Visit Instagram Reels, leave each reel visible for at least one second, and advance three times. Reopen the popup and compare the count and watch time. Open Settings to see the local history. Pause tracking in the popup and repeat to confirm the count stays fixed. A fresh installation records nothing until **Start tracking** is pressed. It then has break reminders off and shows a "Choose your reminders" card in Settings; choosing "Not now" leaves them off. The dashboard works from the first recorded view. To see a reminder, set **Remind me after** to 1 minute and keep a Reel on screen, moving the pointer now and then.

## What not to do

- Do not write that Doomscroll is an official Instagram, Meta, or Google product.
- Do not use the Instagram, Meta, or Google logos, or a screenshot of a real person's feed, messages, or account.
- Do not write "fully private", "100% accurate", "stops doomscrolling", or any claim about mood, health, or medical benefit. The extension stores captions and handles on the device. It does not read emotion.
- Do not add permissions, analytics, a backend, or code loaded from the network. The package check rejects a network call and any permission the listing does not already justify. Change the listing and `PRIVACY.md` first if the product ever changes.
- Do not include source maps, `node_modules`, test output, `.env` files, or a CSV export in the zip.
- Do not tick a box that says live testing or a public beta has passed. Those gates are still open and are not part of this listing.
- Do not keyword-stuff the description with unrelated search terms.
- The Chrome Web Store developer registration fee is paid in your own Google account, on Google's site, by you. This repository cannot do that step.

## Assets needed

| Asset              | Requirement                                   | Status                                                                                                 |
| ------------------ | --------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| Icon               | 128×128 PNG                                   | Ready — `store-assets/doomscroll-store-icon.png`                                                        |
| Screenshots        | 1280×800 or 640×400, at least one, up to five | Ready — `store-assets/dashboard-demo.png`, `store-assets/settings-demo.png` (synthetic data disclosed) |
| Small promo tile   | 440×280                                       | optional                                                                                               |
| Privacy policy URL | publicly reachable                            | `https://sogoyalz.github.io/Doomscroll/PRIVACY`                                                        |

The two screenshots above are the ones to upload. Do not add a capture of a
real account.

## Still yours to finish

An archive is not approval. The [release candidate](release-candidate.md)
still has open live and beta gates. Do not describe those as passed in the
store form.

- [x] Privacy policy text is in `PRIVACY.md`, including the limited-use statement the form asks you to certify.
- [x] Candidate version `1.9.2` matches in `manifest.json` and `package.json`.
- [x] `npm run package` checks that the zip's permissions match the source, that source code does not send network requests, and that Direct and Accounts stay excluded.
- [ ] Verify the rules ZIP digest and confirm the candidate release gates before uploading it.
- [ ] Publish the current `PRIVACY.md` on the day the new version goes public. On 23 December 2026 the hosted page was still the version of 24 November 2026, written for the public 1.1.0.
- [x] Nothing is recorded on a new install before **Start tracking** is pressed.

Review usually takes a few days. A reviewer who asks about Instagram access
should be pointed at the single purpose, the lack of any network request, and
the exclusion of `/direct/` and `/accounts/`.

### Candidate policy review, 17 December 2026

[Chrome Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use) requires prominent disclosure of necessary browsing activity in the listing and interface. [Permission rules](https://developer.chrome.com/docs/webstore/program-policies/permissions) require the narrowest access. This package adds no permissions. Recheck the live form, policy URL and screenshots for consistency. [Instagram Terms of Use](https://srt.facebook.com/help/instagram/581066165581870/) restrict automated collection without express permission. Resolve applicability and authorization for local DOM measurement before distribution. No approval is implied.
