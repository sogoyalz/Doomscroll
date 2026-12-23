import { it, expect, vi } from 'vitest';
import {
  listenForDiagnostic,
  diagnosticTarget,
  stopDiagnostic,
} from '../src/background/diagnostic.ts';

it('accepts only the extension settings page and expires without replaying prior views', () => {
  vi.useFakeTimers();
  const url = 'chrome-extension://test/src/options/index.html';
  let connect;
  vi.stubGlobal('chrome', {
    runtime: {
      id: 'test',
      getURL: () => url,
      onConnect: {
        addListener: (fn) => {
          connect = fn;
        },
      },
    },
  });
  try {
    listenForDiagnostic();
    const port = {
      name: 'inspect-reels',
      sender: { id: 'test', url },
      onDisconnect: { addListener: vi.fn() },
      disconnect: vi.fn(),
    };
    connect({ ...port, sender: { id: 'test', url: 'https://www.instagram.com/reels/' } });
    expect(diagnosticTarget(Date.now())).toBeUndefined();
    connect(port);
    expect(diagnosticTarget(Date.now() - 1)).toBeUndefined();
    expect(diagnosticTarget(Date.now())).toBe(port);
    vi.advanceTimersByTime(300000);
    expect(port.disconnect).toHaveBeenCalledTimes(1);
    expect(diagnosticTarget(Date.now())).toBeUndefined();
  } finally {
    stopDiagnostic();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  }
});
