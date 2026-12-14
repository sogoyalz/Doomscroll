// Whether the database is actually accepting writes.
//
// Separate from health.ts, which measures whether the *page* can still be read.
// This measures whether what was read can still be kept, and the two fail for
// unrelated reasons — a moved selector versus a full disk, a corrupted
// database, or a profile where IndexedDB is blocked outright.
//
// The reason it needs surfacing at all is that its symptom is identical to two
// other states: the popup says "Nothing tracked yet" whether you have not
// scrolled, whether tracking is paused, or whether every write has been failing
// for a week. The first two are explained on screen. The third was not, and it
// is the only one where the user has genuinely lost something.

const KEY = 'doomscroll:storageFailure';
export const STORAGE_RECOVERY_KEY = 'doomscroll:storageRecovery';

export interface StorageFailure {
  /** When the most recent failed write happened. */
  at: number;
  /** The error, for the diagnostics the user can copy out. */
  message: string;
  occurrence?: string;
}

function isFailure(value: unknown): value is StorageFailure {
  if (typeof value !== 'object' || value === null) return false;
  const c = value as Partial<StorageFailure>;
  return typeof c.at === 'number' && typeof c.message === 'string';
}

export async function readStorageFailure(): Promise<StorageFailure | null> {
  try {
    return await readUnacknowledgedFailure();
  } catch {
    // chrome.storage is unavailable too. Nothing useful to report, and the
    // caller is a dashboard that must still render.
    return null;
  }
}

const occurrenceOf = (failure: StorageFailure) => failure.occurrence ?? failure.at;
let checkedHealthy = false;
let listening = false;
let revision = 0;

async function readUnacknowledgedFailure(): Promise<StorageFailure | null> {
  const { [KEY]: stored } = await chrome.storage.local.get(KEY);
  if (!isFailure(stored)) return null;
  const { [STORAGE_RECOVERY_KEY]: recovered } = await chrome.storage.local.get(STORAGE_RECOVERY_KEY);
  return recovered === occurrenceOf(stored) ? null : stored;
}

export async function noteStorageFailure(
  error: unknown,
  now: number = Date.now(),
): Promise<void> {
  resetStorageHealthCache();
  try {
    await chrome.storage.local.set({
      [KEY]: { at: now, message: String(error).slice(0, 200), occurrence: crypto.randomUUID() } satisfies StorageFailure,
    });
  } catch {
    // If neither database will take a write there is nowhere left to record
    // that, and saying so is not worth crashing the write path over.
  }
}

/**
 * A successful durable write acknowledges only the failure it observed.
 * A separate key prevents recovery from removing a concurrently reported failure.
 */
export async function noteStorageWorking(): Promise<void> {
  if (!listening && chrome.storage.onChanged) {
    listening = true;
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[KEY]) resetStorageHealthCache();
    });
  }
  if (checkedHealthy) return;

  const before = revision;
  try {
    const failure = await readUnacknowledgedFailure();
    if (failure) await chrome.storage.local.set({ [STORAGE_RECOVERY_KEY]: occurrenceOf(failure) });
    checkedHealthy = before === revision;
  } catch {
    checkedHealthy = false;
  }
}

/** Test seam: forget what this context believes about the store. */
export function resetStorageHealthCache(): void {
  revision++;
  checkedHealthy = false;
}
