// Shown once to someone who updates from a version that saved less. Tracking
// waits until one of these buttons is pressed.

import type { DataNoticeChoice } from '@shared/data-notice.js';

interface Props {
  wasTracking: boolean;
  minimal: boolean;
  onAnswer: (choice: DataNoticeChoice) => void;
}

export function DataNotice({ wasTracking, minimal, onAnswer }: Props) {
  return (
    <section className="alert info welcome" aria-labelledby="data-notice-heading">
      <h2 id="data-notice-heading">Doomscroll now saves more than before</h2>
      <p>
        You updated from an older version.{' '}
        {wasTracking
          ? 'Tracking is paused, and nothing new is recorded, until you choose below.'
          : 'Tracking was off and stays off unless you start it.'}{' '}
        Your history is still here. New since your version:
      </p>
      <ul>
        {!minimal && <li>words shown in a Reel, when the page already has them as text</li>}
        {!minimal && <li>the full caption, when Instagram shortens it on screen and the page has the rest</li>}
        <li>how each Reel got its label, or why it has none</li>
        <li>when a reminder was shown or could not be shown, and why</li>
        <li>your progress toward a Reel limit, if you set one</li>
      </ul>
      <p>
        {__DOOMSCROLL_MODEL__ && 'If you correct a label, it now also counts toward personalized reminders. '}
        {minimal
          ? 'You save no captions or creator names, and that stays so.'
          : 'As before, it also saves which Reels you watched, when and for how long, with their caption, hashtags, audio title and creator name.'}{' '}
        All of it stays on this computer and nothing is sent anywhere. You can pause, save less or
        delete everything below at any time.
      </p>
      <div className="notice-actions">
        <button className="action start" type="button" onClick={() => onAnswer('keep')}>
          {wasTracking ? 'Continue tracking' : 'Start tracking'}
        </button>
        {!minimal && (
          <button className="action" type="button" onClick={() => onAnswer('minimal')}>
            {wasTracking ? 'Continue' : 'Start'}, but save no captions or names
          </button>
        )}
        <button className="action" type="button" onClick={() => onAnswer('off')}>
          Keep tracking off
        </button>
      </div>
    </section>
  );
}
