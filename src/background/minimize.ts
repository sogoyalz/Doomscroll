// Minimal collection mode (audit DS-PRIV-001).
//
// Classification runs on the full text in memory; what is persisted is only
// what the dashboard and detector need: category, confidence, timings, session
// and a pseudonymous reel key. Captions, hashtags, audio titles and creator
// handles are dropped before the IndexedDB write.
//
// The reel key is HMAC-SHA-256(per-install secret, shortcode), truncated. It
// lets repeated encounters be counted without storing the shortcode. This is
// pseudonymization, not anonymization: anyone holding both the secret (in
// chrome.storage) and a candidate shortcode can test for a match.
//
// The page's durable pending-delivery copy is written text-free in this mode
// (see textlessCopy in pending-views.ts): full text only ever reaches the
// worker in memory.

import { uniqueIdentity } from '@shared/measurement.js';
import { TEXTLESS_SHORTCODE } from '@shared/pending-views.js';
import type { NewReelEvent } from '@shared/types.js';

export const PSEUDONYM_KEY = 'doomscroll:pseudonymSecret';

async function secret(): Promise<CryptoKey> {
  const { [PSEUDONYM_KEY]: stored } = await chrome.storage.local.get(PSEUDONYM_KEY);
  let raw: string = typeof stored === 'string' && stored.length === 64 ? stored : '';
  if (!raw) {
    raw = [...crypto.getRandomValues(new Uint8Array(32))]
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    await chrome.storage.local.set({ [PSEUDONYM_KEY]: raw });
  }
  const bytes = new Uint8Array(raw.match(/../g)!.map((h) => parseInt(h, 16)));
  return crypto.subtle.importKey('raw', bytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
}

/** Pseudonymous reel key: `p:` + 22 base64url chars (132 bits). */
export async function pseudonymFor(identity: string): Promise<string> {
  const mac = await crypto.subtle.sign('HMAC', await secret(), new TextEncoder().encode(identity));
  const b64 = btoa(String.fromCharCode(...new Uint8Array(mac).slice(0, 16)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  return `p:${b64.slice(0, 22)}`;
}

/** The stored form of a view in minimal mode. */
export async function minimizeEvent(event: NewReelEvent): Promise<NewReelEvent> {
  return {
    ...event,
    mediaReport: undefined,
    captionRecovered: undefined,
    // Only a real reel identity is pseudonymized. A placeholder such as
    // `unknown|` or `unknown|clip.mp4` is not one; hashing it would turn every
    // unidentified reel into the same "unique" reel, and the video file name
    // is page text that has no place in minimal storage.
    reelShortcode: uniqueIdentity(event.reelShortcode)
      ? await pseudonymFor(event.reelShortcode)
      : TEXTLESS_SHORTCODE,
    captionText: null,
    hashtags: [],
    audioName: null,
    screenText: null,
    authorHandle: null,
    captionCompleteness: undefined,
    minimized: true,
  };
}
