import { DAILY_MINUTE_CHOICES, DAILY_REEL_CHOICES } from '@shared/daily-limit.js';
import type { UserSettings } from '@shared/types.js';

type Daily = Pick<UserSettings, 'dailyMinutes' | 'dailyReels'>;

/** The two daily limits, the same in Settings and in the setup card. */
export function DailyLimitFields({ settings, onChange }: { settings: Daily; onChange: (update: Partial<Daily>) => void }) {
  return (
    <>
      <label className="choice">
        Remind me each day after{' '}
        <select value={settings.dailyMinutes} onChange={(e) => onChange({ dailyMinutes: Number(e.target.value) })}>
          <option value={0}>No daily time limit</option>
          {DAILY_MINUTE_CHOICES.map((m) => <option key={m} value={m}>{m} minutes</option>)}
        </select>
      </label>
      <label className="choice">
        Remind me each day once I reach{' '}
        <select value={settings.dailyReels} onChange={(e) => onChange({ dailyReels: Number(e.target.value) })}>
          <option value={0}>No daily Reel limit</option>
          {DAILY_REEL_CHOICES.map((n) => <option key={n} value={n}>{n} Reels</option>)}
        </select>
      </label>
    </>
  );
}
