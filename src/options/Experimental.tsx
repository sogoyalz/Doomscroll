// The personalized reminder, folded away and marked for what it is. It is kept
// for people who want to try it; nothing else on the page depends on it.

import { useState, type ReactNode } from 'react';

export function Experimental({ on, children }: { on: boolean; children: ReactNode }) {
  // Open for someone who already uses it, so it can be found and switched off.
  // Switching it off must not fold it away under the pointer.
  const [open, setOpen] = useState(on);
  return (
    <details className="why-box" open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Experimental: personalized reminder</summary>
      <p className="section-note">
        Not proven yet. It guesses the tone of a Reel from its words, which many Reels do not have.
        For a reminder you can rely on, use a time or Reel limit.
      </p>
      {children}
    </details>
  );
}
