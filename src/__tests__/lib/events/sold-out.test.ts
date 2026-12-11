import { describe, it, expect } from 'vitest';
import { PRICE_FLAGS } from '@/lib/category-classifier/enrichment-taxonomy';
import { SOLD_OUT_FLAG, isSoldOut, mergePriceFlags } from '@/lib/events/sold-out';

describe('Kennzeichen „ausverkauft"', () => {
  it('steht im Vokabular der Taxonomie', () => {
    // sold-out.ts führt den Wert ohne Import der Taxonomie (Bundle der
    // Eventseite); hier bleibt er an sie gebunden.
    expect((PRICE_FLAGS as readonly string[]).includes(SOLD_OUT_FLAG)).toBe(true);
  });

  it('isSoldOut liest nur das Kennzeichen', () => {
    expect(isSoldOut({ price_flags: ['spende-erbeten', 'ausverkauft'] })).toBe(true);
    expect(isSoldOut({ price_flags: ['freier-eintritt'] })).toBe(false);
    expect(isSoldOut({ price_flags: null })).toBe(false);
    expect(isSoldOut({})).toBe(false);
  });
});

describe('mergePriceFlags (Sync)', () => {
  it('ohne Kennzeichen der Quelle bleiben die gespeicherten', () => {
    expect(mergePriceFlags(undefined, ['abendkasse'])).toEqual(['abendkasse']);
    expect(mergePriceFlags([], ['abendkasse', 'ausverkauft'])).toEqual(['abendkasse', 'ausverkauft']);
    expect(mergePriceFlags(null, null)).toEqual([]);
  });

  it('Kennzeichen der Quelle ersetzen die gespeicherten', () => {
    expect(mergePriceFlags(['barrierefrei'], ['freier-eintritt'])).toEqual(['barrierefrei']);
  });

  it('die Meldung des Veranstalters übersteht eine Quelle mit eigenen Kennzeichen', () => {
    // Feratel liefert stündlich eigene Kennzeichen; ohne diese Regel wäre
    // „ausverkauft" nach dem nächsten Lauf wieder weg.
    expect(mergePriceFlags(['barrierefrei'], ['freier-eintritt', 'ausverkauft'])).toEqual(['barrierefrei', 'ausverkauft']);
    expect(mergePriceFlags(['ausverkauft'], ['ausverkauft'])).toEqual(['ausverkauft']);
  });
});
