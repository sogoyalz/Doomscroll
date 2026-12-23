// All attempts run under serializeTimer, including content reminders. Reserve
// before dispatch so a worker restart cannot turn an ambiguous reply into a burst.
export const CONTACT_KEY = 'doomscroll:lastReminder';
type Kind = 'pattern' | 'time' | 'count' | 'repetition';
const SPACING_MS = 10 * 60_000;
/** A limit the person set is a promise, so a reminder nobody asked for by the minute delays it only this long. */
export const LIMIT_AFTER_AUTOMATIC_MS = 60_000;
/** Longer than any page takes to answer. After it, an unanswered limit reminder is asked for again. */
export const UNANSWERED_MS = 15_000;
const isLimit = (kind: Kind) => kind === 'time' || kind === 'count';

export async function reserve(kind: Kind, now: number, id: string) {
  const last = (await chrome.storage.local.get(CONTACT_KEY))[CONTACT_KEY] as {kind: Kind; at: number; id: string} | undefined;
  // The worker can stop between reserving and hearing back. The page remembers
  // which limit reminders it has shown, so asking again never shows one twice.
  if (last?.id === id && !(isLimit(kind) && now - last.at >= UNANSWERED_MS)) return false;
  const spacing = isLimit(kind) && last && !isLimit(last.kind) ? LIMIT_AFTER_AUTOMATIC_MS : SPACING_MS;
  // Personalized escalation and time snooze keep their own same-kind rules.
  if (last && (last.kind !== kind || kind === 'repetition') && last.id !== id && now - last.at < spacing) return false;
  await chrome.storage.local.set({ [CONTACT_KEY]: { at: now, kind, id } });
  return async () => { await chrome.storage.local.set({ [CONTACT_KEY]: last ?? null }); };
}
