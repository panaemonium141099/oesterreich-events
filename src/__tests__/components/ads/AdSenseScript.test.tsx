import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, fireEvent, act } from '@testing-library/react';

/**
 * AdSenseScript laedt adsbygoogle.js erst nach einer echten Nutzergeste
 * (2026-12-10). Vorher lud jede Seitenladung das Skript: eine Welle echter
 * Chromium-Browser ueber Residential-Proxys (43 % aller Pageviews, loeste
 * Cloudflares Klick-Challenge) erschien so in AdSense als Seitenaufruf.
 */

let adsAllowed: boolean | null = true;
vi.mock('@/lib/ads/ads-allowed', () => ({ useAdsAllowed: () => adsAllowed }));

// next/script haengt das Skript ausserhalb des React-Baums ein; hier zaehlt
// nur, ob die Komponente es ueberhaupt rendert.
vi.mock('next/script', () => ({
  default: ({ src, id, strategy }: { src?: string; id?: string; strategy?: string }) => (
    <span data-testid="script" data-id={id} data-src={src} data-strategy={strategy} />
  ),
}));

async function loadAdSenseScript() {
  // Die Env-Schalter werden beim Modul-Load in Konstanten gelesen.
  vi.resetModules();
  const mod = await import('@/components/Ads/AdSenseScript');
  return mod.AdSenseScript;
}

/** Ein Ereignis, wie es der Browser selbst erzeugt: isTrusted = true. */
function trusted(type: string) {
  const ev = new Event(type, { bubbles: true });
  Object.defineProperty(ev, 'isTrusted', { value: true });
  window.dispatchEvent(ev);
}

const script = (c: HTMLElement) => c.querySelector('[data-testid="script"]');

describe('AdSenseScript — adsbygoogle.js nur fuer Menschen', () => {
  beforeEach(() => {
    adsAllowed = true;
    vi.stubEnv('NEXT_PUBLIC_ADS_ENABLED', 'true');
    vi.stubEnv('NEXT_PUBLIC_ADSENSE_CLIENT_ID', 'ca-pub-test');
    Object.defineProperty(navigator, 'webdriver', { value: false, configurable: true });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it('reine Seitenladung: kein Skript, auch nicht nach Wartezeit', async () => {
    vi.useFakeTimers();
    const AdSenseScript = await loadAdSenseScript();
    const { container } = render(<AdSenseScript />);

    act(() => { vi.advanceTimersByTime(60_000); });

    expect(script(container)).toBeNull();
  });

  it('nach einer echten Geste laedt das Skript mit der Konto-ID', async () => {
    const AdSenseScript = await loadAdSenseScript();
    const { container } = render(<AdSenseScript />);

    act(() => trusted('touchstart'));

    expect(script(container)).toHaveAttribute(
      'data-src',
      'https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=ca-pub-test',
    );
    // Nicht "lazyOnload": das wartet auf requestIdleCallback ohne Zeitgrenze,
    // gemessen blieb das Skript 26 s nach der Geste aus.
    expect(script(container)).toHaveAttribute('data-strategy', 'afterInteractive');
  });

  it('synthetische Ereignisse und programmatisches Scrollen laden nichts', async () => {
    const AdSenseScript = await loadAdSenseScript();
    const { container } = render(<AdSenseScript />);

    fireEvent.wheel(window);
    fireEvent.pointerDown(window);
    fireEvent.keyDown(window, { key: 'ArrowDown' });
    fireEvent.scroll(window);

    expect(script(container)).toBeNull();
  });

  it('unter Automation (navigator.webdriver) nie', async () => {
    Object.defineProperty(navigator, 'webdriver', { value: true, configurable: true });
    const AdSenseScript = await loadAdSenseScript();
    const { container } = render(<AdSenseScript />);

    act(() => trusted('wheel'));

    expect(script(container)).toBeNull();
  });

  it('werbefreier Account: auch nach der Geste kein Skript', async () => {
    adsAllowed = false;
    const AdSenseScript = await loadAdSenseScript();
    const { container } = render(<AdSenseScript />);

    act(() => trusted('wheel'));

    expect(script(container)).toBeNull();
  });

  it('anzeigenfreie Seite (Termin vorbei): auch nach der Geste kein Skript, nach dem Seitenwechsel schon', async () => {
    const AdSenseScript = await loadAdSenseScript();
    // Dieselbe Modulinstanz wie die Komponente (resetModules in loadAdSenseScript).
    const { NoAdsOnPage } = await import('@/components/Ads/NoAdsOnPage');
    const { container, rerender } = render(
      <>
        <AdSenseScript />
        <NoAdsOnPage />
      </>,
    );

    act(() => trusted('wheel'));
    expect(script(container)).toBeNull();

    // Wechsel auf eine Seite ohne Marke: die Geste gilt weiter.
    rerender(<AdSenseScript />);
    expect(script(container)).not.toBeNull();
  });

  it('mit dem Skript haengt die Klickmessung ein, ohne Skript nicht', async () => {
    const AdSenseScript = await loadAdSenseScript();
    const added = vi.spyOn(window, 'addEventListener');
    const { unmount } = render(<AdSenseScript />);
    const pagehide = () => added.mock.calls.filter(([type]) => type === 'pagehide').length;

    expect(pagehide()).toBe(0);
    act(() => trusted('wheel'));
    expect(pagehide()).toBe(1);

    unmount();
    added.mockRestore();
  });

  it('ohne Schalter nie', async () => {
    vi.stubEnv('NEXT_PUBLIC_ADS_ENABLED', 'false');
    const AdSenseScript = await loadAdSenseScript();
    const { container } = render(<AdSenseScript />);

    act(() => trusted('wheel'));

    expect(script(container)).toBeNull();
  });
});
