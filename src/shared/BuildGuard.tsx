import type { ReactNode } from 'react';
import { version } from '../../manifest.json';

// An unpacked rebuild replaces the UI immediately. Chrome can still inject
// the previous manifest's loaders, whose hashed imports no longer exist.
export function BuildGuard({ children }: { children: ReactNode }) {
  const running = chrome.runtime.getManifest().version;
  if (running === version) return children;

  return (
    <section role="alert" className="state alarm alert">
      <strong>Doomscroll needs a reload</strong>
      <p>Chrome is running {running}. The files on disk are for {version}.</p>
      <p>Reload Doomscroll, then refresh any open Instagram tabs to resume tracking.</p>
      <button type="button" onClick={() => chrome.runtime.reload()}>
        Reload Doomscroll
      </button>
    </section>
  );
}
