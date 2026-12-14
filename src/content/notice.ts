// The gentle, non-blocking reminder: a small card in the corner of the page.
//
// Used for the `notify` rung when the reminder is delivered on the page, and
// for test notifications. Unlike the overlay it covers nothing, pauses
// nothing and is not modal: scrolling carries on underneath it. It lives in
// its own shadow root so Instagram's styles cannot reach it and it cannot
// reach Instagram's.
//
// Copy rule (see overlay.ts): describe the content the feed served, never
// the person watching it.

const HOST_ID = 'reel-notice';

/** Long enough to read; it then gets out of the way and reports itself expired via onTimeout. */
export const NOTICE_TIMEOUT_MS = 30_000;

export interface NoticeOptions {
  title: string;
  body: string;
  /** Primary action; omitted for informational notices such as tests. */
  primary?: { label: string; onClick: () => void };
  onDismiss?: () => void;
  /** Called when the card closes itself unanswered. */
  onTimeout?: () => void;
  timeoutMs?: number;
}

const STYLE = `
  :host { all: initial; }
  .card {
    position: fixed;
    top: 16px;
    right: 16px;
    z-index: 2147483646;
    max-width: 340px;
    box-sizing: border-box;
    padding: 14px 16px;
    border-radius: 12px;
    background: #1d1d22;
    color: #f2f2f5;
    box-shadow: 0 8px 28px rgba(0, 0, 0, 0.45);
    font: 14px/1.45 -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  }
  h2 { margin: 0 0 4px; font-size: 15px; font-weight: 600; }
  p { margin: 0 0 12px; color: #c9c9d1; }
  .actions { display: flex; gap: 8px; justify-content: flex-end; }
  button {
    font: inherit;
    border-radius: 8px;
    padding: 6px 12px;
    cursor: pointer;
    border: 1px solid #4a4a55;
    background: transparent;
    color: #f2f2f5;
  }
  button.primary { background: #f2f2f5; color: #1d1d22; border-color: #f2f2f5; }
  button:focus-visible { outline: 2px solid #8ab4f8; outline-offset: 2px; }
`;

let host: HTMLElement | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

export function hideNotice(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  host?.remove();
  host = null;
}

export function isNoticeShowing(): boolean {
  return host !== null && host.isConnected;
}

/**
 * Shows the notice, replacing any already on screen. Returns true once it is
 * in the document: "rendered" in delivery terms, which is what the worker
 * records. Whether the person read it is not observable and is not claimed.
 */
export function showNotice(options: NoticeOptions): boolean {
  hideNotice();
  host = document.createElement('div');
  host.id = HOST_ID;
  const root = host.attachShadow({ mode: 'open' });
  const style = document.createElement('style');
  style.textContent = STYLE;
  const card = document.createElement('div');
  card.className = 'card';
  // A status region rather than a dialog: it must not steal focus from the feed.
  card.setAttribute('role', 'status');
  card.setAttribute('aria-live', 'polite');

  const title = document.createElement('h2');
  title.textContent = options.title;
  const body = document.createElement('p');
  body.textContent = options.body;
  const actions = document.createElement('div');
  actions.className = 'actions';

  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.textContent = 'Dismiss';
  dismiss.addEventListener('click', () => {
    hideNotice();
    options.onDismiss?.();
  });
  actions.append(dismiss);

  if (options.primary) {
    const { label, onClick } = options.primary;
    const primary = document.createElement('button');
    primary.type = 'button';
    primary.className = 'primary';
    primary.textContent = label;
    primary.addEventListener('click', () => {
      hideNotice();
      onClick();
    });
    actions.append(primary);
  }

  card.append(title, body, actions);
  root.append(style, card);
  document.documentElement.append(host);
  timer = setTimeout(() => {
    hideNotice();
    options.onTimeout?.();
  }, options.timeoutMs ?? NOTICE_TIMEOUT_MS);
  return isNoticeShowing();
}
