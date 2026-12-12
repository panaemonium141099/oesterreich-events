/**
 * Nominatim-Geocoder mit gemeinsamem Cache, nur für Freitext, den ein Mensch
 * prüft (Veranstalter-Einreichungen im Admin, Barrierefrei-Import). Scraper
 * geocodieren NICHT selbst: Eventadressen löst die Pipeline strukturiert auf
 * (src/scripts/geocode-addresses.ts), die Entscheidung trifft der Resolver.
 */

import { getCachedGeo, setCachedGeo } from './geocode-cache';

interface GeoResult {
  latitude: number;
  longitude: number;
}

/** Länder, in denen der Geocoder sucht: Name für die Anfrage, Ländercode und Rechteck für die Gegenprobe. */
const COUNTRIES = {
  AT: { hint: 'Austria', code: 'at', bbox: { minLat: 46.3, maxLat: 49.1, minLng: 9.5, maxLng: 17.2 } },
  DE: { hint: 'Germany', code: 'de', bbox: { minLat: 47.2, maxLat: 55.1, minLng: 5.8, maxLng: 15.1 } },
} as const;
export type GeocodeCountry = keyof typeof COUNTRIES;

// Nominatim place_rank threshold: reject results broader than town/village level.
const MIN_PLACE_RANK = 16;

/**
 * @param hint Zusatz der Anfrage; ohne Angabe der Name des Landes.
 * @param country Land, in dem gesucht wird. Vorgabe Österreich; Inserate von
 *   lasstreffen.de suchen in Deutschland (bis 12.12.2026 fand der Geocoder
 *   dort nichts, weil Ländercode und Rechteck fest auf Österreich standen).
 */
export async function geocodeLocation(query: string, hint?: string, country: GeocodeCountry = 'AT'): Promise<GeoResult | null> {
  if (!query) return null;
  const land = COUNTRIES[country];
  hint = hint ?? land.hint;

  // Shared Supabase cache (include hint in key so different regions don't collide).
  const queryLower = query.toLowerCase().trim();
  const cacheKey = `${queryLower}||${hint}`;
  const cached = await getCachedGeo(cacheKey);
  if (cached) return cached;

  // Query Nominatim.
  try {
    const searchQuery = `${query}, ${hint}`;
    const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(searchQuery)}&format=json&limit=1&countrycodes=${land.code}`;

    const response = await fetch(url, {
      headers: { 'User-Agent': 'AustriaEvents-Scraper/1.0 (educational project)' },
    });
    if (!response.ok) return null;

    const results = await response.json();
    if (results.length === 0) return null;

    const nominatimResult = results[0];
    const lat = parseFloat(nominatimResult.lat);
    const lng = parseFloat(nominatimResult.lon);
    const placeRank = nominatimResult.place_rank ?? 0;

    if (placeRank < MIN_PLACE_RANK) {
      console.warn(`[geocoding] Rejected "${query}": place_rank=${placeRank} < ${MIN_PLACE_RANK}`);
      return null;
    }
    if (lat < land.bbox.minLat || lat > land.bbox.maxLat || lng < land.bbox.minLng || lng > land.bbox.maxLng) {
      console.warn(`[geocoding] Rejected "${query}": [${lat}, ${lng}] outside ${land.hint} bbox`);
      return null;
    }

    const result: GeoResult = { latitude: lat, longitude: lng };
    await setCachedGeo(cacheKey, result.latitude, result.longitude);
    return result;
  } catch {
    return null;
  }
}
