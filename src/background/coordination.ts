// All attempts run under serializeTimer, including content reminders. Reserve
// before dispatch so a worker restart cannot turn an ambiguous reply into a burst.
export const CONTACT_KEY = 'doomscroll:lastReminder';
type Kind = 'pattern' | 'time' | 'count' | 'repetition';

export async function reserve(kind: Kind, now: number, id: string) {
  const last = (await chrome.storage.local.get(CONTACT_KEY))[CONTACT_KEY] as {kind: Kind; at: number; id: string} | undefined;
  if (last?.id === id) return false;
  // Personalized escalation and time snooze keep their own same-kind rules.
  if (last && (last.kind !== kind || kind === 'repetition') && now - last.at < 10 * 60_000) return false;
  await chrome.storage.local.set({ [CONTACT_KEY]: { at: now, kind, id } });
  return async () => { await chrome.storage.local.set({ [CONTACT_KEY]: last ?? null }); };
}
