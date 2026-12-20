import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Klickmessung `ad_click` (2026-12-20): AdSense nennt Klicks nur als
 * Tagessumme. Welche Seite, welcher Block und wie kurz nach dem Erscheinen
 * der Anzeige, steht seither in analytics_events.
 */

const trackEvent = vi.fn();
vi.mock('@/lib/analytics', () => ({ trackEvent: (...args: unknown[]) => trackEvent(...args) }));

import { adClickData, installAdClickTracker } from '@/lib/ads/ad-click-tracker';

function adFrame(opts: { slot?: string; auto?: boolean } = {}) {
  const wrap = document.createElement('div');
  if (opts.auto) wrap.className = 'google-auto-placed';
  const ins = document.createElement('ins');
  ins.className = 'adsbygoogle';
  if (opts.slot) ins.setAttribute('data-ad-slot', opts.slot);
  const frame = document.createElement('iframe');
  ins.appendChild(frame);
  wrap.appendChild(ins);
  document.body.appendChild(wrap);
  return { wrap, ins, frame };
}

function focusOn(el: Element | null) {
  Object.defineProperty(document, 'activeElement', { value: el, configurable: true });
}

describe('adClickData', () => {
  afterEach(() => { document.body.innerHTML = ''; });

  it('eigener Block: Slot-ID, Platzierung manual, Zeit seit dem Laden der Anzeigen', () => {
    const { frame } = adFrame({ slot: '9914836819' });
    expect(adClickData(frame, 1_000, 3_450.4, 800)).toMatchObject({
      slot: '9914836819',
      placement: 'manual',
      ms_since_ads: 2450,
      viewport_h: 800,
    });
  });

  it('automatische Anzeige: ohne Slot-ID und im Behaelter von Google', () => {
    expect(adClickData(adFrame({ auto: true }).frame, 0, 10, 800)).toMatchObject({ slot: 'auto', placement: 'auto' });
    expect(adClickData(adFrame().frame, 0, 10, 800)).toMatchObject({ slot: 'auto', placement: 'auto' });
  });

  it('ein Rahmen ausserhalb einer Anzeige (Karte, Video, Buchungs-Widget) zaehlt nicht', () => {
    const frame = document.createElement('iframe');
    document.body.appendChild(frame);
    expect(adClickData(frame, 0, 10, 800)).toBeNull();
  });

  it('kein Rahmen im Fokus: nichts', () => {
    expect(adClickData(null, 0, 10, 800)).toBeNull();
    expect(adClickData(document.body, 0, 10, 800)).toBeNull();
  });
});

describe('installAdClickTracker', () => {
  let remove = () => {};

  beforeEach(() => {
    vi.useFakeTimers();
    trackEvent.mockClear();
    remove = installAdClickTracker();
  });

  afterEach(() => {
    remove();
    vi.useRealTimers();
    document.body.innerHTML = '';
    focusOn(document.body);
  });

  it('Fokus wandert in einen Anzeigenrahmen: genau ein ad_click', () => {
    const { frame } = adFrame({ slot: '9914836819' });
    focusOn(frame);

    window.dispatchEvent(new Event('blur'));
    vi.runAllTimers();
    // Derselbe Rahmen noch einmal (zurueck zur Seite, wieder hinein).
    window.dispatchEvent(new Event('blur'));
    vi.runAllTimers();

    expect(trackEvent).toHaveBeenCalledTimes(1);
    expect(trackEvent).toHaveBeenCalledWith('ad_click', expect.objectContaining({ slot: '9914836819', placement: 'manual' }));
  });

  it('Handy: die Anzeige oeffnet im selben Tab, es kommt nur pagehide', () => {
    const { frame } = adFrame({ auto: true });
    focusOn(frame);

    window.dispatchEvent(new Event('pagehide'));

    expect(trackEvent).toHaveBeenCalledWith('ad_click', expect.objectContaining({ slot: 'auto', placement: 'auto' }));
  });

  it('Fensterwechsel ohne Anzeige (anderer Tab, Adressleiste): kein Event', () => {
    focusOn(document.body);
    window.dispatchEvent(new Event('blur'));
    vi.runAllTimers();
    expect(trackEvent).not.toHaveBeenCalled();
  });

  it('nach dem Abbau wird nichts mehr gemessen', () => {
    const { frame } = adFrame({ slot: '1' });
    focusOn(frame);
    remove();
    window.dispatchEvent(new Event('blur'));
    vi.runAllTimers();
    expect(trackEvent).not.toHaveBeenCalled();
  });
});
