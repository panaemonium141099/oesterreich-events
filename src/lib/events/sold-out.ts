/**
 * Ausverkauft bzw. ausgebucht.
 *
 * Keine Quelle liefert das bisher. Der Betreiber setzt das Kennzeichen von
 * Hand in `events.price_flags`, wenn ein Veranstalter es meldet (erster Fall
 * 2026-12-11: Bühnenfieber Graz, Vorstellung ausgebucht, die Seite zeigte
 * weiter „Kein Ticket nötig"). Die Detailseite zeigt dann den Zustand
 * `soldout` (`deriveEventState`), die strukturierten Daten `SoldOut`.
 *
 * Eigene Datei ohne weitere Importe: `deriveEventState` läuft auch im
 * Browser, die ganze Taxonomie soll dafür nicht ins Bundle der Eventseite.
 * Der Wert steht auch in `PRICE_FLAGS` (Wächter `sold-out.test.ts`).
 */
export const SOLD_OUT_FLAG = 'ausverkauft';

export function isSoldOut(event: { price_flags?: string[] | null }): boolean {
  return event.price_flags?.includes(SOLD_OUT_FLAG) ?? false;
}

/**
 * Kennzeichen für den Sync: liefert die Quelle eigene, ersetzen sie die
 * gespeicherten, sonst bleiben die gespeicherten. Das von Hand gesetzte
 * „ausverkauft" bleibt in beiden Fällen stehen. Ohne das verlöre ein Event
 * einer Quelle mit eigenen Kennzeichen (Feratel, stündlich) die Meldung des
 * Veranstalters beim nächsten Lauf.
 */
export function mergePriceFlags(
  sourceFlags: string[] | null | undefined,
  existingFlags: string[] | null | undefined,
): string[] {
  const existing = existingFlags ?? [];
  if (!sourceFlags || sourceFlags.length === 0) return existing;
  return existing.includes(SOLD_OUT_FLAG) && !sourceFlags.includes(SOLD_OUT_FLAG)
    ? [...sourceFlags, SOLD_OUT_FLAG]
    : sourceFlags;
}
