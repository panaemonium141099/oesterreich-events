import { describe, expect, it } from 'vitest';
import { buildUnderstoodChips } from '@/components/Discover/v4/smart-chips';
import { dropsOf, hasDrops, normalizeWithout, withoutSignals } from '@/lib/search/smart-without';

describe('normalizeWithout', () => {
  it('lässt nur bekannte Schlüssel durch, sortiert und ohne Dubletten', () => {
    expect(normalizeWithout(['ort', ' price ', 'ort', 'date:weekend', 'category:Musik', 'irgendwas', 7, null, 'category:'])).toEqual([
      'category:Musik',
      'date:weekend',
      'ort',
      'price',
    ]);
  });

  it('macht aus allem anderen eine leere Liste', () => {
    for (const raw of [undefined, null, 'ort', { ort: true }, 3]) expect(normalizeWithout(raw)).toEqual([]);
  });

  it('begrenzt Länge und Anzahl', () => {
    expect(normalizeWithout([`category:${'x'.repeat(100)}`])).toEqual([]);
    expect(normalizeWithout(Array.from({ length: 40 }, (_, i) => `category:K${i}`))).toHaveLength(12);
  });
});

describe('dropsOf', () => {
  it('ordnet jeden Chip-Schlüssel seiner Angabe zu', () => {
    const drops = dropsOf(['date:weekday:samstag', 'month:2026-12', 'price', 'ort', 'setting', 'content', 'category:Musik']);
    expect(drops).toMatchObject({ date: true, price: true, ort: true, setting: true, content: true });
    expect([...drops.categories]).toEqual(['Musik']);
    expect(hasDrops(drops)).toBe(true);
  });

  it('ist ohne Schlüssel leer', () => {
    expect(hasDrops(dropsOf(undefined))).toBe(false);
    expect(hasDrops(dropsOf(['unbekannt']))).toBe(false);
  });
});

describe('withoutSignals', () => {
  const signals = [
    'location:district:graz (stadt)',
    'location:bundesland:steiermark',
    'weekday:samstag',
    'price:günstig',
    'intent:ai',
    'category:Musik',
    'location:gemeinde:8010-graz',
    'radius:20km',
  ];

  it('nimmt nur die Signale der entfernten Angabe heraus', () => {
    expect(withoutSignals(signals, dropsOf(['date:weekday:samstag']))).toEqual(signals.filter(s => s !== 'weekday:samstag'));
    expect(withoutSignals(signals, dropsOf(['price']))).toEqual(signals.filter(s => s !== 'price:günstig'));
    expect(withoutSignals(signals, dropsOf(['ort']))).toEqual(['weekday:samstag', 'price:günstig', 'intent:ai', 'category:Musik']);
    expect(withoutSignals(signals, dropsOf([]))).toEqual(signals);
  });

  it('erkennt jede Form eines Zeitraums', () => {
    const dates = ['today', 'tomorrow', 'weekend', 'weekday:freitag', 'date:2026-12-24', 'month:2026-12'];
    expect(withoutSignals([...dates, 'intent:fallback'], dropsOf(['date:today']))).toEqual(['intent:fallback']);
  });
});

describe('jeder „Verstanden“-Chip lässt sich über seinen Schlüssel entfernen', () => {
  it('kennt die Schlüssel, die buildUnderstoodChips vergibt', () => {
    const variants = [
      { signals: ['today', 'setting:indoor', 'category:Musik', 'category:Kultur & Bühne'], max_price_tier: 'gratis', location_bundesland: 'wien', content_types: ['event', 'activity'] },
      { signals: ['weekday:samstag', 'location:gemeinde:7000-eisenstadt'], max_price_tier: 'günstig', content_types: ['activity'] },
      { signals: ['date:2026-12-24'], location_district: 'graz (stadt)' },
      { signals: ['month:2026-12'] },
    ];
    for (const parsed of variants) {
      const chips = buildUnderstoodChips(parsed);
      expect(chips.length).toBeGreaterThan(0);
      for (const chip of chips) {
        expect(normalizeWithout([chip.key]), `Schlüssel ${chip.key}`).toEqual([chip.key]);
      }
    }
  });
});
