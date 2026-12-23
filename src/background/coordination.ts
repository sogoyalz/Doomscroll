// All attempts run under serializeTimer, including content reminders. Reserve
// before dispatch so a worker restart cannot turn an ambiguous reply into a burst.
export const CONTACT_KEY = 'doomscroll:lastReminder';
type Kind = 'pattern' | 'time' | 'count' | 'repetition';
const SPACING_MS = 10 * 60_000;
/**
 * A limit the person set is a promise, so an automatic reminder delays it only
 * this long. The time limit also waits only this long after the Reel limit: with
 * both set, one minute must not turn into eleven. The Reel limit still leaves
 * the full gap after a time reminder.
 */
export const SHORT_SPACING_MS = 60_000;
/** Longer than any page takes to answer. After it, an unanswered limit reminder is asked for again. */
export const UNANSWERED_MS = 15_000;
const isLimit = (kind: Kind) => kind === 'time' || kind === 'count';

export async function reserve(kind: Kind, now: number, id: string) {
  const last = (await chrome.storage.local.get(CONTACT_KEY))[CONTACT_KEY] as {kind: Kind; at: number; id: string} | undefined;
  // The worker can stop between reserving and hearing back. The page remembers
  // which limit reminders it has shown, so asking again never shows one twice.
  if (last?.id === id && !(isLimit(kind) && now - last.at >= UNANSWERED_MS)) return false;
  const short = isLimit(kind) && last && (!isLimit(last.kind) || (kind === 'time' && last.kind === 'count'));
  const spacing = short ? SHORT_SPACING_MS : SPACING_MS;
  // Personalized escalation and time snooze keep their own same-kind rules.
  if (last && (last.kind !== kind || kind === 'repetition') && last.id !== id && now - last.at < spacing) return false;
  await chrome.storage.local.set({ [CONTACT_KEY]: { at: now, kind, id } });
  return async () => { await chrome.storage.local.set({ [CONTACT_KEY]: last ?? null }); };
}
