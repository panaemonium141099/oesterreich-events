/**
 * Umkreis-Filter für `/api/events` („In meiner Nähe“): `near=lat,lng` und
 * `radius=<km>`.
 *
 * PostgREST kann keine Entfernung rechnen, und PostGIS gibt es auf der
 * Instanz nicht. Der Kreis wird deshalb in waagrechte Streifen zerlegt:
 * je Streifen ein Breitenband mit dem Längenbereich, den der Kreis in der
 * Mitte des Bands hat, alle Streifen mit ODER verbunden. Bei 20 Streifen
 * weicht der Rand höchstens rund fünf Prozent des Radius ab (an den Kappen
 * oben und unten, sonst unter zwei). Das ist feiner als viele Positionen:
 * ein Event mit Gemeinde-Mittelpunkt liegt selbst Kilometer daneben.
 *
 * Zusätzlich gilt das Rechteck um den Kreis (`radiusBbox`), damit Liste
 * und Zählung denselben Vorfilter wie der Kartenausschnitt nutzen.
 *
 * Pur: keine Datenbank, keine Uhr.
 */

export const RADIUS_MIN_KM = 1;
export const RADIUS_MAX_KM = 100;
export const RADIUS_DEFAULT_KM = 25;
export const RADIUS_BANDS = 20;

const KM_PER_DEGREE_LAT = 111.32;

export interface NearFilter {
  lat: number;
  lng: number;
  km: number;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * `near=47.07,15.44` plus `radius=10` → Filter; null, wenn `near` fehlt
 * oder kein Punkt ist. Der Punkt wird auf drei Nachkommastellen gerundet
 * (rund 100 m): die Antwort hängt am Cache-Schlüssel der URL, und ein
 * Standort braucht hier keine Hausnummer. Der Radius wird auf 1 bis 100 km
 * begrenzt, ohne Angabe 25 km.
 */
export function parseNear(near: string | null | undefined, radius: string | null | undefined): NearFilter | null {
  if (!near) return null;
  const parts = near.split(',').map(part => part.trim());
  if (parts.length !== 2 || parts.some(part => part === '')) return null;
  const [lat, lng] = parts.map(Number);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < -85 || lat > 85 || lng < -180 || lng > 180) return null;
  const km = Number(radius);
  return {
    lat: round3(lat),
    lng: round3(lng),
    km: radius && Number.isFinite(km) ? Math.min(Math.max(km, RADIUS_MIN_KM), RADIUS_MAX_KM) : RADIUS_DEFAULT_KM,
  };
}

function kmPerDegreeLng(lat: number): number {
  return KM_PER_DEGREE_LAT * Math.cos((lat * Math.PI) / 180);
}

/** Rechteck um den Kreis: [Süd, West, Nord, Ost], wie der `bbox`-Parameter. */
export function radiusBbox(near: NearFilter): [number, number, number, number] {
  const dLat = near.km / KM_PER_DEGREE_LAT;
  // Am polnäheren Rand ist der Längengrad am kürzesten: dort ist der Kreis in Grad am breitesten.
  const edgeLat = Math.min(Math.abs(near.lat) + dLat, 89);
  const dLng = near.km / kmPerDegreeLng(edgeLat);
  return [near.lat - dLat, near.lng - dLng, near.lat + dLat, near.lng + dLng];
}

export interface RadiusBand {
  south: number;
  north: number;
  west: number;
  east: number;
}

/** Der Kreis als Streifen von Süd nach Nord. */
export function radiusBands(near: NearFilter, bands: number = RADIUS_BANDS): RadiusBand[] {
  const step = (2 * near.km) / bands;
  const out: RadiusBand[] = [];
  for (let i = 0; i < bands; i++) {
    const y0 = -near.km + i * step;
    const yMid = y0 + step / 2;
    const halfWidthKm = Math.sqrt(Math.max(near.km * near.km - yMid * yMid, 0));
    const midLat = near.lat + yMid / KM_PER_DEGREE_LAT;
    const dLng = halfWidthKm / kmPerDegreeLng(midLat);
    out.push({
      south: near.lat + y0 / KM_PER_DEGREE_LAT,
      north: near.lat + (y0 + step) / KM_PER_DEGREE_LAT,
      west: near.lng - dLng,
      east: near.lng + dLng,
    });
  }
  return out;
}

/** Die Streifen als PostgREST-`or`-Ausdruck über `latitude` und `longitude`. */
export function radiusOrClause(near: NearFilter, bands: number = RADIUS_BANDS): string {
  const f = (n: number) => n.toFixed(5);
  const list = radiusBands(near, bands);
  return list
    .map((band, index) => {
      // Das oberste Band schließt seinen Rand ein, die anderen nicht (kein Event doppelt).
      const upper = index === list.length - 1 ? 'lte' : 'lt';
      return `and(latitude.gte.${f(band.south)},latitude.${upper}.${f(band.north)},longitude.gte.${f(band.west)},longitude.lte.${f(band.east)})`;
    })
    .join(',');
}

/** Liegt der Punkt in einem der Streifen? Dieselbe Rechnung wie `radiusOrClause`, für Tests. */
export function inRadiusBands(near: NearFilter, lat: number, lng: number, bands: number = RADIUS_BANDS): boolean {
  const list = radiusBands(near, bands);
  return list.some(
    (band, index) =>
      lat >= band.south &&
      (index === list.length - 1 ? lat <= band.north : lat < band.north) &&
      lng >= band.west &&
      lng <= band.east,
  );
}
