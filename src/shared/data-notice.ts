// What Doomscroll saves changed, and someone who updates has not seen that.
//
// The Chrome Web Store requires telling existing users when data practices
// change. Until the person answers the card in Settings, tracking stays off,
// so nothing is saved under rules they were never shown.

import type { UserSettings } from './types.js';

export const DATA_NOTICE_KEY = 'doomscroll:dataNotice';

/** The first version whose Start tracking card lists everything saved today. Raise it with the next change. */
export const DATA_PRACTICES_SINCE = '1.9.2';

/** Present while the question is unanswered. */
export interface DataNotice {
  /** Whether tracking was on before the update. */
  wasTracking: boolean;
}

export type DataNoticeChoice = 'keep' | 'minimal' | 'off';

export const DATA_NOTICE_SETTINGS: Record<DataNoticeChoice, Partial<UserSettings>> = {
  keep: { trackingEnabled: true },
  minimal: { trackingEnabled: true, collectionMode: 'minimal' },
  off: { trackingEnabled: false },
};

/** Chrome always names the previous version on an update; one it does not name is not guessed at. */
export function practicesChangedSince(previousVersion: string | undefined): boolean {
  if (!previousVersion || !/^\d+(\.\d+){0,3}$/.test(previousVersion)) return false;
  const before = previousVersion.split('.').map(Number);
  const since = DATA_PRACTICES_SINCE.split('.').map(Number);
  for (let i = 0; i < 4; i++) {
    const difference = (before[i] ?? 0) - (since[i] ?? 0);
    if (difference) return difference < 0;
  }
  return false;
}

export async function readDataNotice(): Promise<DataNotice | null> {
  const { [DATA_NOTICE_KEY]: stored } = await chrome.storage.local.get(DATA_NOTICE_KEY);
  // Anything unreadable still counts as unanswered.
  return stored == null ? null : { wasTracking: (stored as Partial<DataNotice>).wasTracking === true };
}
