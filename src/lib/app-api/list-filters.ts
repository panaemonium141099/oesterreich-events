/**
 * Listen als Daten statt als Pfad (Übergabe 5.3): `GET /api/app/v1/events`
 * versteht `saison=<id>`, `thema=<id>` und `placeId=<id aus /places>` und
 * übersetzt sie hier in die Filter, die `/api/events` kennt. Die Website
 * öffnet dieselben Listen über /entdecken (`?saison=`, `?thema=`) und die
 * Gemeinde-Seite (`placeName` + `placePostalCode`), mit denselben Regeln;
 * ein Bezirk filtert über `districts` (Werte wie der Schreibpfad), Wien
 * über sein Bundesland.
 * Pur, ohne I/O.
 */
import { seasonPreset, themaPreset } from '@/lib/landing/list-presets';
import { districtsOfBezirk, placeById } from './places';

/** Wien in der Ortssuche (Gemeindekennziffer 90001). */
const WIEN_PLACE_ID = 'g:90001';

/** Parameter, die nur über diese Übersetzung entstehen dürfen. */
const SET_BY_PRESET = ['tags'] as const;
const SET_BY_PLACE = ['placeName', 'placePostalCode', 'district', 'districts'] as const;

export type ListFilterResult = { params: URLSearchParams } | { error: string };

/**
 * Neue Parameter-Menge mit aufgelösten `saison`, `thema` und `placeId`.
 * Ohne diese drei bleibt alles, wie es kam. Ein ausdrückliches `dateTo`
 * geht dem Ende der Saison vor (wie `bis` auf /entdecken).
 */
export function resolveListFilters(source: URLSearchParams, now: Date = new Date()): ListFilterResult {
  const saison = source.get('saison');
  const thema = source.get('thema');
  const placeId = source.get('placeId');
  if (!saison && !thema && !placeId) return { params: source };

  const out = new URLSearchParams(source);
  out.delete('saison');
  out.delete('thema');
  out.delete('placeId');

  if (saison && thema) return { error: 'saison oder thema, nicht beides' };
  if (saison || thema) {
    const preset = saison ? seasonPreset(saison, now) : themaPreset(thema, now);
    if (!preset) return { error: saison ? `saison: unbekannt (${saison})` : `thema: unbekannt (${thema})` };
    const clash = SET_BY_PRESET.find(key => source.get(key));
    if (clash) return { error: `${saison ? 'saison' : 'thema'} oder ${clash}, nicht beides` };
    out.set('tags', preset.tags.join(','));
    if (!source.get('dateTo')) out.set('dateTo', preset.dateTo);
  }

  if (placeId) {
    const place = placeById(placeId);
    if (!place) return { error: `placeId: unbekannt (${placeId})` };
    const clash = SET_BY_PLACE.find(key => source.get(key));
    if (clash) return { error: `placeId oder ${clash}, nicht beides` };
    if (source.get('bundeslands')) return { error: 'placeId oder bundeslands, nicht beides' };
    const bl = source.get('bundesland');
    if (bl && bl !== 'all' && bl !== place.bundesland) {
      return { error: `placeId liegt nicht in bundesland=${bl}` };
    }
    out.set('bundesland', place.bundesland);
    if (place.id === WIEN_PLACE_ID) {
      // Wien ist Gemeinde und Bundesland zugleich: das Bundesland allein ist
      // der Ort. Name und Haupt-PLZ (1010) träfen nur die Hälfte der Events,
      // die übrigen 22 Bezirke haben eigene PLZ und oft keinen Ort „Wien".
    } else if (place.kind === 'gemeinde') {
      // Wie die Gemeinde-Seite (entdeckenScope): Name oder Haupt-PLZ.
      out.set('placeName', place.name);
      if (place.plz) out.set('placePostalCode', place.plz);
    } else {
      const districts = districtsOfBezirk(place);
      if (districts.length === 0) return { error: `placeId: Bezirk ohne Zuordnung (${placeId})` };
      out.set('districts', districts.join(','));
    }
  }
  return { params: out };
}
