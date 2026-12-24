# Final release validation

24 December 2026, version 1.9.2. The [release candidate](../release-candidate.md) names the exact build and test totals.

**Signed in** = the owner on their own feed, build `d046193af5fa`. **Visitor** = real Instagram without an account, at most five different Reels, earlier builds. **Simulated** = the packaged ZIP in a real Chrome on a page we made, or a unit test. Simulated results say nothing about Instagram's real layout.

| What | Signed in | Visitor | Simulated |
|---|---|---|---|
| Counting | 31 of 31, not a blind count | 30 of 30 | Pass |
| Time limit | Appeared after 63 s | Pass | Pass |
| Reel limit, daily limit | **Not tried** | Pass | Pass, daily limit also after a restart |
| Pause and resume | **Not tried** | Pause | Pass |
| Snooze | **Not tried** | Pass | Pass |
| Delete history | **Not tried** | Pass | Pass, also when Chrome stops halfway |
| Export | Pass, twice | Pass | Pass |
| Desktop permission refused | **Not tried** | Not tried | Pass: uses the page, loses nothing |
| Several tabs | Not tried | Not tried | Pass. New: two real tabs, each Reel saved once, one reminder, a tab closed on a Reel loses nothing |
| Browser restart | Not tried | Not tried | Pass |
| Midnight | Not tried | Not tried | Unit tests only: time split between days, a new daily limit, time zones, clock changes |
| Older databases | – | – | Pass. New: schemas 1, 2, 3 and 5 beside 4. The store lists of 1 to 3 are reconstructed, not taken from old releases |
| Update from public 1.1.0 | – | – | Pass, with a build of its real source. New: a view saved in its database survives and is exported |
| Consent before recording | – | Nothing saved before Start | Pass, for new installs and updates |
| Whole captions | 10 of 31, before the fix | 30 of 30 | Pass with the fix; **the fix is not yet seen signed in** |
| Packaging | – | – | Same ZIP from two folders; no network call, no new permission |

## Policies, read on 24 December 2026

| Source | What it says | Here |
|---|---|---|
| [Chrome policy update](https://developer.chrome.com/blog/cws-policy-updates-2026), enforced since 1 August 2026 | Data must be strictly necessary for the disclosed purpose. All collection must be disclosed prominently, also when it changes after installation | Lists before Start tracking and after an update from 1.1.0. The stated purpose left out content labels, the reason text is saved; corrected in the [listing](../store-listing.md) |
| [User data FAQ](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq) | Data kept only on the device must be disclosed too, with a privacy policy | Four categories to select; the policy must go public with the release |
| [Store form](https://developer.chrome.com/blog/cws-updates-dec-2026), changes in January 2027 | A data category and a policy URL become mandatory after four weeks | Ready |
| [Programme policies](https://developer.chrome.com/docs/webstore/program-policies/policies) | No unauthorized access, no hidden code | No login, paywall or limit is passed; code is minified, not hidden |
| [Meta's automated collection terms](https://www.facebook.com/legal/automated_data_collection_terms), 7 October 2024 | Written permission for "automated or programmatic tools capable of navigating or indexing" the web | Extensions are not named. This one does not navigate or send data, but it does read the page by program |
| [Instagram's terms](https://help.instagram.com/581066165581870) | **Could not be read by a program today.** Search results say automated collection needs permission | The owner has to read them in a browser |

## Open questions, not answered here

1. Does reading a Reel's text and ID on the viewer's own computer, for the viewer, count as automated collection under Instagram's terms? We have no permission from Instagram and no legal opinion. The effect could be a store complaint or a restricted account.
2. Are creator names and whole captions "strictly necessary" for Google's reviewer? The fallback is to make "save no text" the default. That is a product decision.
3. Is reading undocumented parts of the page acceptable to Instagram? The Reel ID already depends on it.

This is a list of risks, not a statement that the extension complies.

## Owner's checklist, about 15 minutes

Load the folder named in the release candidate in a separate Chrome profile. Write down counts only.

1. Press **Start tracking**. Settings → **Advanced** shows the right source ID.
2. Scroll 15 Reels, counting before you look at the popup. Press "more" yourself on three of them. Export.
3. Set a limit of 10 Reels. At 10 a reminder appears; press **Snooze**.
4. Pause in the popup, scroll three Reels: the count stays. Resume.
5. Choose desktop reminders and press **Block** when Chrome asks: a clear message appears and reminders stay on the page.
6. Set a daily limit just above today's count and reach it.
7. Delete all history: the popup shows zero.

Send the export from step 2 and yes or no for the rest.
