/**
 * Korrektur mit Adresse. Anlass (2026-12-09): Feratel nannte für das
 * Neujahrswunschkonzert im Kulturzentrum Mureck „Austraße 7", das Haus steht
 * am Lorberplatz 4. Die Korrektur trug bis dahin nur Position, Name und PLZ;
 * die Adresse der Quelle kam mit jedem stündlichen Sync zurück.
 */
import { describe, it, expect } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { resolveEventLocation, type CorrectionEvidence } from '@/lib/location/resolver';
import { pickCorrections, type CorrectionRow } from '@/lib/location/evidence';
import { locationBasisHash } from '@/lib/location/conservative-resolution';
import { inputFromStoredRow, reResolveStoredEvents, type StoredEventLocationRow } from '@/lib/location/re-resolve';
import { toSupabaseRow } from '@/lib/db/supabase-sync';
import type { ScrapedEvent } from '@/types/events';

const event = {
  source_name: 'feratel-deskline',
  source_id: 'feratel-x:2027-01-05',
  source_url: 'https://example.at/konzert',
  title: 'Neujahrswunschkonzert der Grenzlandtrachtenkapelle Mureck 2027',
  start_date: '2027-01-05T18:30:00.000Z',
  location_name: 'Kulturzentrum Mureck',
  address: 'Austraße 7',
  postal_code: '8480',
  city: 'Mureck',
  bundesland: 'steiermark',
  country: 'AT',
  latitude: 46.7070587,
  longitude: 15.7747904,
  coords_precision: 'venue',
} as ScrapedEvent;

type SyncedRow = StoredEventLocationRow & { location_resolution: { reasons: string[]; address?: string | null } };
const KEY = `${event.source_name}::${event.source_id}`;

function synced(existing?: SyncedRow, evidence: Parameters<typeof toSupabaseRow>[4] = { correctionsLoaded: true, complete: true }): SyncedRow {
  const map = new Map();
  if (existing) {
    map.set(KEY, { ...existing, stored_address_override: existing.location_resolution?.address ?? null });
  }
  const row = toSupabaseRow(event, map, new Map(), undefined, evidence).row as unknown as SyncedRow;
  return { ...row, id: 'ev-1', updated_at: '2026-12-09T09:00:00Z' };
}

function correctionFor(row: StoredEventLocationRow): CorrectionEvidence {
  return {
    id: 'c-1', latitude: 46.7067323, longitude: 15.7746012, precision: 'building', venue_id: null,
    location_name: null, postal_code: null, address: 'Lorberplatz 4',
    basis_hash: locationBasisHash(inputFromStoredRow(row)), corrected_by: 'admin:test',
  };
}

describe('Korrektur mit Adresse: Resolver und Auswahl', () => {
  it('die Entscheidung trägt die Adresse nur aus einer gültigen Korrektur', () => {
    const first = synced();
    const input = inputFromStoredRow(first);
    expect(resolveEventLocation(input, { correctionsLoaded: true }).address).toBeUndefined();
    expect(resolveEventLocation(input, { correction: correctionFor(first), correctionsLoaded: true }).address).toBe('Lorberplatz 4');
    // Verlegung: die Quelle nennt einen anderen Ort, die Korrektur gilt nicht mehr.
    const moved = resolveEventLocation({ ...input, location_name: 'Stadtpfarrkirche Mureck' }, { correction: correctionFor(first), correctionsLoaded: true });
    expect(moved.address).toBeUndefined();
    expect(moved.reasons).toContain('correction_stale:c-1');
  });

  it('pickCorrections liest die Adresse, leere Angaben zählen nicht', () => {
    const row = (id: string, scope_id: string, after: Record<string, unknown>): CorrectionRow => ({
      id, scope_id, before: null, after: { latitude: 46.7, longitude: 15.77, ...after },
      corrected_by: 'admin:x', valid_from: '2026-12-01T00:00:00Z', valid_to: null, created_at: '2026-12-01T00:00:00Z',
    });
    const m = pickCorrections([row('a', 'e1', { address: ' Lorberplatz 4 ' }), row('b', 'e2', { address: '  ' }), row('c', 'e3', {})], new Date('2026-12-09T12:00:00Z'));
    expect(m.get('e1')?.address).toBe('Lorberplatz 4');
    expect(m.get('e2')?.address).toBeNull();
    expect(m.get('e3')?.address).toBeNull();
  });
});

describe('Korrektur mit Adresse: Sync', () => {
  it('die korrigierte Adresse übersteht die nächste Lieferung der Quelle', () => {
    const first = synced();
    expect(first.address).toBe('Austraße 7');
    const next = synced(first, { correction: correctionFor(first), correctionsLoaded: true, complete: true });
    expect(next.address).toBe('Lorberplatz 4');
    expect(next.address_raw).toBe('Austraße 7');
    expect(next.latitude).toBe(46.7067323);
    expect(next.geocoding_confidence).toBe('manual');
    expect(next.location_resolution.address).toBe('Lorberplatz 4');
    // Der Quellenstand ist derselbe geblieben: auch die übernächste Lieferung hält.
    const again = synced(next, { correction: correctionFor(first), correctionsLoaded: true, complete: true });
    expect(again.address).toBe('Lorberplatz 4');
    expect(again.location_resolution.reasons.filter(r => r.startsWith('correction_stale'))).toEqual([]);
  });

  it('endet die Korrektur, kehrt die Adresse der Quelle zurück', () => {
    const first = synced();
    const corrected = synced(first, { correction: correctionFor(first), correctionsLoaded: true, complete: true });
    const after = synced(corrected);
    expect(after.address).toBe('Austraße 7');
    expect(after.location_resolution.address).toBeUndefined();
  });

  it('ohne gelesene Korrekturtabelle bleibt die korrigierte Adresse stehen', () => {
    const first = synced();
    const corrected = synced(first, { correction: correctionFor(first), correctionsLoaded: true, complete: true });
    const after = synced(corrected, { correctionsLoaded: false, complete: false });
    expect(after.address).toBe('Lorberplatz 4');
  });
});

function fakeClient(corrections: CorrectionRow[], writes: Array<Record<string, unknown>>): SupabaseClient {
  return {
    from(table: string) {
      let payload: Record<string, unknown> | null = null;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const b: any = new Proxy({}, {
        get(_t, prop) {
          if (prop === 'then') {
            return (resolve: (v: unknown) => void) => {
              if (table === 'events' && payload) {
                writes.push(payload);
                resolve({ data: [{ id: 'ev-1' }], error: null });
              } else {
                resolve({ data: table === 'event_location_corrections' ? corrections : [], error: null });
              }
            };
          }
          if (prop === 'update') return (p: Record<string, unknown>) => { payload = p; return b; };
          return () => b;
        },
      });
      return b;
    },
  } as unknown as SupabaseClient;
}

describe('Korrektur mit Adresse: Neu-Entscheidung im Bestand', () => {
  const first = synced();
  const dbRow = (): CorrectionRow => ({
    id: 'c-1', scope_id: 'ev-1',
    before: { location_basis_hash: locationBasisHash(inputFromStoredRow(first)) },
    after: { latitude: 46.7067323, longitude: 15.7746012, precision: 'building', address: 'Lorberplatz 4' },
    corrected_by: 'admin:test', valid_from: '2026-10-01T00:00:00Z', valid_to: null, created_at: '2026-10-01T00:00:00Z',
  });

  it('schreibt Position und Adresse der Korrektur in die Zeile', async () => {
    const writes: Array<Record<string, unknown>> = [];
    const [res] = await reResolveStoredEvents(fakeClient([dbRow()], writes), [first], { phase: 'test' });
    expect(res.written).toBe(true);
    expect(writes[0].address).toBe('Lorberplatz 4');
    expect(writes[0].latitude).toBe(46.7067323);
    expect((writes[0].location_resolution as { address?: string }).address).toBe('Lorberplatz 4');
  });

  it('steht alles schon so in der Zeile, wird nicht geschrieben', async () => {
    const corrected = synced(first, { correction: correctionFor(first), correctionsLoaded: true, complete: true });
    const writes: Array<Record<string, unknown>> = [];
    const [res] = await reResolveStoredEvents(fakeClient([dbRow()], writes), [corrected], { phase: 'test' });
    expect(res.skipped_reason).toBe('unchanged');
    expect(writes).toHaveLength(0);
  });

  it('nach dem Ende der Korrektur steht wieder die Adresse der Quelle', async () => {
    const corrected = synced(first, { correction: correctionFor(first), correctionsLoaded: true, complete: true });
    const writes: Array<Record<string, unknown>> = [];
    await reResolveStoredEvents(fakeClient([], writes), [corrected], { phase: 'test' });
    expect(writes[0].address).toBe('Austraße 7');
    expect((writes[0].location_resolution as { address?: string }).address).toBeUndefined();
  });
});
