// MAIN-world bridge: the only place a reel's real shortcode is reachable.
//
// Instagram's URL does NOT change while scrolling Reels — it identifies only
// the reel the page was opened on. The real shortcode lives in React fiber
// props (memoizedProps.media.code), and fiber keys are page-set expando
// properties, which an isolated-world content script cannot see.
//
// So this script runs in the page's own world (manifest "world": "MAIN") and
// republishes each container's shortcode as a plain data-* attribute. The
// isolated-world script then reads it synchronously off the DOM, with no
// request/response correlation to get wrong.
//
// This is the most fragile thing in the extension: a React internals rename
// breaks it silently. Callers must treat the shortcode as best-effort and
// fall back to a derived identity. See docs/dom-notes.md §6.

import {
  BRIDGE_STATUS_ATTR,
  CAPTION_REQUEST, CAPTION_RESPONSE,
  findReelContainers,
  isPublishedShortcode,
  SHORTCODE_ATTR,
  SHORTCODE_SRC_ATTR,
  trackingPaused,
  startOnTrackingSurface,
  TRACKING_ATTR,
  VIDEO_PLAYER_SELECTOR,
} from './dom.js';
import { captionCompleteness, cleanCaption } from '@shared/caption.js';
import { captionElement, extendsCaption, extractAuthorHandle, extractVideoBasename } from './extractor.js';

const published = new WeakMap<HTMLElement, { author: string | null; video: string | null }>();

// The live October 2026 player stack exceeded the former 30-level limit.
// Keep the walk bounded and avoid revisiting shared ancestors or cycles.
const FIBER_WALK_LIMIT = 120;

// Re-tag periodically: React recycles containers as the feed virtualizes, and
// a re-render can drop an attribute React does not manage.
const RETAG_INTERVAL_MS = 1000;

/** Instagram's numeric media ID encodes the same URL-safe base64 shortcode. */
export function shortcodeFromMediaId(value: unknown): string | null {
  if (typeof value !== 'string' || !/^[1-9]\d{0,24}$/.test(value)) return null;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let remaining = BigInt(value);
  let code = '';
  while (remaining > 0n) {
    code = alphabet[Number(remaining % 64n)]! + code;
    remaining /= 64n;
  }
  return code;
}

interface FiberNode {
  return: FiberNode | null;
  /** The other of the two versions React keeps: just replaced, or not shown yet. */
  alternate?: FiberNode | null;
  stateNode?: unknown;
  memoizedProps?: {
    text?: unknown;
    description?: unknown;
    mediaId?: unknown;
    media?: { code?: unknown; caption?: { text?: unknown } | string };
  };
}

// React derives one random suffix per page, so the key is the same on every
// element and worth remembering: Object.keys allocates an array of every own
// property on the node, and this runs per container on every retag.
let fiberKey: string | null = null;

function fiberOf(el: HTMLElement): FiberNode | null {
  const record = el as unknown as Record<string, FiberNode | undefined>;
  if (fiberKey !== null && fiberKey in record) return record[fiberKey] ?? null;

  const key = Object.keys(el).find((k) => k.startsWith('__reactFiber$'));
  if (!key) return null;
  fiberKey = key;
  return record[key] ?? null;
}

export function shortcodeFromFiber(el: HTMLElement): string | null {
  return readFiber(el).code;
}

/**
 * The shortcode, and whether React was there to be read at all.
 *
 * The second half is the point. `shortcodeFromFiber` returning null conflates
 * "React renamed its internals" with "this container mounted a moment ago and
 * has not hydrated", and the status published from it is consumed as though
 * it could only mean the first.
 */
function readFiber(el: HTMLElement): { code: string | null; hasFiber: boolean } {
  // Geometry wrappers may sit above the component holding media props.
  // Starting only from that wrapper skips the component entirely. Prefer
  // the media leaf and player, retaining the wrapper as a fallback.
  let hasFiber = false;
  const visited = new Set<FiberNode>();
  for (const candidate of [
    el.querySelector('video'),
    el.querySelector(VIDEO_PLAYER_SELECTOR),
    el,
  ]) {
    if (!(candidate instanceof HTMLElement)) continue;
    let node: FiberNode | null = fiberOf(candidate);
    if (node) hasFiber = true;
    for (let depth = 0; depth < FIBER_WALK_LIMIT && node && !visited.has(node); depth++) {
      visited.add(node);
      const code =
        node.memoizedProps?.media?.code ?? shortcodeFromMediaId(node.memoizedProps?.mediaId);
      // media.code is page-controlled. A value that is not a shortcode must
      // not be written into the DOM, where the isolated world would store it
      // as the reel's identity.
      if (isPublishedShortcode(code)) return { code, hasFiber: true };
      node = node.return;
    }
  }
  return { code: null, hasFiber };
}

/**
 * Publishes whether the fiber channel is alive, for the isolated world to
 * count. Only written on change — this runs every frame while scrolling.
 */
function publishStatus(status: 'ok' | 'no-fiber' | 'no-code'): void {
  const root = document.documentElement;
  if (root.getAttribute(BRIDGE_STATUS_ATTR) !== status) {
    root.setAttribute(BRIDGE_STATUS_ATTR, status);
  }
}

export function tagContainers(): void {
  // Nothing at all while tracking is off — no fiber walks, no DOM queries
  // beyond this check, no attribute writes. The switch says the extension
  // stops watching the page, and this is the half of it that used to carry on
  // regardless because the MAIN world cannot reach chrome.storage to know.
  if (document.hidden || trackingPaused()) return;

  const containers = findReelContainers();
  let resolved = 0;
  let withFiber = 0;

  for (const container of containers) {
    const { code, hasFiber } = readFiber(container);
    if (hasFiber) withFiber++;
    if (code) resolved++;
    const previous = published.get(container);
    if (!code && !previous) continue;
    const author = extractAuthorHandle(container);
    const video = extractVideoBasename(container);
    if (!code && previous) {
      if ((author && previous.author && author !== previous.author) ||
          (video && previous.video && video !== previous.video)) {
        container.removeAttribute(SHORTCODE_ATTR);
        container.removeAttribute(SHORTCODE_SRC_ATTR);
        published.delete(container);
      }
      continue;
    }
    if (!code) continue;
    published.set(container, { author, video });
    if (container.getAttribute(SHORTCODE_ATTR) !== code ||
        container.getAttribute(SHORTCODE_SRC_ATTR) !== 'fiber') {
      container.setAttribute(SHORTCODE_ATTR, code);
      // Marks the value as fiber-derived. Written alongside the shortcode
      // rather than on every pass, for the same reason: attribute writes React
      // does not manage are not free, and this runs constantly.
      container.setAttribute(SHORTCODE_SRC_ATTR, 'fiber');
    }
  }

  // Only meaningful once there is something to resolve: a page with no reel
  // containers says nothing about whether the fiber channel works, and
  // reporting a fault there would flag every non-Reels page as broken.
  //
  // Placeholders never resolve, so a partial resolve is normal and healthy.
  // Below that, the two failures are reported separately, because only one of
  // them is evidence of anything: no expando anywhere is the React-rename
  // signature, while a fiber without media.code is also just a container that
  // has not hydrated yet.
  if (!containers.length) return;
  if (resolved) publishStatus('ok');
  else publishStatus(withFiber ? 'no-code' : 'no-fiber');
}

let retagScheduled = false;

/**
 * Coalesces retags into one per frame.
 *
 * This script runs in the page's own JS context, so anything wasteful here
 * janks Instagram itself. A subtree observer on document.body fires many times
 * a second on a feed that re-renders constantly, and each retag walks fiber
 * nodes for every mounted container — far more often than the DOM can
 * meaningfully change. The isolated-world script already batches this way.
 */
function scheduleRetag(): void {
  if (retagScheduled || document.hidden) return;
  retagScheduled = true;
  requestAnimationFrame(() => {
    retagScheduled = false;
    tagContainers();
  });
}

/**
 * Binds and unbinds the subtree observer to follow the tracking switch.
 *
 * The observer is the expensive half: `subtree: true` on document.body fires
 * many times a second on a feed that re-renders constantly. Leaving it bound
 * while paused would mean the extension was still watching the page in the
 * only sense that costs anything, however little it did with what it saw.
 */
let observer: MutationObserver | null = null;

function syncObserver(): void {
  if (trackingPaused()) {
    observer?.disconnect();
    observer = null;
    return;
  }
  if (observer) return;
  observer ??= new MutationObserver(scheduleRetag);
  observer.observe(document.body, { childList: true, subtree: true });
}

// The component that draws a caption was six levels above its element when
// looked at signed out in December 2026. Its neighbours describe other things.
const CAPTION_WALK_LIMIT = 15;

/**
 * The whole text behind a cut-off caption, from the component drawing it.
 *
 * Since November 2026 `media` is only a reference, so the caption is no longer
 * on it. The component that shortens the text still holds all of it. Nothing
 * is requested or clicked. Refuses whenever the owner could be in doubt:
 * - only ancestors of this caption element, inside this Reel, are read;
 * - the text must begin with every word already visible;
 * - containers are reused, so React may still hold the previous Reel's text.
 *   Two different texts that both fit mean no answer.
 */
function captionFromComponent(container: HTMLElement): string | null {
  const el = captionElement(container);
  const raw = el?.innerText ?? el?.textContent ?? null;
  if (!el || captionCompleteness(raw) !== 'truncated') return null;
  const visible = cleanCaption(raw);
  let only: string | null = null;
  let node = fiberOf(el);
  for (let depth = 0; depth < CAPTION_WALK_LIMIT && node; depth++, node = node.return) {
    if (node.stateNode === container ||
        (node.stateNode instanceof HTMLElement && !container.contains(node.stateNode))) break;
    for (const props of [node.memoizedProps, node.alternate?.memoizedProps]) {
      for (const text of [props?.text, props?.description]) {
        if (typeof text !== 'string' || !extendsCaption(visible, text)) continue;
        if (only !== null && only !== text) return null;
        only = text;
      }
    }
  }
  return only;
}

// Resolve only an already-rendered Reel with matching identity. Keep the
// caption off DOM attributes, and never request data from Instagram.
function answerCaption(event: Event): void {
  const target = event.target;
  if (document.hidden || trackingPaused() || !(target instanceof HTMLElement)) return;
  const code = target.getAttribute(SHORTCODE_ATTR);
  if (!isPublishedShortcode(code) || !published.has(target)) return;
  for (const leaf of [target.querySelector('div[dir="auto"]'), target.querySelector('video'), target]) {
    if (!(leaf instanceof HTMLElement)) continue;
    let node = fiberOf(leaf);
    for (let i = 0; i < FIBER_WALK_LIMIT && node; i++, node = node.return) {
      const media = node.memoizedProps?.media;
      if (!media?.code) continue;
      if (media.code !== code) break;
      const caption = typeof media.caption === 'string' ? media.caption : media.caption?.text;
      if (typeof caption === 'string' && caption.length <= 30000) {
        target.dispatchEvent(new CustomEvent(CAPTION_RESPONSE, { detail: caption }));
        return;
      }
    }
  }
  // A reused container can carry the last Reel's code until the next retag.
  if (readFiber(target).code !== code) return;
  const whole = captionFromComponent(target);
  if (whole) target.dispatchEvent(new CustomEvent(CAPTION_RESPONSE, { detail: whole }));
}

function start(): void {
  document.addEventListener(CAPTION_REQUEST, answerCaption);
  syncObserver();
  tagContainers();
  // Respond immediately when the isolated world publishes the saved setting.
  // Observe only this attribute, never page content while tracking is paused.
  const settingObserver = new MutationObserver(() => {
    syncObserver();
    tagContainers();
  });
  settingObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: [TRACKING_ATTR],
  });

  // Safety net for re-renders and SPA transitions that do not mutate the
  // observed content. Also catches changes missed while the observer was off.
  setInterval(() => {
    syncObserver();
    tagContainers();
  }, RETAG_INTERVAL_MS);
}

startOnTrackingSurface(start);
