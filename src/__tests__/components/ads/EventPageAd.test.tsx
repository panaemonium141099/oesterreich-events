import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';

/**
 * EventPageAd (2026-12-20): auf vergangenen Terminen keine Anzeige und kein
 * AdSense-Skript. Vom 10. bis 15.12.2026 lagen 45 % der Anzeigen-Abrufe der
 * Eventseiten auf Terminen, die vorbei waren.
 */

vi.mock('@/components/Ads/AdSlot', () => ({
  AdSlot: ({ slot }: { slot: string }) => <div data-testid="adslot" data-slot={slot} />,
}));

import { EventPageAd } from '@/components/Ads/EventPageAd';

describe('EventPageAd', () => {
  it('kommender Termin: die Flaeche mit der Slot-ID, keine Sperrmarke', () => {
    const { container, getByTestId } = render(<EventPageAd isPast={false} slot="9914836819" />);
    expect(getByTestId('adslot')).toHaveAttribute('data-slot', '9914836819');
    expect(container.querySelector('[data-lt-no-ads]')).toBeNull();
  });

  it('Termin vorbei: keine Flaeche, dafuer die Marke, die auch das Skript zurueckhaelt', () => {
    const { container, queryByTestId } = render(<EventPageAd isPast slot="9914836819" />);
    expect(queryByTestId('adslot')).toBeNull();
    expect(container.querySelector('[data-lt-no-ads]')).not.toBeNull();
  });
});
