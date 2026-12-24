// Asking first. A new install records nothing until the person has read what
// is saved and pressed the button here (or the tracking switch below it).

import type { UserSettings } from '@shared/types.js';

interface Props {
  retentionDays: UserSettings['retentionDays'];
  onStart: () => void;
}

export function StartTracking({ retentionDays, onStart }: Props) {
  return (
    <section className="alert info welcome" aria-labelledby="start-tracking-heading">
      <h2 id="start-tracking-heading">Tracking is off</h2>
      <p>
        Nothing is recorded until you start. After that, while you watch Reels on instagram.com,
        Doomscroll saves on this computer:
      </p>
      <ul>
        <li>which Reels you watched, when, and for how long</li>
        <li>
          their caption, hashtags, on-screen text, audio title and creator name. The caption
          includes the part behind &ldquo;more&rdquo; when the page already holds it
        </li>
        <li>the topic and tone it guesses from that text, and why</li>
        <li>which reminders appeared, and what you answered</li>
      </ul>
      <p>
        It uses this to show you your viewing and, only if you choose, to remind you. Nothing is
        sent anywhere. Messages and account pages are never read. Single Reels are deleted after{' '}
        {retentionDays} days; daily totals stay until you delete your history. You can save less,
        pause or delete everything below at any time.
      </p>
      <button className="action start" type="button" onClick={onStart}>
        Start tracking
      </button>
    </section>
  );
}
