// A bounded run of distinct, identifiable exposures in one foreground document.
// Memory only. A new document or worker starts collecting fresh evidence.
import { captionSignals } from './caption.js';
import { isPublishedShortcode } from './measurement.js';
import { SIMILAR, similarity, textVector, meaningfulWords } from './similarity.js';
import { matchText } from './text-normalize.js';
import type { NewReelEvent } from './types.js';

const FILLER = new Set(('real literally watch until till end wait part what do think thoughts how about ' +
  'please subscribe more video videos reel reels trending viral fyp instagram original audio read caption ' +
  'when can get now latest new best here there every full must check out see next today day only link bio ' +
  'has been will from all who if why these those they their our his her someone everyone people very ' +
  'kya tum yeh bhi hain nahi nahin है हैं यह और में को से की का के नहीं').split(' '));

function describe(event: NewReelEvent) {
  const prose = captionSignals([event.captionText, event.screenText].filter(Boolean).join(' '), []).captionText;
  const words = new Set(meaningfulWords(matchText(prose ?? '')).filter(
    word => /\p{L}/u.test(word) && !FILLER.has(word),
  ).slice(0, 64));
  return {
    identity: isPublishedShortcode(event.reelShortcode) ? event.reelShortcode : null,
    at: event.endedAt,
    words,
    vector: words.size >= 3 ? textVector([...words].join(' '), []) : null,
  };
}

type Observation = ReturnType<typeof describe>;

function matches(current: Observation, other: Observation): boolean {
  if (!current.vector || !other.vector || !other.identity) return false;
  let shared = 0;
  for (const word of current.words) if (other.words.has(word)) shared++;
  return shared >= 2 && similarity(current.vector, other.vector) >= SIMILAR;
}

export class RepetitionWindow {
  private rows: Observation[] = [];
  private scope = '';

  clear() {
    this.rows = [];
    this.scope = '';
  }

  observe(event: NewReelEvent, documentId: string, gapMs: number) {
    const scope = JSON.stringify([event.sessionId, documentId]);
    const previous = this.rows[0];
    if (this.scope !== scope || (previous && event.startedAt < previous.at)) this.clear();
    this.scope = scope;
    const row = describe(event);
    this.rows = [row, ...this.rows.filter(r => row.at - r.at <= Math.min(gapMs, 120_000))].slice(0, 6);
    const distinct = new Set<string>();
    const support = new Set<string>();
    let comparable = 0;
    for (const item of this.rows) {
      if (!item.identity || distinct.has(item.identity)) continue;
      distinct.add(item.identity);
      if (item.vector) comparable++;
      if (matches(row, item)) support.add(item.identity);
    }
    // A replay cannot finish a run. Five in six entails at least two in the
    // latest three, including the latest, and allows one unreadable Reel.
    const fresh = !!row.identity && !this.rows.slice(1).some(item => item.identity === row.identity);
    return {
      observations: this.rows.length, distinct: distinct.size, comparable,
      matching: support.size, eligible: fresh && support.size >= 5,
    };
  }
}
