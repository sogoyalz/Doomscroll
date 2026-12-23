import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  hideOverlay,
  isOverlayShowing,
  showBreakReminder,
  syncBreakReminder,
  showOverlay,
} from '../src/content/overlay.ts';

function shadow() {
  return document.getElementById('reel-interrupt')?.shadowRoot ?? null;
}

function buttonLabelled(match) {
  return [...(shadow()?.querySelectorAll('button') ?? [])].find((b) =>
    match.test(b.textContent),
  );
}

const show = (over = {}) => {
  const onDismiss = vi.fn();
  showOverlay({ level: 'overlay', category: 'sad', streak: 12, onDismiss, ...over });
  return onDismiss;
};

beforeEach(() => {
  vi.useFakeTimers();
  document.body.innerHTML = '';
});

afterEach(() => {
  hideOverlay();
  vi.useRealTimers();
});

describe('showOverlay', () => {
  it('renders in a shadow root attached to documentElement', () => {
    show();
    expect(shadow()).toBeTruthy();
    expect(document.getElementById('reel-interrupt').parentElement).toBe(
      document.documentElement,
    );
  });

  it('pauses whatever is playing behind it', () => {
    // An overlay over a still-running reel is the worst of both.
    const video = document.createElement('video');
    const pause = vi.fn();
    video.pause = pause;
    document.body.append(video);

    show();
    expect(pause).toHaveBeenCalled();
  });

  it('survives a video that refuses to pause', () => {
    const video = document.createElement('video');
    video.pause = () => {
      throw new Error('not yours to control');
    };
    document.body.append(video);

    expect(() => show()).not.toThrow();
    expect(isOverlayShowing()).toBe(true);
  });

  it('does not stack a second overlay over the first', () => {
    show();
    show();
    expect(document.querySelectorAll('#reel-interrupt')).toHaveLength(1);
  });
});

it('keeps every line of the dialog readable against its background', () => {
  const channel = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const light = (hex) => [1, 3, 5].reduce((sum, i, n) => sum + [0.2126, 0.7152, 0.0722][n] * channel(parseInt(hex.slice(i, i + 2), 16)), 0);
  show();
  const css = shadow().querySelector('style').textContent;
  const [, ground] = css.match(/background: (#[0-9a-f]{6});\s+color: #f4f4f6/);
  const colors = ['p', '.secondary', '.fine'].map((name) => css.match(new RegExp(`\\${name.length > 1 ? '' : 's'}${name.replace('.', '.')} \\{[^}]*?[ ;]color: (#[0-9a-f]{6})`))[1]);
  for (const color of colors) expect((light(color) + 0.05) / (light(ground) + 0.05)).toBeGreaterThanOrEqual(4.5);
});

describe('copy discipline', () => {
  it('describes the feed, never the person', () => {
    show();
    const text = shadow().textContent;
    expect(text).toContain('reels in a row');
    // The data cannot support a claim about how the viewer feels, and saying
    // so anyway would be a guess delivered as a finding.
    expect(text).not.toMatch(/\byou (are|seem|feel|look)\b/i);
  });

  it('names the count and the category of content', () => {
    show({ category: 'breakup', streak: 14 });
    expect(shadow().textContent).toContain('14');
    expect(shadow().textContent).toContain('breakup content');
  });

  it('falls back to a neutral phrase when no category resolved', () => {
    show({ category: null });
    expect(shadow().textContent).toContain('the same kind of content');
  });

  it('renders a category as text, never as markup', () => {
    // The category is derived from scraped captions.
    show({ category: '<img src=x onerror=alert(1)>' });
    expect(shadow().querySelector('img')).toBeNull();
  });
});

describe('dismissal', () => {
  it('reports taking a break', () => {
    const onDismiss = show();
    buttonLabelled(/Take a break/).click();
    expect(onDismiss).toHaveBeenCalledWith('accepted');
    expect(isOverlayShowing()).toBe(false);
  });

  it('reports carrying on', () => {
    const onDismiss = show();
    buttonLabelled(/Keep scrolling/).click();
    expect(onDismiss).toHaveBeenCalledWith('bypassed');
  });

  it('lets the overlay level be dismissed immediately', () => {
    show({ level: 'overlay' });
    expect(buttonLabelled(/Keep scrolling/).disabled).toBe(false);
  });
});

describe('the block level is a delay, never a lock', () => {
  it('withholds the exit at first, and counts down visibly', () => {
    // A disabled button with no explanation reads as broken; the point is
    // friction, not confusion.
    show({ level: 'block' });
    const keep = buttonLabelled(/Keep scrolling/);
    expect(keep.disabled).toBe(true);
    expect(keep.textContent).toMatch(/\(\d+\)/);
  });

  it('always returns the exit', () => {
    // The guarantee: a soft block delays leaving, it never removes the option.
    // Locking someone out on the strength of a keyword classifier would be a
    // trust and store-review liability.
    const onDismiss = show({ level: 'block' });
    vi.advanceTimersByTime(11_000);

    const keep = buttonLabelled(/Keep scrolling/);
    expect(keep.disabled).toBe(false);
    keep.click();
    expect(onDismiss).toHaveBeenCalledWith('bypassed');
  });

  it('ignores clicks while the exit is still withheld', () => {
    const onDismiss = show({ level: 'block' });
    buttonLabelled(/Keep scrolling/).click();
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('offers the break immediately even while blocking', () => {
    const onDismiss = show({ level: 'block' });
    buttonLabelled(/Take a break/).click();
    expect(onDismiss).toHaveBeenCalledWith('accepted');
  });

  it('says plainly that continuing is possible', () => {
    show({ level: 'block' });
    expect(shadow().textContent).toContain('You can always continue');
  });
});

describe('hideOverlay', () => {
  it('removes the panel and stops its timer', () => {
    show({ level: 'block' });
    hideOverlay();
    expect(document.getElementById('reel-interrupt')).toBeNull();
    // A surviving interval would keep ticking against a detached node.
    expect(() => vi.advanceTimersByTime(20_000)).not.toThrow();
  });

  it('is safe to call when nothing is showing', () => {
    expect(() => hideOverlay()).not.toThrow();
  });
});

describe('the break reminder', () => {
  const state = { startedAt: 0, endsAt: 15 * 60_000, interventionId: 'i1' };

  const remind = (over = {}) => {
    const onKeep = vi.fn();
    const onEnd = vi.fn();
    showBreakReminder({ state, now: 0, onKeep, onEnd, ...over });
    return { onKeep, onEnd };
  };

  it('says how much of the break is left', () => {
    remind({ now: 10 * 60_000 });
    expect(shadow().textContent).toContain('5 minutes left');
  });

  it('reads sensibly with a minute to go', () => {
    remind({ now: 14 * 60_000 + 30_000 });
    expect(shadow().textContent).toContain('1 minute left');
  });

  it('does not claim time that has run out', () => {
    remind({ now: 15 * 60_000 });
    expect(shadow().textContent).toContain('just about run out');
  });

  it('offers both ways out on equal terms', () => {
    // The user already agreed to this break, so the job is to remind, not to
    // argue — there is no withheld button here.
    remind();
    const buttons = [...shadow().querySelectorAll('button')];
    expect(buttons).toHaveLength(2);
    expect(buttons.every((b) => !b.disabled)).toBe(true);
  });

  it('keeps the break', () => {
    const { onKeep, onEnd } = remind();
    buttonLabelled(/Keep the break/).click();
    expect(onKeep).toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
    expect(isOverlayShowing()).toBe(false);
  });

  it('ends the break when that is what the user wants', () => {
    // A legitimate answer, recorded as one rather than treated as a failure.
    const { onKeep, onEnd } = remind();
    buttonLabelled(/End it/).click();
    expect(onEnd).toHaveBeenCalled();
    expect(onKeep).not.toHaveBeenCalled();
  });

  it('pauses the reel behind it', () => {
    const video = document.createElement('video');
    const pause = vi.fn();
    video.pause = pause;
    document.body.append(video);
    remind();
    expect(pause).toHaveBeenCalled();
  });

  it('does not stack on top of an interruption already showing', () => {
    showOverlay({ level: 'overlay', category: 'sad', streak: 12, onDismiss: vi.fn() });
    remind();
    expect(document.querySelectorAll('#reel-interrupt')).toHaveLength(1);
    // The interruption is the one on screen, not the reminder.
    expect(shadow().textContent).toContain('locked onto one thing');
  });
});

describe('the prompt can be escaped with a keyboard', () => {
  // role="dialog" + aria-modal="true" are promises. Before this the overlay
  // kept neither: Escape did nothing, and Tab walked straight out of the
  // dialog into the Instagram page sitting behind an opaque scrim, where a
  // keyboard user was operating content they could not see. This is the most
  // intrusive screen the extension has and the one a user most needs a way
  // out of.
  const press = (key, target) =>
    (target ?? document).dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, composed: true }),
    );

  it('closes on Escape, and reports it the same way the button does', () => {
    const onDismiss = show();
    press('Escape');
    expect(isOverlayShowing()).toBe(false);
    // Escaping is not accepting. It is the same choice as "keep scrolling".
    expect(onDismiss).toHaveBeenCalledWith('bypassed');
  });

  it('holds Escape for as long as the block level withholds its button', () => {
    // Otherwise Escape is a keyboard bypass of the one rung whose entire
    // point is the delay, and the block level would be mouse-only friction.
    const onDismiss = show({ level: 'block' });
    press('Escape');
    expect(isOverlayShowing()).toBe(true);
    expect(onDismiss).not.toHaveBeenCalled();

    vi.advanceTimersByTime(10_000);
    press('Escape');
    expect(isOverlayShowing()).toBe(false);
    expect(onDismiss).toHaveBeenCalledWith('bypassed');
  });

  it('keeps Tab inside the dialog', () => {
    show();
    const buttons = [...shadow().querySelectorAll('button')];
    const last = buttons[buttons.length - 1];
    last.focus();

    press('Tab', last);

    // Wrapped to the first button rather than escaping to the page behind.
    expect(shadow().activeElement).toBe(buttons[0]);
  });

  it('wraps backwards too', () => {
    show();
    const buttons = [...shadow().querySelectorAll('button')];
    buttons[0].focus();

    buttons[0].dispatchEvent(
      new KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey: true,
        bubbles: true,
        composed: true,
      }),
    );

    expect(shadow().activeElement).toBe(buttons[buttons.length - 1]);
  });

  it('skips the withheld button while it is still disabled', () => {
    // A focus trap that parks focus on a disabled control is its own trap.
    show({ level: 'block' });
    const buttons = [...shadow().querySelectorAll('button')];
    const take = buttons[0];
    take.focus();

    press('Tab', take);

    expect(shadow().activeElement).toBe(take);
  });

  it('stops listening once it is gone', () => {
    const onDismiss = show();
    hideOverlay();
    press('Escape');
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('lets the break reminder go too', () => {
    const onKeep = vi.fn();
    const onEnd = vi.fn();
    showBreakReminder({
      state: { startedAt: 0, endsAt: 900_000, interventionId: 'i1' },
      now: 0,
      onKeep,
      onEnd,
    });

    press('Escape');

    expect(isOverlayShowing()).toBe(false);
    // Escaping a reminder is keeping the break, not ending it — the user
    // already asked for it, and dismissing a reminder is not a retraction.
    expect(onKeep).toHaveBeenCalled();
    expect(onEnd).not.toHaveBeenCalled();
  });
});

it('closes only the break reminder on expiry or a remote end', () => {
  const state = { interventionId: 'break', startedAt: 0, endsAt: 120000 };
  const show = () => showBreakReminder({ state, now: 1, onKeep() {}, onEnd() {} });
  show();
  syncBreakReminder(state, 90000);
  expect(shadow().textContent).toContain('1 minute left');
  syncBreakReminder(state, 120000);
  expect(isOverlayShowing()).toBe(false);
  show();
  syncBreakReminder(null, 2);
  expect(isOverlayShowing()).toBe(false);
});
