/**
 * „In der Nähe" für die native App: Umkreis, Entfernung, Erweiterung bei zu
 * wenig Angebot und Sortierung, gerechnet über den Karten-Snapshot
 * (`get_event_map_points`, dieselbe Quelle wie Karte und Entdecken).
 *
 * Der Snapshot trägt je kommendem Event Position, Kategorie, Region,
 * Wiener Tag, Score und Flags; das reicht für Umkreis, Datum, Kategorie,
 * Region, Preisstufe, gratis, Familie und Studierende. Die Rechnung über
 * alle Punkte kostet wenige Millisekunden, die Datenbank sieht davon nichts.
 * Was der Snapshot nicht kennt (Textsuche, Tags, Uhrzeit, Preisbetrag,
 * Venue), bleibt beim Abfragepfad von `/api/events` (siehe `nearEligible`).
 *
 * Pur: keine Datenbank, keine Uhr. Schwellen aus der Umgebung über
 * `nearConfig()`, damit der Betrieb sie ohne App-Update stellen kann.
 */
import type { MapPointsPayload } from '@/lib/v4/map-points';
import { mapPointDayOffset } from '@/lib/v4/map-points';
import { MAP_FLAG_APPROXIMATE } from '@/lib/location/gating';
import { bundeslandToId } from '@/lib/bundeslaender';
import { bundeslandDisplayName } from '@/lib/i18n/bundesland-names';
import { getSite } from '@/lib/site';
import { RADIUS_MAX_KM, RADIUS_MIN_KM } from '@/lib/geo/radius-filter';

// ── Konfiguration ───────────────────────────────────────────────────────

export interface NearConfig {
  /** Umkreis-Stufen in km, aufsteigend; die erste ist der Standard-Umkreis. */
  stepsKm: number[];
  /** So viele Events braucht eine Liste, bevor sie nicht erweitert wird. */
  minEvents: number;
  /** Aus so vielen Kategorien müssen sie stammen (Vielfalt). */
  minCategories: number;
  /**
   * Größter Umkreis, den ein Aufrufer verlangen darf. Höchstens so groß wie
   * der Kreisfilter von /api/events (`RADIUS_MAX_KM`), sonst würde der
   * Abfrageweg still kleiner rechnen.
   */
  maxRadiusKm: number;
}

export const DEFAULT_NEAR_CONFIG: NearConfig = {
  stepsKm: [15, 30, 60],
  minEvents: 8,
  minCategories: 3,
  maxRadiusKm: RADIUS_MAX_KM,
};

/** Kleinster Umkreis (wie der Kreisfilter von /api/events). */
export const MIN_RADIUS_KM = RADIUS_MIN_KM;

function positiveInt(raw: string | undefined, fallback: number): number {
  const n = Number.parseInt(raw ?? '', 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * Schwellen aus der Umgebung: `APP_NEAR_STEPS_KM` („15,30,60"),
 * `APP_NEAR_MIN_EVENTS`, `APP_NEAR_MIN_CATEGORIES`, `APP_NEAR_MAX_RADIUS_KM`.
 * Ungültige Werte fallen still auf den Standard zurück.
 */
export function nearConfig(env: Record<string, string | undefined> = process.env): NearConfig {
  const steps = (env.APP_NEAR_STEPS_KM ?? '')
    .split(',')
    .map(s => Number.parseFloat(s.trim()))
    .filter(n => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b);
  return {
    stepsKm: steps.length > 0 ? [...new Set(steps)] : DEFAULT_NEAR_CONFIG.stepsKm,
    minEvents: positiveInt(env.APP_NEAR_MIN_EVENTS, DEFAULT_NEAR_CONFIG.minEvents),
    minCategories: positiveInt(env.APP_NEAR_MIN_CATEGORIES, DEFAULT_NEAR_CONFIG.minCategories),
    maxRadiusKm: Math.min(positiveInt(env.APP_NEAR_MAX_RADIUS_KM, DEFAULT_NEAR_CONFIG.maxRadiusKm), RADIUS_MAX_KM),
  };
}

// ── Geometrie ───────────────────────────────────────────────────────────

const EARTH_KM = 6371;
const RAD = Math.PI / 180;

export function haversineKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const dLat = (bLat - aLat) * RAD;
  const dLng = (bLng - aLng) * RAD;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * RAD) * Math.cos(bLat * RAD) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_KM * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s));
}

/** Entfernung auf eine Nachkommastelle (12.4 km), unter 1 km auf 0.1. */
export function roundKm(km: number): number {
  return Math.max(0.1, Math.round(km * 10) / 10);
}

/**
 * Österreich grob: Positionen außerhalb nimmt die API nicht an. Umkreis,
 * Orte und Heimatort rechnen mit der österreichischen Stammdatei; auf
 * lasstreffen.de gibt es sie (noch) nicht.
 */
export function isPlausibleAtPosition(lat: number, lng: number): boolean {
  return lat >= 46 && lat <= 49.3 && lng >= 9.3 && lng <= 17.4;
}

// ── Filter ──────────────────────────────────────────────────────────────

export interface NearFilter {
  /** Wiener Tage (YYYY-MM-DD), Beginn des Events. */
  dateFrom?: string | null;
  dateTo?: string | null;
  categories?: string[] | null;
  /** Bundesland-IDs (`burgenland`); 'all' wird ignoriert. */
  bundeslands?: string[] | null;
  districts?: string[] | null;
  priceTiers?: string[] | null;
  free?: boolean;
  studentFriendly?: boolean;
  familyFriendly?: boolean;
  /** `süd,west,nord,ost` */
  bbox?: [number, number, number, number] | null;
  /** Punkte, die nie erscheinen (Kurz-IDs), z. B. „Weniger davon". */
  excludeIds?: ReadonlySet<string> | null;
}

/**
 * Indizes aller Punkte, die den Filter erfüllen (ohne Umkreis). Gleiche
 * Regeln wie die Liste der Website im Punkte-Modus (`narrowEvents`): Datum
 * nach dem Wiener Tag des Beginns, Bezirk ohne Groß-/Kleinschreibung.
 */
export function filterPoints(p: MapPointsPayload, f: NearFilter): number[] {
  const from = f.dateFrom ? mapPointDayOffset(f.dateFrom) : null;
  const to = f.dateTo ? mapPointDayOffset(f.dateTo) : null;
  const catIdx = indexSet(p.cats, f.categories);
  const blIdx = indexSet(p.bls, f.bundeslands?.filter(b => b !== 'all'), v => bundeslandToId(v) ?? v);
  const districtIdx = indexSet(p.districts, f.districts, v => v.toLowerCase());
  const tierIdx = indexSet(p.tiers, f.priceTiers);
  const bbox = f.bbox ?? null;

  const out: number[] = [];
  for (let i = 0; i < p.n; i++) {
    const start = p.start[i];
    if (from != null && start < from) continue;
    if (to != null && start > to) continue;
    if (catIdx && !catIdx.has(p.cat[i])) continue;
    if (blIdx && !blIdx.has(p.bl[i])) continue;
    if (districtIdx && !districtIdx.has(p.district[i])) continue;
    if (tierIdx && !tierIdx.has(p.tier[i])) continue;
    const flags = p.flags[i] ?? 0;
    if (f.free && !(flags & 8)) continue;
    if (f.studentFriendly && !(flags & 2)) continue;
    if (f.familyFriendly && !(flags & 4)) continue;
    if (bbox) {
      const lat = p.lat[i];
      const lng = p.lng[i];
      if (lat < bbox[0] || lat > bbox[2] || lng < bbox[1] || lng > bbox[3]) continue;
    }
    if (f.excludeIds?.has(p.ids[i])) continue;
    out.push(i);
  }
  return out;
}

/**
 * Indizes der Wörterbuch-Einträge (`cats`, `bls`, …), die einer der
 * gesuchten Werte sind; null = kein Filter. Ein Wert, den es nicht gibt,
 * ergibt eine leere Menge (keine Treffer), nicht „kein Filter".
 */
function indexSet(
  dict: string[],
  wanted: string[] | null | undefined,
  norm: (v: string) => string = v => v,
): Set<number> | null {
  if (!wanted || wanted.length === 0) return null;
  const targets = new Set(wanted.map(norm));
  const out = new Set<number>();
  dict.forEach((v, i) => {
    if (v && targets.has(norm(v))) out.add(i);
  });
  return out;
}

/** Entfernung jedes Punkts zur Position (km). */
export function distancesFrom(p: MapPointsPayload, lat: number, lng: number): Float64Array {
  const out = new Float64Array(p.n);
  for (let i = 0; i < p.n; i++) out[i] = haversineKm(lat, lng, p.lat[i], p.lng[i]);
  return out;
}

// ── Erweiterung ─────────────────────────────────────────────────────────

export type ScopeLevel = 'radius' | 'bundesland' | 'country';

export interface NearScope {
  /** Verlangter Umkreis; null ohne Position. */
  requestedKm: number | null;
  /** Tatsächlich genutzter Umkreis; null bei Bundesland oder ganzem Land. */
  usedKm: number | null;
  widened: boolean;
  level: ScopeLevel;
  /** Bundesland-ID bei `level = 'bundesland'`. */
  bundesland: string | null;
  /** „im Umkreis von 40 km", „in Burgenland", „in ganz Österreich" */
  label: string;
}

export interface WidenOptions {
  config: NearConfig;
  requestedKm: number;
  /** Bundesland des Standorts (für die Stufe vor dem ganzen Land). */
  homeBundesland?: string | null;
  /** false: nie erweitern, nur der verlangte Umkreis. */
  widen?: boolean;
  /**
   * Nach so vielen Kategorien wurde gefiltert. Vielfalt kann nie mehr
   * verlangen, als der Filter zulässt (eine Kategorie gewählt: eine reicht).
   */
  filteredCategoryCount?: number | null;
}

export function radiusLabel(km: number): string {
  return `im Umkreis von ${formatKm(km)} km`;
}

function formatKm(km: number): string {
  return Number.isInteger(km) ? String(km) : km.toFixed(1).replace('.', ',');
}

export function countryLabel(): string {
  return `in ganz ${getSite().countryName.de}`;
}

export function bundeslandLabel(id: string): string {
  return `in ${bundeslandDisplayName(id, 'de')}`;
}

/**
 * Wählt den kleinsten Umfang, in dem genug und vielfältig genug Angebot
 * liegt: verlangter Umkreis, dann die größeren Stufen der Konfiguration,
 * dann das Bundesland des Standorts, dann das ganze Land. `candidates`
 * sind die Punkte, die alle übrigen Filter schon erfüllen.
 */
export function widenScope(
  p: MapPointsPayload,
  candidates: number[],
  dist: Float64Array,
  opts: WidenOptions,
): { scope: NearScope; indices: number[] } {
  const { config, requestedKm } = opts;
  const needCats = Math.max(1, Math.min(config.minCategories, opts.filteredCategoryCount ?? Infinity));
  const enough = (idx: number[]) => {
    if (idx.length < config.minEvents) return false;
    const cats = new Set<number>();
    for (const i of idx) {
      cats.add(p.cat[i]);
      if (cats.size >= needCats) return true;
    }
    return false;
  };
  const radiusScope = (km: number, indices: number[]) => ({
    scope: {
      requestedKm,
      usedKm: km,
      widened: km !== requestedKm,
      level: 'radius' as const,
      bundesland: null,
      label: radiusLabel(km),
    },
    indices,
  });

  const within = (km: number) => candidates.filter(i => dist[i] <= km);

  if (opts.widen === false) return radiusScope(requestedKm, within(requestedKm));

  const radii = [requestedKm, ...config.stepsKm.filter(k => k > requestedKm)];
  for (const km of radii) {
    const idx = within(km);
    if (enough(idx)) return radiusScope(km, idx);
  }

  const bl = opts.homeBundesland ? bundeslandToId(opts.homeBundesland) : null;
  if (bl) {
    const blIdx = new Set<number>();
    p.bls.forEach((v, i) => {
      if (bundeslandToId(v) === bl) blIdx.add(i);
    });
    // Der größte Umkreis gehört dazu: an der Landesgrenze liegt das
    // Nächste oft im Nachbar-Bundesland, nicht im eigenen.
    const largest = radii[radii.length - 1];
    const idx = candidates.filter(i => blIdx.has(p.bl[i]) || dist[i] <= largest);
    if (enough(idx)) {
      return {
        scope: {
          requestedKm,
          usedKm: null,
          widened: true,
          level: 'bundesland',
          bundesland: bl,
          label: `${bundeslandLabel(bl)} und ${radiusLabel(largest)}`,
        },
        indices: idx,
      };
    }
  }

  return {
    scope: { requestedKm, usedKm: null, widened: true, level: 'country', bundesland: null, label: countryLabel() },
    indices: candidates,
  };
}

/** Umfang ohne Position: das ganze Land, nichts erweitert. */
export function countryScope(): NearScope {
  return { requestedKm: null, usedKm: null, widened: false, level: 'country', bundesland: null, label: countryLabel() };
}

// ── Sortierung und Vielfalt ─────────────────────────────────────────────

export type NearSort = 'date' | 'distance' | 'score';

/**
 * Sortiert Indizes. `date`: Tag, dann Entfernung, dann Score (innerhalb
 * eines Tags das Nächste zuerst; der Snapshot kennt keine Uhrzeit).
 * `distance`: Entfernung, dann Tag. `score`: Score, dann Tag. Ohne
 * Position zählt die Entfernung nicht. Die Kurz-ID entscheidet zuletzt,
 * damit Seiten stabil bleiben.
 */
export function sortPoints(p: MapPointsPayload, idx: number[], sort: NearSort, dist: Float64Array | null): number[] {
  const d = (i: number) => (dist ? dist[i] : 0);
  const tie = (a: number, b: number) => (p.ids[a] < p.ids[b] ? -1 : p.ids[a] > p.ids[b] ? 1 : 0);
  const cmp: Record<NearSort, (a: number, b: number) => number> = {
    date: (a, b) => p.start[a] - p.start[b] || d(a) - d(b) || p.score[b] - p.score[a] || tie(a, b),
    distance: (a, b) => d(a) - d(b) || p.start[a] - p.start[b] || p.score[b] - p.score[a] || tie(a, b),
    score: (a, b) => p.score[b] - p.score[a] || p.start[a] - p.start[b] || d(a) - d(b) || tie(a, b),
  };
  return [...idx].sort(cmp[sort]);
}

/**
 * Höchstens `maxRun` Events derselben Kategorie hintereinander. Greift das
 * nächste passende Event von weiter hinten vor; gibt es keins, bleibt die
 * Reihenfolge (lieber gleiche Kategorie als eine kürzere Liste). Nach
 * `limit` Einträgen ist Schluss (Aufwand wächst mit Liste mal Länge).
 */
export function diversify<T>(
  items: T[],
  categoryOf: (item: T) => string | null,
  maxRun = 2,
  limit = Infinity,
): T[] {
  const rest = [...items];
  const out: T[] = [];
  while (rest.length > 0 && out.length < limit) {
    const n = out.length;
    const runCat = n >= maxRun ? categoryOf(out[n - 1]) : null;
    const blocked =
      runCat != null && out.slice(n - maxRun).every(item => categoryOf(item) === runCat) ? runCat : null;
    const pick = blocked == null ? 0 : rest.findIndex(item => categoryOf(item) !== blocked);
    out.push(rest.splice(pick < 0 ? 0 : pick, 1)[0]);
  }
  return out;
}

// ── Karten-Zusätze ──────────────────────────────────────────────────────

export type LocationPrecision = 'exact' | 'municipality';

/** Genauigkeit der Position eines Punkts (Flag-Bit 16 des Snapshots). */
export function pointPrecision(p: MapPointsPayload, i: number): LocationPrecision {
  return (p.flags[i] ?? 0) & MAP_FLAG_APPROXIMATE ? 'municipality' : 'exact';
}

/** Zusätze einer Event-Karte mit Ortsbezug. */
export interface NearCardExtras {
  /** Entfernung zur angefragten Position in km; null ohne Position. */
  distanceKm: number | null;
  /** `municipality`: Position ist ein Gemeinde-Mittelpunkt, die App schreibt „ca.". */
  locationPrecision: LocationPrecision;
}

// ── Seiten ──────────────────────────────────────────────────────────────

const CURSOR = /^o(\d{1,6})$/;

/** Cursor der nächsten Seite (Offset in der sortierten Liste). */
export function encodeNearCursor(offset: number): string {
  return `o${offset}`;
}

/** Offset aus dem Cursor; null für einen fremden oder kaputten Cursor. */
export function decodeNearCursor(cursor: string | null | undefined): number | null {
  if (!cursor) return 0;
  const m = CURSOR.exec(cursor);
  return m ? Number(m[1]) : null;
}
