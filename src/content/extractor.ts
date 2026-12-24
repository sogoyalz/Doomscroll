// Pulls the text signal out of one reel container: caption, hashtags, audio
// attribution, author, and identity.
//
// Every field except the author is nullable in production — captionless
// reels, zero-hashtag captions, and original-audio reels all occur normally.
// Extraction must degrade to nulls, never throw. See docs/dom-notes.md §3–6.

import { captionCompleteness, cleanCaption, type CaptionCompleteness } from '@shared/caption.js';
import {
  CAPTION_REQUEST, CAPTION_RESPONSE,
  AUTHOR_LINK_SELECTOR,
  authorHandleFromHref,
  isPublishedShortcode,
  SHORTCODE_ATTR,
  SHORTCODE_SRC_ATTR,
  type ShortcodeSource,
} from './dom.js';

export interface ExtractedReel {
  /** React fiber shortcode, when the MAIN-world bridge resolved one. */
  shortcode: string | null;
  /** Shortcode when available, else a derived key. Never empty. */
  identity: string;
  /** Video basename retained even when a shortcode supplies the identity. */
  videoBasename: string | null;
  captionText: string | null;
  captionRecovered?: boolean;
  /** Whether a "… more" truncation marker was visible when read. */
  captionCompleteness: CaptionCompleteness;
  hashtags: string[];
  audioName: string | null;
  authorHandle: string | null;
  /**
   * Which channel produced `identity`. Counted rather than acted on: a feed
   * running mostly on `fallback` still tracks, but its identities will not
   * survive Instagram rotating CDN URLs, so the rate is worth watching.
   */
  shortcodeSource: ShortcodeSource;
  /**
   * Which selector found the audio row, or null when none did.
   *
   * A live capture of 700+ reels found audio 100% dark, and the counters could
   * not say whether the href anchors or the icon fallback was at fault. This
   * makes the answer readable off one instrumented session.
   */
  audioChannel: AudioChannel | null;
  /**
   * Words shown in the video that the page itself already exposes as text:
   * the "text that says …" part of Instagram's own image description, or
   * subtitle cues the player has already loaded. Null when neither exists,
   * which is the usual case. See extractScreenText.
   */
  screenText: string | null;
  screenTextSource: ScreenTextSource | null;
  /**
   * Fields whose read threw, as opposed to fields that are not on the page.
   * Absent when every read worked. Names only, never content.
   */
  failed?: ReelField[];
}

export type ReelField = 'author' | 'shortcode' | 'video' | 'caption' | 'hashtags' | 'audio' | 'screenText';

/** Where on-screen text came from. */
export type ScreenTextSource = 'image-description' | 'subtitles';

/** The audio-attribution selector that matched. See AUDIO_LINK_SELECTORS. */
export type AudioChannel = 'href-reels-audio' | 'href-audio' | 'href-music' | 'icon';

const CAPTION_SELECTOR = 'div[dir="auto"]';
const HASHTAG_LINK_SELECTOR = 'a[href^="/explore/tags/"]';
// The audio-attribution anchor. `/reels/audio/` is the historical href prefix;
// Instagram has used `/audio/` and `/music/` variants too, so all are tried.
// A live capture of 700+ reels found this channel returning nothing, so the
// SVG-anchored fallback below matters — re-verify against the live DOM.
const AUDIO_LINK_SELECTORS: ReadonlyArray<{ channel: AudioChannel; selector: string }> = [
  { channel: 'href-reels-audio', selector: 'a[href*="/reels/audio/"]' },
  { channel: 'href-audio', selector: 'a[href*="/audio/"]' },
  { channel: 'href-music', selector: 'a[href*="/music/"]' },
];
// Secondary anchor: the audio row carries an "Audio image" icon. When the
// href selectors miss, the artist/track text is a sibling of this icon.
const AUDIO_ICON_SELECTOR = 'svg[aria-label="Audio image"]';

// Artist and track are joined by a space–middot–space (U+00B7).
const AUDIO_SEPARATOR = ' · ';

const AUTHOR_LABEL_SUFFIX = ' reels';

/**
 * Reads rendered text with line breaks preserved.
 *
 * Captions use <br> for line breaks, so textContent runs paragraphs together.
 * innerText respects them but is not implemented in jsdom, hence the fallback
 * (which is what unit tests exercise).
 */
function readText(el: Element): string {
  const rendered = (el as HTMLElement).innerText;
  const text = typeof rendered === 'string' ? rendered : (el.textContent ?? '');
  return text.trim();
}

/**
 * Caption element: the `div[dir="auto"]` inside the container.
 *
 * The tag name carries the meaning — `span[dir="auto"]` is used for the
 * username, the separator, "Follow", and audio attribution. Only the div
 * variant is the caption.
 */
export function captionElement(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>(CAPTION_SELECTOR);
}

function compact(text: string) {
  return text.normalize('NFC').replace(/[\u200b\u200e\u200f]/gu, '').replace(/\s+/gu, ' ').trim();
}

/** Whether `next` is a whole caption that begins with every word already visible. */
export function extendsCaption(prefix: string | null, next: string | null): next is string {
  if (!prefix || !next || next.length > 30000 || captionCompleteness(next) !== 'complete') return false;
  const start = compact(prefix);
  const full = compact(next);
  return !!start && full.length > start.length && full.startsWith(start);
}

function readCaption(container: HTMLElement) {
  const el = captionElement(container);
  const raw = el ? readText(el) : null;
  const text = cleanCaption(raw);
  const completeness = captionCompleteness(raw);
  if (!el || completeness !== 'truncated') return { text, completeness, recovered: false };
  const candidates = [el.getAttribute('aria-label'), el.getAttribute('title'),
    el.closest('[role="button"],button')?.getAttribute('aria-label') ?? null];
  // The same caption may be present twice (collapsed and expanded).
  for (const copy of container.querySelectorAll<HTMLElement>(CAPTION_SELECTOR)) {
    if (copy !== el) candidates.push(readText(copy));
  }
  const receive = (event: Event) => {
    const full = (event as CustomEvent<unknown>).detail;
    if (typeof full === 'string') candidates.push(full);
  };
  if (extractShortcode(container)) {
    container.addEventListener(CAPTION_RESPONSE, receive);
    try { container.dispatchEvent(new Event(CAPTION_REQUEST, { bubbles: true })); }
    finally { container.removeEventListener(CAPTION_RESPONSE, receive); }
  }
  const full = candidates.find(candidate => extendsCaption(text, candidate));
  return full ? { text: full.trim(), completeness: 'complete' as const, recovered: true }
    : { text, completeness, recovered: false };
}

export function extractCaption(container: HTMLElement): string | null {
  return readCaption(container).text;
}

/**
 * Percent-decodes a hashtag taken from an href.
 *
 * Instagram URL-encodes anything non-ASCII, so `#ग़म` arrives as
 * `%e0%a4%97%e0%a4%bc%e0%a4%ae` and `#reelindia❤️` as
 * `reelindia%e2%9d%a4%ef%b8%8f`. Left encoded, those never match the lexicon —
 * which is Hinglish- and Devanagari-heavy and weights emoji — so the strongest
 * signal on the reel is silently discarded. Measured at 69 of 1,559 hashtags
 * across a real feed.
 *
 * Returns the raw value on a malformed sequence: decodeURIComponent throws on
 * a stray '%', and one bad tag must not cost the reel its other hashtags.
 */
function decodeTag(tag: string): string {
  try {
    return decodeURIComponent(tag);
  } catch {
    return tag;
  }
}

/**
 * Hashtags, lowercased and without the leading '#'.
 *
 * Parsed from the href segment (/explore/tags/<tag>/) rather than the anchor
 * text, since the href is already canonical and lowercase. Falls back to
 * scanning the caption text when no hashtag links are present.
 */
export function extractHashtags(container: HTMLElement, recovered?: string): string[] {
  const caption = captionElement(container);
  const scope: ParentNode = caption ?? container;
  const tags: string[] = [];

  for (const link of scope.querySelectorAll<HTMLAnchorElement>(HASHTAG_LINK_SELECTOR)) {
    const href = link.getAttribute('href') ?? '';
    const tag = href.split('/explore/tags/')[1]?.replace(/\/.*$/, '').trim();
    if (tag) tags.push(decodeTag(tag).toLowerCase());
  }

  if ((!tags.length || recovered) && caption) {
    // \p{M} keeps combining marks, so a non-Latin hashtag survives intact.
    for (const match of (recovered ?? readText(caption)).matchAll(/#([\p{L}\p{N}\p{M}_]+)/gu)) {
      const tag = match[1];
      if (tag) tags.push(tag.toLowerCase());
    }
  }

  return [...new Set(tags)];
}

/**
 * Audio attribution, formatted "Artist · Track".
 *
 * Null for original-audio reels, which render no audio link at all. The
 * marquee animation renders the text twice, so only the first line is taken.
 */
export function extractAudioName(container: HTMLElement): string | null {
  return extractAudio(container).name;
}

/** Audio attribution alongside the selector that found it. */
export function extractAudio(container: HTMLElement): {
  name: string | null;
  channel: AudioChannel | null;
} {
  for (const { scope, channel } of audioScopes(container)) {
    for (const span of scope.querySelectorAll<HTMLElement>('span[dir="auto"]')) {
      const text = readText(span);
      if (text.includes(AUDIO_SEPARATOR)) {
        const firstLine = text.split('\n')[0]?.trim();
        if (firstLine) return { name: firstLine, channel };
      }
    }

    // No separator found (single-name audio): fall back to the scope's own text.
    const fallback = readText(scope).split('\n')[0]?.trim();
    // The scope matched but held no readable text — a broken channel, not audio.
    if (fallback) return { name: fallback, channel };
  }
  return { name: null, channel: null };
}

/**
 * The element holding the audio attribution, tried by href, then by the
 * "Audio image" icon's nearest link/row when the href anchors miss.
 */
function* audioScopes(
  container: HTMLElement,
): Generator<{ scope: HTMLElement; channel: AudioChannel }> {
  const seen = new Set<HTMLElement>();
  for (const { channel, selector } of AUDIO_LINK_SELECTORS) {
    // Responsive and marquee copies may precede the readable attribution.
    // An empty first match must not prevent trying the rest of this reel.
    for (const link of container.querySelectorAll<HTMLElement>(selector)) {
      if (seen.has(link)) continue;
      seen.add(link);
      yield { scope: link, channel };
    }
  }
  const icon = container.querySelector<HTMLElement>(AUDIO_ICON_SELECTOR);
  if (!icon) return;
  // Prefer the icon's enclosing link; else its parent row.
  const scope = icon.closest<HTMLElement>('a') ?? icon.parentElement;
  if (scope && !seen.has(scope)) yield { scope, channel: 'icon' };
}

/**
 * Author handle, from the author link's aria-label or its href.
 *
 * The href form is a genuine fallback, not just a second read of the same
 * element: if Instagram drops or renames the aria-label, the link stops
 * matching AUTHOR_LINK_SELECTOR entirely and has to be found by href instead.
 */
export function extractAuthorHandle(container: HTMLElement): string | null {
  const labelled = container.querySelector<HTMLAnchorElement>(AUTHOR_LINK_SELECTOR);
  if (labelled) {
    const label = labelled.getAttribute('aria-label') ?? '';
    const handle = label.slice(0, -AUTHOR_LABEL_SUFFIX.length).trim();
    if (handle) return handle;
  }

  for (const link of container.querySelectorAll('a[href*="/reels/"]')) {
    const fromHref = authorHandleFromHref(link.getAttribute('href'));
    if (fromHref) return fromHref;
  }

  return null;
}

/**
 * Shortcode published by the MAIN-world bridge, if it resolved one.
 *
 * Both checks are required. The page can set the attribute itself, so a value
 * is only accepted when the bridge also marked it fiber-derived and it has
 * the shape of an Instagram shortcode.
 */
export function extractShortcode(container: HTMLElement): string | null {
  const code = container.getAttribute(SHORTCODE_ATTR);
  if (!isPublishedShortcode(code)) return null;
  if (container.getAttribute(SHORTCODE_SRC_ATTR) !== 'fiber') return null;
  return code;
}

/**
 * The identity produced when neither the author nor the video resolved —
 * i.e. the container is mounted but Instagram has not filled it in yet.
 */
export const UNIDENTIFIED_IDENTITY = 'unknown|';

export function extractVideoBasename(container: HTMLElement): string | null {
  const video = container.querySelector('video');
  const src = video?.currentSrc || video?.getAttribute('src') || '';
  const basename = src.split('?')[0]?.split('/').pop() ?? '';
  return basename || null;
}

/** Upper bound on stored on-screen text, the same order as a short caption. */
export const SCREEN_TEXT_MAX = 500;

/**
 * Instagram's generated image descriptions read "Photo by … May be an image
 * of 2 people and text that says 'SALE TODAY'". Only the quoted words after
 * "text that says" are kept: they are text Instagram read off the image. The
 * description of people and objects before them is discarded, never stored.
 */
const IMAGE_TEXT = /text that says ['"\u2018\u201C](.+?)['"\u2019\u201D](?=[\s.,]|$)/iu;
const PROFILE_PICTURE = /profile picture$/i;

function imageDescriptionText(container: HTMLElement): string | null {
  for (const img of container.querySelectorAll<HTMLImageElement>('img[alt]')) {
    const alt = img.getAttribute('alt') ?? '';
    if (!alt || PROFILE_PICTURE.test(alt.trim())) continue;
    const quoted = alt.match(IMAGE_TEXT)?.[1]?.trim();
    if (quoted) return quoted;
  }
  return null;
}

/** Subtitle kinds; chapters and metadata tracks are not words in the video. */
const SUBTITLE_KINDS = new Set(['subtitles', 'captions']);

/**
 * Subtitle text the player has ALREADY loaded.
 *
 * A track whose mode is 'disabled' has no cues, and switching it on makes the
 * browser fetch it. The extension never changes a mode and never fetches a
 * track: it reads only what the page itself chose to load.
 */
function loadedSubtitleText(container: HTMLElement): string | null {
  const video = container.querySelector('video');
  const tracks = video?.textTracks;
  if (!tracks) return null;
  const lines: string[] = [];
  for (let i = 0; i < tracks.length; i++) {
    const track = tracks[i];
    if (!track || !SUBTITLE_KINDS.has(track.kind) || track.mode === 'disabled') continue;
    const cues = track.cues;
    if (!cues) continue;
    for (let j = 0; j < cues.length; j++) {
      const cue = cues[j] as (TextTrackCue & { text?: unknown }) | undefined;
      const text = typeof cue?.text === 'string' ? cue.text.replace(/<[^>]*>/g, ' ').trim() : '';
      if (text && !lines.includes(text)) lines.push(text);
      if (lines.join(' ').length >= SCREEN_TEXT_MAX) break;
    }
    if (lines.length) break;
  }
  return lines.length ? lines.join(' ') : null;
}

/**
 * Words shown in the video, from the two sources the page already exposes as
 * text. No pixels are read, no audio is captured and nothing is fetched: the
 * frame and the soundtrack stay out of reach on purpose
 * (docs/doomscroll-2/27_MEDIA_SIGNAL_FEASIBILITY.md).
 */
export function extractScreenText(container: HTMLElement): {
  text: string | null;
  source: ScreenTextSource | null;
} {
  const fromImage = imageDescriptionText(container);
  if (fromImage) return { text: fromImage.slice(0, SCREEN_TEXT_MAX), source: 'image-description' };
  const fromSubtitles = loadedSubtitleText(container);
  if (fromSubtitles) return { text: fromSubtitles.slice(0, SCREEN_TEXT_MAX), source: 'subtitles' };
  return { text: null, source: null };
}

/**
 * Reads every field, each on its own: a field that throws is left empty and
 * named in `failed`. Losing one field must not lose the view.
 */
export function extractReel(container: HTMLElement): ExtractedReel {
  const failed: ReelField[] = [];
  const read = <T>(field: ReelField, from: () => T, empty: T): T => {
    try {
      return from();
    } catch {
      failed.push(field);
      return empty;
    }
  };
  const authorHandle = read('author', () => extractAuthorHandle(container), null);
  const shortcode = read('shortcode', () => extractShortcode(container), null);
  const audio = read('audio', () => extractAudio(container), { name: null, channel: null });
  const videoBasename = read('video', () => extractVideoBasename(container), null);
  const screen = read('screenText', () => extractScreenText(container), { text: null, source: null });
  const caption = read<ReturnType<typeof readCaption>>('caption', () => readCaption(container), {
    text: null,
    completeness: 'missing',
    recovered: false,
  });
  const recovered = caption.recovered ? (caption.text ?? undefined) : undefined;
  const hashtags = read('hashtags', () => extractHashtags(container, recovered), []);

  return {
    shortcode,
    identity: shortcode ?? `${authorHandle ?? 'unknown'}|${videoBasename ?? ''}`,
    videoBasename,
    captionText: caption.text,
    captionCompleteness: caption.completeness,
    ...(caption.recovered && { captionRecovered: true }),
    hashtags,
    audioName: audio.name,
    authorHandle,
    shortcodeSource: shortcode ? 'fiber' : 'fallback',
    audioChannel: audio.channel,
    screenText: screen.text,
    screenTextSource: screen.source,
    ...(failed.length > 0 && { failed }),
  };
}

/**
 * Prefers the snapshot taken while the reel was on screen, filling in fields
 * that had not resolved yet from a later read.
 *
 * The feed is virtualized: by the time a reel finishes, its container may
 * already hold the next reel's content, so the snapshot always wins for a
 * field it actually has. Fields it does NOT have are a different question —
 * the caption and audio row commonly render a beat after the reel becomes
 * active, and a later read is the only chance to recover them.
 *
 * Taking only the shortcode, as this used to, threw the rest away. Nothing
 * else recovered it either: `reconcileActiveReel` fills late-rendered text,
 * but it runs on the one-second heartbeat and the dwell minimum is 250ms, so
 * a reel watched briefly completed without ever being reconciled and was
 * logged as text-free with its caption sitting in the DOM. That is a silent
 * miss for the classifier and it inflates the very textless and audio-dark
 * rates health.ts raises alarms on.
 *
 * Safe because of what the caller has already established: `later` is only
 * passed once `isSameReel` has confirmed the container still holds this reel.
 * Delegates to fillMissingFields so the precedence rules live in one place.
 */
export function mergeExtractions(
  snapshot: ExtractedReel,
  later: ExtractedReel | null,
): ExtractedReel {
  if (!later) return snapshot;
  return fillMissingFields(snapshot, later);
}

/**
 * Whether the heartbeat can leave this snapshot alone.
 *
 * A settled reel already has its shortcode, caption, and video, and either
 * a stored audio name or no audio row on the page. Reading it again calls
 * innerText, which forces layout, once a second for as long as the reel
 * stays on screen. Original-audio reels never grow an audio row, so without
 * this check that cost never stops. A row that shows up later is not settled.
 *
 * A null shortcode is not settled: the bridge often tags it a moment later,
 * and that tag is what keeps the view as one reel. A changed author or video
 * means the container was recycled and must be read in full.
 */
/** True when the page has an audio row the snapshot has not read yet. Query only, no layout. */
function hasUnreadAudioRow(snapshot: ExtractedReel, container: HTMLElement): boolean {
  if (snapshot.audioName) return false;
  for (const { selector } of AUDIO_LINK_SELECTORS) {
    if (container.querySelector(selector)) return true;
  }
  return container.querySelector(AUDIO_ICON_SELECTOR) !== null;
}

export function snapshotSettled(snapshot: ExtractedReel, container: HTMLElement): boolean {
  if (snapshot.captionCompleteness === 'truncated' || snapshot.failed) return false;
  if (!snapshot.shortcode || !snapshot.captionText || !snapshot.videoBasename) return false;
  // Original-audio reels never grow a row, so they can settle. A row that
  // appears after the caption must still be read — dropping it is how a live
  // sample ends up with no audio at all.
  if (hasUnreadAudioRow(snapshot, container)) return false;
  return (
    extractShortcode(container) === snapshot.shortcode &&
    extractAuthorHandle(container) === snapshot.authorHandle &&
    extractVideoBasename(container) === snapshot.videoBasename
  );
}

/** True when a snapshot is missing text or video identity a later read might supply. */
export function isIncomplete(reel: ExtractedReel): boolean {
  return (
    reel.failed !== undefined ||
    reel.captionCompleteness === 'truncated' ||
    reel.captionText === null ||
    reel.audioName === null ||
    reel.hashtags.length === 0 ||
    reel.videoBasename == null
  );
}

/**
 * True when nothing identifying resolved at all — no shortcode, no author,
 * and no video, leaving the bare `unknown|` placeholder.
 *
 * This is what an un-hydrated container looks like: mounted, but Instagram has
 * not filled it in yet. It matters for same-reel comparison, because such a
 * snapshot has nothing to compare against and must not be mistaken for a
 * *different* reel once it does hydrate.
 *
 * Deliberately strict: a reel with no author but a resolved video
 * (`unknown|abc.mp4`) IS identifiable, and two such reels with different
 * videos are genuinely different reels.
 */
export function isUnidentified(reel: ExtractedReel): boolean {
  return reel.shortcode === null && reel.identity === UNIDENTIFIED_IDENTITY;
}

/**
 * Everything readable about a reel, as one string.
 *
 * The last resort for telling two reels apart when nothing identifies them.
 * Not an identity — it is not unique, and two reels sharing a caption are
 * indistinguishable here — but it is the difference between degraded tracking
 * and none at all.
 */
function readableText(reel: ExtractedReel): string {
  // Empty parts are dropped before joining, not after. The separator is not
  // whitespace, so trimming a separator-only string leaves it truthy and a
  // reel with nothing readable would read as having text.
  return (
    [reel.captionText, reel.hashtags.join(' '), reel.audioName]
      .map((part) => part?.trim() ?? '')
      .filter(Boolean)
      // A separator no caption can contain, so two fields cannot run together
      // into the same string as one field holding both.
      .join('\u0000')
  );
}

/**
 * Fills fields the snapshot is missing from a fresh read of the same reel.
 *
 * The caption and audio row often render a beat after the reel becomes active,
 * so the activation-time snapshot can be empty for a reel that is genuinely
 * there. Re-reading while the reel is still on screen recovers them. The
 * caller must guarantee the fresh read is the same reel (isSameReel), since
 * the feed recycles containers — otherwise this would graft the next reel's
 * text onto this one.
 */
export function fillMissingFields(
  snapshot: ExtractedReel,
  fresh: ExtractedReel,
): ExtractedReel {
  const shortcode = snapshot.shortcode ?? fresh.shortcode;
  // Captions of one creator often begin alike, and a reused container can keep
  // the last Reel's code for a frame. Another video means another caption.
  const sameVideo = !snapshot.videoBasename || !fresh.videoBasename ||
    snapshot.videoBasename === fresh.videoBasename;
  const upgraded = sameVideo && snapshot.captionCompleteness === 'truncated' &&
    fresh.captionCompleteness === 'complete' && extendsCaption(snapshot.captionText, fresh.captionText);
  const caption = upgraded || !snapshot.captionText ? fresh : snapshot;

  // Identity precedence: a real shortcode, then the snapshot's own derived
  // identity — unless the snapshot never identified anything, in which case
  // the placeholder `unknown|` must give way to whatever hydration produced.
  const failed = snapshot.failed?.filter((field) => fresh.failed?.includes(field)) ?? [];
  const identity = shortcode ?? (isUnidentified(snapshot) ? fresh.identity : snapshot.identity);

  return {
    shortcode,
    identity,
    videoBasename: snapshot.videoBasename ?? fresh.videoBasename ?? null,
    captionText: caption.captionText,
    captionCompleteness: caption.captionCompleteness,
    ...((upgraded || caption.captionRecovered) && { captionRecovered: true }),
    hashtags: upgraded ? [...new Set([...snapshot.hashtags, ...fresh.hashtags])] :
      snapshot.hashtags.length ? snapshot.hashtags : fresh.hashtags,
    audioName: snapshot.audioName ?? fresh.audioName,
    authorHandle: snapshot.authorHandle ?? fresh.authorHandle,
    shortcodeSource: shortcode ? 'fiber' : 'fallback',
    // Follows whichever read supplied the audio name, so the channel counters
    // describe the selector that actually produced the stored value.
    audioChannel: snapshot.audioName ? snapshot.audioChannel : fresh.audioChannel,
    // Subtitles load as the video plays, so a later read often has them.
    screenText: snapshot.screenText ?? fresh.screenText ?? null,
    screenTextSource: snapshot.screenText ? snapshot.screenTextSource : (fresh.screenTextSource ?? null),
    ...(failed.length > 0 && { failed }),
  };
}

/**
 * True when two reads of a container describe the same reel.
 *
 * Used to notice Instagram recycling a container in place. A shortcode
 * present on only one side means the MAIN-world bridge resolved it late
 * rather than the reel having changed — treating that as a new reel would
 * split every view in two.
 */
export function isSameReel(a: ExtractedReel, b: ExtractedReel): boolean {
  if (a.authorHandle && b.authorHandle && a.authorHandle !== b.authorHandle) return false;
  if (a.shortcode && b.shortcode) return a.shortcode === b.shortcode;

  // Neither side could be named. That happens two ways, and conflating them
  // is what made a selector break stop tracking entirely rather than degrade:
  //
  //   - An un-hydrated shell, which is the same reel arriving. Calling it a
  //     new reel would report the empty placeholder as a finished view and
  //     never fill it in. This is why the rule exists.
  //   - Two genuinely different reels on a feed where identity extraction is
  //     dead. Calling those the same reel means the container is recycled
  //     without anyone noticing, one view stays open across the whole session,
  //     and nothing is ever recorded — a silent stop, from the one code path
  //     that runs precisely when Instagram has moved underneath us.
  //
  // Readable text separates them. A shell has none; a rendered reel usually
  // has a caption even when the author link and the fiber bridge are gone. So
  // when both sides carry text and it differs, these are different reels that
  // merely cannot be named — track them as such.
  if (isUnidentified(a) && isUnidentified(b)) {
    if (a.captionCompleteness === 'truncated' && extendsCaption(a.captionText, b.captionText)) return true;
    const textA = readableText(a);
    const textB = readableText(b);
    return !textA || !textB || textA === textB;
  }

  if (isUnidentified(a) || isUnidentified(b)) return true;

  // A shortcode arriving can also mean the container was recycled for another
  // reel by the same creator. Keep the video signal independent of identity
  // so that replacing a fallback identity with a shortcode cannot hide this.
  if (a.videoBasename && b.videoBasename && a.videoBasename !== b.videoBasename) return false;

  // A shortcode on only one side: the MAIN-world bridge tagged this container
  // after the snapshot was taken. Same reel, now identifiable.
  if (a.shortcode || b.shortcode) return true;

  return a.identity === b.identity;
}
