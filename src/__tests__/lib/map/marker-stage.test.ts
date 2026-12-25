import { describe, expect, it } from 'vitest';
import { markerStages, type MarkerSpot } from '@/lib/map/marker-stage';

const spot = (id: string, x: number, extra: Partial<MarkerSpot> = {}): MarkerSpot =>
  ({ id, x, y: 300, titled: true, labelled: true, rank: 0, ...extra });

describe('markerStages', () => {
  it('zeigt Karten erst ganz nah', () => {
    expect(markerStages([spot('a', 0)], 14).get('a')).toBe('pill');
    expect(markerStages([spot('a', 0)], 15).get('a')).toBe('card');
  });
  it('gibt dem wichtigeren Event den Platz', () => {
    const stages = markerStages([spot('a', 0), spot('b', 140, { rank: 5 })], 16);
    expect(stages.get('b')).toBe('card');
    expect(stages.get('a')).toBe('pill');
  });
  it('macht ohne Beschriftung einen Punkt', () => {
    expect(markerStages([spot('a', 0, { titled: false, labelled: false })], 16).get('a')).toBe('dot');
  });
  it('zeigt Anzeigen auf jeder Stufe als Karte', () => {
    expect(markerStages([spot('a', 0, { promoted: true })], 9).get('a')).toBe('card');
  });
  it('hängt nicht von der Reihenfolge ab', () => {
    const spots = [spot('a', 0), spot('b', 20), spot('c', 200)];
    expect(markerStages([...spots].reverse(), 14)).toEqual(new Map(markerStages(spots, 14)));
  });
});
