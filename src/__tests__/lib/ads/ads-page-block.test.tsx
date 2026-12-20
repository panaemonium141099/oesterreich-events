import { afterEach, describe, expect, it } from 'vitest';
import { act, render } from '@testing-library/react';
import { blockAdsOnPage, resetAdsPageBlock, useAdsBlockedOnPage } from '@/lib/ads/ads-page-block';
import { NoAdsOnPage } from '@/components/Ads/NoAdsOnPage';

/**
 * Anzeigenfreie Seiten (2026-12-20): Eventseiten nach dem Termin tragen eine
 * Marke, und solange sie steht, laedt das Layout adsbygoogle.js nicht.
 */

function Probe() {
  return <span data-testid="probe">{useAdsBlockedOnPage() ? 'blocked' : 'free'}</span>;
}

describe('ads-page-block', () => {
  afterEach(() => resetAdsPageBlock());

  it('ohne Marke ist die Seite frei', () => {
    const { getByTestId } = render(<Probe />);
    expect(getByTestId('probe').textContent).toBe('free');
  });

  it('die Marke sperrt, ihr Abbau gibt wieder frei, und das Layout bekommt beides mit', () => {
    const { getByTestId } = render(<Probe />);
    let release = () => {};
    act(() => { release = blockAdsOnPage(); });
    expect(getByTestId('probe').textContent).toBe('blocked');
    act(() => release());
    expect(getByTestId('probe').textContent).toBe('free');
  });

  it('zwei Marken: erst der Abbau der zweiten gibt frei, doppelter Abbau zaehlt einmal', () => {
    const { getByTestId } = render(<Probe />);
    let a = () => {};
    let b = () => {};
    act(() => { a = blockAdsOnPage(); b = blockAdsOnPage(); });
    act(() => { a(); a(); });
    expect(getByTestId('probe').textContent).toBe('blocked');
    act(() => b());
    expect(getByTestId('probe').textContent).toBe('free');
  });

  it('NoAdsOnPage sperrt, solange es eingehaengt ist, und steht als Marke im HTML', () => {
    const { getByTestId, rerender, container } = render(
      <>
        <Probe />
        <NoAdsOnPage />
      </>,
    );
    expect(getByTestId('probe').textContent).toBe('blocked');
    expect(container.querySelector('[data-lt-no-ads]')).not.toBeNull();

    rerender(<Probe />);
    expect(getByTestId('probe').textContent).toBe('free');
  });

  it('die Marke im HTML gilt schon, bevor die Seite hydriert ist', () => {
    // Das Layout kann vor dem Seiteninhalt hydrieren: der Zaehler steht dann
    // noch auf null, das Element des Servers ist aber schon im Dokument.
    const marker = document.createElement('span');
    marker.setAttribute('data-lt-no-ads', '');
    document.body.appendChild(marker);
    try {
      const { getByTestId } = render(<Probe />);
      expect(getByTestId('probe').textContent).toBe('blocked');
    } finally {
      marker.remove();
    }
  });
});
