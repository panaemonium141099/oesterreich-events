/**
 * V4PriceBlock — labelled price breakdown for the v4 side-boxes.
 *
 * Renders nothing when no price info is known. Renders nothing for
 * priceTier='gratis' since the Eintritt-frei badge in V4FreeBox already
 * tells that story — duplicating "€0" would be noise.
 *
 * Parses `price_text` (free-form scraper output) by splitting on common
 * separators (",", ";", " / ", " | ", " · ", " — ", newline) and matching
 * a "<label> <number>€"/"€<number>" pattern per chunk. Falls back to a
 * numeric range from price_min/price_max when price_text is empty or
 * unparseable. The label defaults to "Eintritt" when a chunk only has a
 * number and no preceding word.
 */

import { useTranslations } from 'next-intl';

export interface PriceItem {
  label: string;
  value: string;
}

interface V4PriceBlockProps {
  priceText?: string | null;
  priceMin?: number | null;
  priceMax?: number | null;
  priceTier?: 'gratis' | 'günstig' | 'mittel' | 'premium' | 'unbekannt' | null;
}

const FREE_RE = /^(eintritt\s+frei|freier?\s+eintritt|frei|free|kostenlos|gratis)\.?$/i;
// Comma is a separator ONLY when followed by whitespace; "7,50€" must stay
// glued together as the German decimal notation, not split into "7" + "50".
const SEPARATOR_RE = /[;\n]|,\s+|\s+\/\s+|\s+\|\s+|\s+·\s+|\s+—\s+/u;
// Currency tokens we accept anywhere in the price text. Output is always
// the € symbol — scrapers that emit "EUR" / "Euro" get normalised on render
// so the side-box stays consistent across sources.
const CURRENCY_TOKEN = '(?:€|EUR|Euro)';
const RANGE_RE = new RegExp(
  String.raw`^(.*?)\s*(\d+(?:[.,]\d+)?)\s*[-–—]\s*(\d+(?:[.,]\d+)?)\s*` + CURRENCY_TOKEN + String.raw`\s*$`,
  'iu',
);
const PRICE_RE = new RegExp(
  String.raw`^(.*?)\s*(?:` + CURRENCY_TOKEN + String.raw`\s*(\d+(?:[.,]\d+)?)|(\d+(?:[.,]\d+)?)\s*` + CURRENCY_TOKEN + String.raw`)\s*$`,
  'iu',
);

function parsePriceText(raw: string, defaultLabel: string): PriceItem[] {
  const t = raw.trim();
  if (!t || FREE_RE.test(t)) return [];

  const chunks = t.split(SEPARATOR_RE)
    .map(s => s.trim().replace(/[.\s]+$/u, '')) // strip trailing punct so "17€." matches the regex
    .filter(Boolean);
  const items: PriceItem[] = [];

  for (const chunk of chunks) {
    const range = chunk.match(RANGE_RE);
    if (range) {
      const label = (range[1] || '').replace(/[:\-–]\s*$/, '').trim() || defaultLabel;
      items.push({ label, value: `€ ${range[2]} – € ${range[3]}` });
      continue;
    }

    const m = chunk.match(PRICE_RE);
    if (m) {
      const num = m[2] ?? m[3];
      const label = (m[1] || '').replace(/[:\-–]\s*$/, '').trim() || defaultLabel;
      items.push({ label, value: `€ ${num}` });
    } else {
      // Unparseable chunk (e.g. "Auf Anfrage") — show raw as the value.
      items.push({ label: '', value: chunk });
    }
  }
  return items;
}

/**
 * Preiszeilen der Box als reine Daten: aufgeschlüsselter Preistext, sonst
 * die Spanne oder der Ab-Preis aus den Zahlen. Leer bei Gratis-Events (das
 * sagt schon das Badge) und ohne Preisangabe. Geteilt mit der App-API
 * (src/lib/app-api/event-detail.ts), damit die App dieselben Zeilen zeigt.
 */
export function priceBlockItems(
  { priceText, priceMin, priceMax, priceTier }: V4PriceBlockProps,
  labels: { admission: string; from: string },
): PriceItem[] {
  if (priceTier === 'gratis') return [];

  const items = priceText ? parsePriceText(priceText, labels.admission) : [];
  if (items.length > 0 || priceMin == null) return items;

  return priceMax != null && priceMax > priceMin
    ? [{ label: labels.admission, value: `€ ${priceMin} – € ${priceMax}` }]
    : [{ label: labels.from, value: `€ ${priceMin}` }];
}

export function V4PriceBlock(props: V4PriceBlockProps) {
  const t = useTranslations('EventDetail');
  const items = priceBlockItems(props, { admission: t('admission'), from: t('from') });

  if (items.length === 0) return null;

  return (
    <div className="mt-2 flex flex-wrap items-baseline gap-x-6 gap-y-1.5">
      {items.map((item, i) => (
        <p key={i} className="m-0 flex flex-wrap items-baseline gap-x-2 text-[16px] text-[var(--v4-ink-70)]">
          {item.label && <span>{item.label}</span>}
          <span className="text-[20px] font-bold tracking-[-0.02em] text-[var(--v4-ink)]">{item.value}</span>
        </p>
      ))}
    </div>
  );
}
