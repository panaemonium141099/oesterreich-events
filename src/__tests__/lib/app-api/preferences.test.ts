import { describe, expect, it } from 'vitest';
import { DEFAULT_NEAR_CONFIG } from '@/lib/app-api/near';
import { parsePreferencesPatch, preferencesFromRow } from '@/lib/app-api/preferences';

const config = DEFAULT_NEAR_CONFIG;

describe('preferencesFromRow', () => {
  it('ohne Zeile: Standardwerte', () => {
    expect(preferencesFromRow(null, config)).toEqual({
      home: null,
      radiusKm: 15,
      interests: [],
      personalized: true,
      trackingConsent: null,
      trackingConsentAt: null,
      updatedAt: null,
    });
  });
});

describe('parsePreferencesPatch', () => {
  it('Heimatort über die Orts-ID: Name und Mittelpunkt vom Server', () => {
    expect(parsePreferencesPatch({ home: { placeId: 'g:10101', name: 'Falsch', lat: 1, lng: 1 } }, config)).toEqual({
      patch: { home_place_id: 'g:10101', home_name: 'Eisenstadt', home_lat: 47.84667, home_lng: 16.524897 },
    });
  });

  it('Heimatort über eine Position: gespeichert wird die Gemeinde, nicht der Standort', () => {
    const r = parsePreferencesPatch({ home: { lat: 47.8401, lng: 16.5302 } }, config);
    expect(r).toEqual({ patch: { home_place_id: 'g:10101', home_name: 'Eisenstadt', home_lat: 47.84667, home_lng: 16.524897 } });
  });

  it('home: null löscht den Heimatort', () => {
    expect(parsePreferencesPatch({ home: null }, config)).toEqual({
      patch: { home_place_id: null, home_name: null, home_lat: null, home_lng: null },
    });
  });

  it('Interessen werden zu Kategorien der Taxonomie', () => {
    expect(parsePreferencesPatch({ interests: ['music', 'Musik', 'Märkte & Feste'], personalized: false }, config)).toEqual({
      patch: { interests: ['Musik', 'Märkte & Feste'], personalized: false },
    });
  });

  it('weist Unsinn ab', () => {
    expect(parsePreferencesPatch({ interests: ['Quidditch'] }, config)).toHaveProperty('error');
    expect(parsePreferencesPatch({ radiusKm: 0 }, config)).toHaveProperty('error');
    expect(parsePreferencesPatch({ radiusKm: 500 }, config)).toHaveProperty('error');
    expect(parsePreferencesPatch({ home: { placeId: 'g:99999' } }, config)).toHaveProperty('error');
    expect(parsePreferencesPatch({ home: { lat: 52.5, lng: 13.4 } }, config)).toHaveProperty('error');
    expect(parsePreferencesPatch({ personalized: 'ja' }, config)).toHaveProperty('error');
    expect(parsePreferencesPatch({}, config)).toHaveProperty('error');
    expect(parsePreferencesPatch(null, config)).toHaveProperty('error');
  });
});

describe('Zustimmung zum Tracking', () => {
  it('ohne Zeile: noch nicht gefragt', () => {
    expect(preferencesFromRow(null, config)).toMatchObject({ trackingConsent: null, trackingConsentAt: null });
  });

  it('PATCH setzt Antwort und Zeitpunkt, nur boolesch', () => {
    const r = parsePreferencesPatch({ trackingConsent: false }, config);
    expect(r).toMatchObject({ patch: { tracking_consent: false } });
    expect('patch' in r && typeof r.patch.tracking_consent_at).toBe('string');
    expect(parsePreferencesPatch({ trackingConsent: 'ja' }, config)).toHaveProperty('error');
  });
});
