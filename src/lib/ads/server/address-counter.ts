/**
 * Zählt Entscheidungen je Adresse und Stunde, nur im Arbeitsspeicher.
 * Gespeichert wird nichts: die Zähler werden nach der Stunde gelöscht, sonst mit
 * dem Prozess. Bremst wiederholte Initialisierungen von einer Adresse.
 */

const HOUR_MS = 60 * 60 * 1000;
const SWEEP_MS = 60 * 1000;
const MAX_ENTRIES = 20_000;
const counts = new Map<string, { n: number; until: number }>();

let sweeper: ReturnType<typeof setInterval> | null = null;

/** Entfernt abgelaufene Adressen, gibt die Zahl der übrigen zurück. */
export function sweepAddresses(now = Date.now()): number {
  for (const [key, value] of counts) if (value.until <= now) counts.delete(key);
  return counts.size;
}

export function countForAddress(address: string, now = Date.now()): number {
  const entry = counts.get(address);
  return entry && entry.until > now ? entry.n : 0;
}

export function addForAddress(address: string, now = Date.now()): void {
  if (!sweeper) {
    sweeper = setInterval(() => sweepAddresses(), SWEEP_MS);
    (sweeper as { unref?: () => void }).unref?.();
  }
  const entry = counts.get(address);
  if (entry && entry.until > now) {
    entry.n += 1;
    return;
  }
  if (counts.size >= MAX_ENTRIES) {
    sweepAddresses(now);
    // Immer noch voll: älteste zuerst, damit die Karte nie wächst.
    while (counts.size >= MAX_ENTRIES) counts.delete(counts.keys().next().value as string);
  }
  counts.set(address, { n: 1, until: now + HOUR_MS });
}
