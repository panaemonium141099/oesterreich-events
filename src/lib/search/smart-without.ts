/**
 * Einzelne erkannte Angaben der Smart-Suche wieder entfernen.
 *
 * Die Suche zeigt, was sie aus der Anfrage gelesen hat („Verstanden“:
 * Samstag, Graz, Günstig …, `buildUnderstoodChips`). Der Aufrufer schickt
 * die Schlüssel der Angaben, die NICHT gelten sollen (`without`), und die
 * Suche läuft mit derselben Anfrage, aber ohne diese Filter. Die Anfrage
 * selbst bleibt, wie sie getippt wurde.
 *
 * Schlüssel sind die der Chips: `date:…` und `month:…` (Zeitraum), `price`,
 * `ort`, `setting` (Indoor), `content` (Ausflugsziele), `category:<Name>`.
 *
 * Pur: keine Datenbank, kein Modell.
 */

export interface SmartDrops {
  date: boolean;
  price: boolean;
  ort: boolean;
  setting: boolean;
  content: boolean;
  categories: Set<string>;
}

export const WITHOUT_MAX_KEYS = 12;
const KEY_MAX_LENGTH = 80;

/** Eingabe von außen → saubere, sortierte Schlüssel ohne Dubletten; Unbekanntes fällt weg. */
export function normalizeWithout(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const keys = new Set<string>();
  for (const entry of raw) {
    if (typeof entry !== 'string') continue;
    const key = entry.trim();
    if (!key || key.length > KEY_MAX_LENGTH) continue;
    if (kindOf(key)) keys.add(key);
  }
  return [...keys].sort().slice(0, WITHOUT_MAX_KEYS);
}

type Kind = Exclude<keyof SmartDrops, 'categories'> | 'category';

function kindOf(key: string): Kind | null {
  if (key.startsWith('date:') || key.startsWith('month:')) return 'date';
  if (key === 'price' || key === 'ort' || key === 'setting' || key === 'content') return key;
  if (key.startsWith('category:') && key.length > 'category:'.length) return 'category';
  return null;
}

export function dropsOf(without: readonly string[] | undefined): SmartDrops {
  const drops: SmartDrops = { date: false, price: false, ort: false, setting: false, content: false, categories: new Set() };
  for (const key of without ?? []) {
    const kind = kindOf(key);
    if (!kind) continue;
    if (kind === 'category') drops.categories.add(key.slice('category:'.length));
    else drops[kind] = true;
  }
  return drops;
}

export function hasDrops(drops: SmartDrops): boolean {
  return drops.date || drops.price || drops.ort || drops.setting || drops.content || drops.categories.size > 0;
}

const isDateSignal = (s: string) =>
  s === 'today' || s === 'tomorrow' || s === 'weekend' || s.startsWith('weekday:') || s.startsWith('date:') || s.startsWith('month:');

/** Signale des Parsers ohne die entfernten Angaben (Zeitraum, Preis, Ort). */
export function withoutSignals(signals: readonly string[], drops: SmartDrops): string[] {
  return signals.filter(s => {
    if (drops.date && isDateSignal(s)) return false;
    if (drops.price && s.startsWith('price:')) return false;
    if (drops.ort && (s.startsWith('location:') || s.startsWith('radius:'))) return false;
    return true;
  });
}
