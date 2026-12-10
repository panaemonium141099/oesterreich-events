/**
 * Orte für die native App (`GET /api/app/v1/places`, `…/places/reverse`):
 * Gemeinde, PLZ oder Bezirk zu Name, Mittelpunkt und Bundesland, und eine
 * Position zur nächsten Gemeinde. Die App zeigt damit „Eisenstadt" statt
 * Koordinaten und speichert als Heimatort den Gemeinde-Mittelpunkt, nie den
 * genauen Standort.
 *
 * Quelle ist allein die Gemeinde-Stammdatei (`loadGemeindenMaster`,
 * Statistik Austria, fn-27); Bezirks-Mittelpunkte sind der Schnitt ihrer
 * Gemeinde-Mittelpunkte. Keine eigene Ortstabelle.
 */
import { loadGemeindenMaster, type MasterGemeinde } from '@/lib/gemeinden/data';
import { normalizeGemeindeName } from '@/lib/location/gemeinde-name';
import { bundeslandDisplayName } from '@/lib/i18n/bundesland-names';
import { haversineKm } from './near';
import { districtFromGemeinde } from '@/lib/plz-district';

export interface AppPlace {
  /** `g:<Gemeindekennziffer>` oder `b:<Bezirk>`; stabil, für `/me/preferences`. */
  id: string;
  kind: 'gemeinde' | 'bezirk';
  /** „Eisenstadt", „Bezirk Neusiedl am See" */
  name: string;
  /** „Eisenstadt · Burgenland" */
  label: string;
  /** Haupt-PLZ der Gemeinde; null bei Bezirken. */
  plz: string | null;
  bezirk: string;
  /** Bundesland-ID (`burgenland`). */
  bundesland: string;
  lat: number;
  lng: number;
}

interface IndexedPlace {
  place: AppPlace;
  norm: string;
  plzAll: string[];
}

let index: { places: IndexedPlace[]; byId: Map<string, AppPlace>; gemeinden: MasterGemeinde[] } | null = null;

function bezirkId(bundesland: string, bezirk: string): string {
  return `b:${bundesland}:${normalizeGemeindeName(bezirk).replace(/ /g, '-')}`;
}

function buildIndex() {
  if (index) return index;
  const gemeinden = loadGemeindenMaster().filter(g => g.lat !== 0 || g.lng !== 0);
  const places: IndexedPlace[] = gemeinden.map(g => ({
    place: {
      id: `g:${g.gkz}`,
      kind: 'gemeinde',
      name: g.name,
      label: `${g.name} · ${bundeslandDisplayName(g.bundesland, 'de')}`,
      plz: g.plz,
      bezirk: g.bezirk,
      bundesland: g.bundesland,
      lat: g.lat,
      lng: g.lng,
    },
    norm: normalizeGemeindeName(g.name),
    plzAll: g.plzAll,
  }));

  // Bezirke mit mehr als einer Gemeinde (Statutarstädte und Wien stehen
  // schon als Gemeinde in der Liste).
  const byBezirk = new Map<string, MasterGemeinde[]>();
  for (const g of gemeinden) {
    const key = bezirkId(g.bundesland, g.bezirk);
    byBezirk.set(key, [...(byBezirk.get(key) ?? []), g]);
  }
  for (const [id, members] of byBezirk) {
    if (members.length < 2) continue;
    const { bezirk, bundesland } = members[0];
    const name = `Bezirk ${bezirk}`;
    places.push({
      place: {
        id,
        kind: 'bezirk',
        name,
        label: `${name} · ${bundeslandDisplayName(bundesland, 'de')}`,
        plz: null,
        bezirk,
        bundesland,
        lat: round5(members.reduce((s, g) => s + g.lat, 0) / members.length),
        lng: round5(members.reduce((s, g) => s + g.lng, 0) / members.length),
      },
      norm: normalizeGemeindeName(bezirk),
      plzAll: [],
    });
  }

  index = { places, byId: new Map(places.map(p => [p.place.id, p.place])), gemeinden };
  return index;
}

function round5(n: number): number {
  return Math.round(n * 1e5) / 1e5;
}

export const PLACES_MAX_RESULTS = 20;

/**
 * Orte zu einem Suchtext. Vier Ziffern: alle Gemeinden mit dieser PLZ
 * (die Hauptgemeinde der PLZ zuerst); weniger Ziffern: PLZ-Anfang. Sonst
 * Name (Gemeinde oder Bezirk): genau vor Wortanfang vor Teilwort, dann
 * Gemeinde vor Bezirk, kürzerer Name vor längerem.
 */
export function searchPlaces(query: string, limit = 10): AppPlace[] {
  const { places } = buildIndex();
  const q = query.trim();
  const max = Math.min(Math.max(limit, 1), PLACES_MAX_RESULTS);
  if (!q) return [];

  if (/^\d{1,4}$/.test(q)) {
    return places
      .filter(p => p.plzAll.some(plz => plz.startsWith(q)))
      .map(p => ({ p, rank: p.place.plz === q ? 0 : p.plzAll.includes(q) ? 1 : 2 }))
      .sort((a, b) => a.rank - b.rank || (a.p.place.plz ?? '').localeCompare(b.p.place.plz ?? '') || a.p.place.name.localeCompare(b.p.place.name, 'de'))
      .slice(0, max)
      .map(x => x.p.place);
  }

  const norm = normalizeGemeindeName(q);
  if (norm.length < 2) return [];
  const rankOf = (p: IndexedPlace): number | null => {
    if (p.norm === norm) return 0;
    if (p.norm.startsWith(norm)) return 1;
    if (p.norm.split(' ').some(w => w.startsWith(norm))) return 2;
    if (p.norm.includes(norm)) return 3;
    return null;
  };
  return places
    .flatMap(p => {
      const rank = rankOf(p);
      return rank == null ? [] : [{ p, rank }];
    })
    .sort(
      (a, b) =>
        a.rank - b.rank ||
        (a.p.place.kind === b.p.place.kind ? 0 : a.p.place.kind === 'gemeinde' ? -1 : 1) ||
        a.p.place.name.length - b.p.place.name.length ||
        a.p.place.name.localeCompare(b.p.place.name, 'de'),
    )
    .slice(0, max)
    .map(x => x.p.place);
}

export function placeById(id: string): AppPlace | null {
  return buildIndex().byId.get(id) ?? null;
}

/** Alle Orte der Ortssuche: jede Gemeinde und jeder Bezirk mit mehr als einer Gemeinde. */
export function allPlaces(): AppPlace[] {
  return buildIndex().places.map(p => p.place);
}

/**
 * Gemeindekennziffern eines Orts: die Gemeinde selbst, bei einem Bezirk alle
 * seine Gemeinden. Daraus setzt der Build der Grenz-Datei die Fläche zusammen.
 */
export function gemeindenOfPlace(place: AppPlace): string[] {
  if (place.kind === 'gemeinde') return [place.id.slice(2)];
  return buildIndex()
    .gemeinden.filter(g => g.bundesland === place.bundesland && g.bezirk === place.bezirk)
    .map(g => g.gkz);
}

const GEMEINDE_ID = /^g:\d{5}$/;

/**
 * Startort eines Plans beim Speichern (`plans.arrival_from`). Die App darf
 * die ID einer Gemeinde aus `/places` schicken (`g:<gkz>`), gespeichert wird
 * deren `label` („Mühldorf · Kärnten“): lesbar auf der Website, und
 * `arrivalPlace` findet daraus genau diese Gemeinde wieder. Mühldorf, Warth
 * und Krumbach gibt es je zweimal, der Name allein ist nicht eindeutig.
 * Freitext bleibt Freitext; unbekannte IDs sind ein Fehler (`undefined`).
 */
export function normalizeArrivalFrom(raw: unknown): string | null | undefined {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim().slice(0, 200);
  if (!text) return null;
  if (!GEMEINDE_ID.test(text)) return text;
  const place = placeById(text);
  return place?.kind === 'gemeinde' ? place.label : undefined;
}

/**
 * Gemeinde zum gespeicherten Startort: ID, genaues `label` aus `/places`,
 * sonst die erste Gemeinde der Namenssuche (Freitext älterer Pläne).
 */
export function arrivalPlace(text: string | null | undefined): AppPlace | null {
  const t = text?.trim();
  if (!t) return null;
  if (GEMEINDE_ID.test(t)) {
    const place = placeById(t);
    return place?.kind === 'gemeinde' ? place : null;
  }
  if (t.includes('·')) {
    const want = t.toLocaleLowerCase('de').replace(/\s+/g, ' ');
    const exact = buildIndex().places.find(
      p => p.place.kind === 'gemeinde' && p.place.label.toLocaleLowerCase('de') === want,
    );
    if (exact) return exact.place;
  }
  return searchPlaces(t.split('·')[0], 5).find(p => p.kind === 'gemeinde') ?? null;
}

/**
 * Werte von `events.district` für einen Bezirk aus `placeById`: dieselbe
 * Ableitung wie der Schreibpfad (`districtFromGemeinde` je Gemeinde des
 * Bezirks). Die Stammdatei schreibt „Braunau", „Eisenstadt-Umgebung", die
 * Spalte „braunau am inn", „eisenstadt".
 */
export function districtsOfBezirk(place: AppPlace): string[] {
  if (place.kind !== 'bezirk') return [];
  const out = new Set<string>();
  for (const g of buildIndex().gemeinden) {
    if (g.bundesland !== place.bundesland || g.bezirk !== place.bezirk) continue;
    const district = districtFromGemeinde(g.bezirk, g.bundesland, g.plz);
    if (district) out.add(district);
  }
  return [...out].sort();
}

/** Weiter weg als das liegt keine Gemeinde mehr „hier" (außerhalb Österreichs). */
export const REVERSE_MAX_KM = 25;

/**
 * Nächste Gemeinde zu einer Position (über die Mittelpunkte; an
 * Gemeindegrenzen kann das die Nachbargemeinde sein). null, wenn keine
 * Gemeinde näher als `REVERSE_MAX_KM` liegt.
 */
export function reversePlace(lat: number, lng: number): (AppPlace & { distanceKm: number }) | null {
  const { gemeinden, byId } = buildIndex();
  let best: MasterGemeinde | null = null;
  let bestKm = Infinity;
  for (const g of gemeinden) {
    const km = haversineKm(lat, lng, g.lat, g.lng);
    if (km < bestKm) {
      bestKm = km;
      best = g;
    }
  }
  if (!best || bestKm > REVERSE_MAX_KM) return null;
  return { ...byId.get(`g:${best.gkz}`)!, distanceKm: Math.round(bestKm * 10) / 10 };
}
