import { describe, expect, it } from 'vitest';
import { placeById, reversePlace, searchPlaces } from '@/lib/app-api/places';

describe('searchPlaces', () => {
  it('PLZ: die Hauptgemeinde zuerst', () => {
    const [first] = searchPlaces('7000');
    expect(first).toMatchObject({ id: 'g:10101', kind: 'gemeinde', name: 'Eisenstadt', plz: '7000', bundesland: 'burgenland' });
    expect(first.label).toBe('Eisenstadt · Burgenland');
  });

  it('Name: genauer Treffer vor Wortanfang, Gemeinde vor Bezirk', () => {
    const results = searchPlaces('Neusiedl am See', 5);
    expect(results[0]).toMatchObject({ kind: 'gemeinde', name: 'Neusiedl am See' });
    expect(results.some(p => p.kind === 'bezirk' && p.name === 'Bezirk Neusiedl am See')).toBe(true);
  });

  it('St. und Sankt sind gleich, Umlaute egal', () => {
    expect(searchPlaces('St. Pölten')[0].name).toBe('St. Pölten');
    expect(searchPlaces('sankt poelten')[0].name).toBe('St. Pölten');
  });

  it('kurze und leere Anfragen liefern nichts', () => {
    expect(searchPlaces('')).toEqual([]);
    expect(searchPlaces('a')).toEqual([]);
  });

  it('Bezirks-Mittelpunkt liegt im Bundesland', () => {
    const bezirk = searchPlaces('Oberwart', 10).find(p => p.kind === 'bezirk')!;
    expect(bezirk.bundesland).toBe('burgenland');
    expect(placeById(bezirk.id)).toEqual(bezirk);
  });
});

describe('reversePlace', () => {
  it('Position zur nächsten Gemeinde', () => {
    expect(reversePlace(47.8467, 16.5249)).toMatchObject({ name: 'Eisenstadt', id: 'g:10101' });
  });

  it('außerhalb Österreichs keine Gemeinde', () => {
    expect(reversePlace(52.52, 13.405)).toBeNull();
  });
});
