import { describe, expect, it } from 'vitest';
import { MAX_DWELL_SECONDS, MAX_SIGNALS_PER_BATCH, parseSignals } from '@/lib/app-api/signals';

const A = '0b6e1c2a-1111-4000-8000-000000000001';
const B = '0b6e1c2a-2222-4000-8000-000000000002';

describe('parseSignals', () => {
  it('formt jedes Ereignis in eine Zeile um', () => {
    const r = parseSignals({
      consent: true,
      deviceId: 'dev_12345678',
      events: [
        { type: 'event_impression', eventIds: [A, B, A, 'kaputt'], section: 'near-today' },
        { type: 'event_open', eventId: A, section: 'for-you', at: '2026-11-30T10:00:00Z' },
        { type: 'event_dwell', eventId: A, seconds: 99999 },
        { type: 'event_hide', eventId: B, section: 'popular' },
      ],
    });
    expect(r).toEqual({
      consent: true,
      deviceId: 'dev_12345678',
      skipped: 0,
      hiddenEventIds: [B],
      rows: [
        { event_type: 'event_impression', event_data: { eventIds: [A, B], section: 'near-today', source: 'app' } },
        { event_type: 'event_open', event_data: { eventId: A, section: 'for-you', at: '2026-11-30T10:00:00.000Z', source: 'app' } },
        { event_type: 'event_dwell', event_data: { eventId: A, seconds: MAX_DWELL_SECONDS, source: 'app' } },
        { event_type: 'event_hide', event_data: { eventId: B, section: 'popular', source: 'app' } },
      ],
    });
  });

  it('ein kaputtes Ereignis kostet nur sich selbst', () => {
    const r = parseSignals({ events: [{ type: 'event_open' }, { type: 'quatsch', eventId: A }, { type: 'event_open', eventId: A }] });
    expect(r).toMatchObject({ skipped: 2, rows: [{ event_type: 'event_open' }] });
  });

  it('ohne ausdrückliches consent: true gilt keine Zustimmung', () => {
    expect(parseSignals({ events: [] })).toMatchObject({ consent: false });
    expect(parseSignals({ consent: 'ja', events: [] })).toMatchObject({ consent: false });
  });

  it('weist kaputte Stapel ab', () => {
    expect(parseSignals({ events: 'x' })).toHaveProperty('error');
    expect(parseSignals({ deviceId: 'x y', events: [] })).toHaveProperty('error');
    expect(parseSignals({ events: Array(MAX_SIGNALS_PER_BATCH + 1).fill({ type: 'event_open', eventId: A }) })).toHaveProperty('error');
  });
});
