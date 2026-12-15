import { createClient } from '@supabase/supabase-js';
import { BaseScraper } from './BaseScraper';
import { normalizeCountryCode } from '@/lib/location/conservative-resolution';
import { addressPlaceRelation, austrianPlz } from '@/lib/location/place-match';
import { getBundeslandFromPLZ } from '@/lib/location/plz-bundesland';
import { bundeslandFromPolygon } from '@/lib/eventim/bundesland-from-geo';
import { bundeslandToId } from '@/lib/bundeslaender';
import { categorizeEvent } from '../categorize';
import type { ScrapedEvent } from '@/types/events';
import {
  feratelCategoryFromCriteria,
  feratelFacets,
  feratelLocalEnd,
  parseFeratelPrice,
  pickFeratelDescription,
  pickFeratelImage,
  type FeratelCriterion,
  type FeratelImage,
  type FeratelStartTimeDuration,
} from './feratel-facets';
import {
  DETAIL_FIELDS,
  extractFeratelDetail,
  loadDetailCache,
  saveDetailCache,
  selectDetailCandidates,
  type DetailCacheRow,
  type FeratelAddress,
  type FeratelDetail,
  type RawDetail,
} from './feratel-details';

/**
 * Configuration for a single Deskline/Feratel TOSC5 region.
 *
 * The `code` is the path prefix used in the webapi.deskline.net REST API,
 * e.g. "blsalzb" for SalzburgerLand, "innsbruck" for Innsbruck region.
 *
 * Exported for the fn-18 activities ingest (src/scripts/import-activities.ts),
 * which reuses the exact same region list against the `infrastructures`
 * endpoint. NOTE: `bundesland` here is config metadata only — it contains
 * 'Österreich' placeholder entries and is NOT authoritative (the activities
 * ingest derives bundesland from the Gemeinde registry instead).
 */
export interface FeratelRegionConfig {
  /** API path prefix (e.g. "blsalzb", "innsbruck") */
  code: string;
  /** Human-readable region name */
  name: string;
  /** Austrian Bundesland */
  bundesland: string;
  /** Approximate center latitude (fallback when event has no coordinates) */
  fallbackLat: number;
  /** Approximate center longitude (fallback when event has no coordinates) */
  fallbackLng: number;
}

// ─────────────────── Region configurations ───────────────────
// Discovered by probing webapi.deskline.net with known tourism organization codes.
// Each returns 200 OK with event data.

export const REGIONS: FeratelRegionConfig[] = [
  // Generated from feratel-active-urls.txt (2026-05-28 4-phase bruteforce: 12.653 slugs
  // probed, 131 active, 3 mirrors skipped — kaerntencard/kaerntenevents/innsbruckcard
  // are duplicate views of canonical regions and would double-count events).
  // 2026-09-18: zwölf Linkkeys entfernt, die deutsche Orte liefern (eisenberg =
  // Eisenberg/Pfalz, fischen = Allgäu, frein = Freinsheim, hochwald, kirchberg =
  // Hunsrück, kohlgrub, lahnstein, linz = Linz am Rhein, neustadt = Neustadt/
  // Weinstraße, oberbuch = Oberstaufen, rieden = Forggensee, waldburg = Amtzell);
  // sie brachten 466 Events aus Deutschland in den Bestand.

  // ── Burgenland ──
  { code: 'burgenland', name: 'Burgenland', bundesland: 'Burgenland', fallbackLat: 47.845, fallbackLng: 16.525 },  // 958 events
  { code: 'oberwart', name: 'Oberwart', bundesland: 'Burgenland', fallbackLat: 47.286, fallbackLng: 16.211 },  // 168 events
  { code: 'lutzmannsburg', name: 'Lutzmannsburg', bundesland: 'Burgenland', fallbackLat: 47.452, fallbackLng: 16.56 },  // 128 events
  { code: 'eisenstadt', name: 'Eisenstadt', bundesland: 'Burgenland', fallbackLat: 47.846, fallbackLng: 16.526 },  // 110 events
  { code: 'illmitz', name: 'Illmitz', bundesland: 'Burgenland', fallbackLat: 47.77, fallbackLng: 16.802 },  // 62 events
  { code: 'podersdorf', name: 'Podersdorf am See', bundesland: 'Burgenland', fallbackLat: 47.852, fallbackLng: 16.847 },  // 42 events
  { code: 'gols', name: 'Gols', bundesland: 'Burgenland', fallbackLat: 47.689, fallbackLng: 16.531 },  // 34 events
  { code: 'rust', name: 'Rust', bundesland: 'Burgenland', fallbackLat: 47.798, fallbackLng: 16.679 },  // 33 events
  { code: 'jois', name: 'Jois', bundesland: 'Burgenland', fallbackLat: 47.969, fallbackLng: 16.788 },  // 27 events

  // ── Niederösterreich ──
  { code: 'gmuend', name: 'Gmuend', bundesland: 'Niederösterreich', fallbackLat: 48.77, fallbackLng: 14.978 },  // 61 events

  // ── Oberösterreich ──
  { code: 'salzkammergut', name: 'Salzkammergut', bundesland: 'Oberösterreich', fallbackLat: 47.714, fallbackLng: 13.621 },  // 804 events
  { code: 'donauooe', name: 'Donau Oberösterreich', bundesland: 'Oberösterreich', fallbackLat: 48.305, fallbackLng: 14.3 },  // 465 events
  { code: 'pyhrn', name: 'Pyhrn-Priel', bundesland: 'Oberösterreich', fallbackLat: 47.715, fallbackLng: 14.116 },  // 414 events
  { code: 'traunseealmtal', name: 'Traunsee-Almtal', bundesland: 'Oberösterreich', fallbackLat: 47.862, fallbackLng: 13.789 },  // 366 events
  { code: 'wels', name: 'Wels', bundesland: 'Oberösterreich', fallbackLat: 48.16, fallbackLng: 14.025 },  // 205 events
  { code: 'reichenau', name: 'Reichenau im Mühlkreis', bundesland: 'Oberösterreich', fallbackLat: 48.025, fallbackLng: 14.105 },  // 11 events

  // ── Salzburg ──
  { code: 'blsalzb', name: 'SalzburgerLand', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 4127 events
  { code: 'lungau', name: 'Lungau', bundesland: 'Salzburg', fallbackLat: 47.075, fallbackLng: 13.685 },  // 452 events
  { code: 'tennengau', name: 'Tennengau', bundesland: 'Salzburg', fallbackLat: 47.568, fallbackLng: 13.19 },  // 440 events
  { code: 'sportwelt', name: 'Salzburger Sportwelt (Ski Amadé)', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 392 events
  { code: 'seenland', name: 'Salzburger Seenland', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 329 events
  { code: 'gastein', name: 'Gastein', bundesland: 'Salzburg', fallbackLat: 47.114, fallbackLng: 13.133 },  // 265 events
  { code: 'snowspace', name: 'Snow Space Salzburg', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 222 events
  { code: 'fuschlsee', name: 'Fuschlseeregion', bundesland: 'Salzburg', fallbackLat: 47.786, fallbackLng: 13.31 },  // 194 events
  { code: 'werfenweng', name: 'Werfenweng', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 154 events
  { code: 'wagrain', name: 'Wagrain-Kleinarl', bundesland: 'Salzburg', fallbackLat: 47.333, fallbackLng: 13.3 },  // 98 events
  { code: 'abtenau', name: 'Abtenau', bundesland: 'Salzburg', fallbackLat: 47.564, fallbackLng: 13.349 },  // 93 events
  { code: 'schmitten', name: 'Schmittenhöhe (Zell am See)', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 91 events
  { code: 'zellkaprun', name: 'Zell am See-Kaprun', bundesland: 'Salzburg', fallbackLat: 47.323, fallbackLng: 12.796 },  // 89 events
  { code: 'rauris', name: 'Rauris', bundesland: 'Salzburg', fallbackLat: 47.224, fallbackLng: 12.991 },  // 83 events
  { code: 'hochkoenig', name: 'Hochkoenig', bundesland: 'Salzburg', fallbackLat: 47.42, fallbackLng: 13.075 },  // 77 events
  { code: 'badvigaun', name: 'Bad Vigaun (Tennengau)', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 76 events
  { code: 'grossarl', name: 'Grossarltal', bundesland: 'Salzburg', fallbackLat: 47.238, fallbackLng: 13.193 },  // 72 events
  { code: 'filzmoos', name: 'Filzmoos', bundesland: 'Salzburg', fallbackLat: 47.435, fallbackLng: 13.522 },  // 66 events
  { code: 'flachau', name: 'Flachau', bundesland: 'Salzburg', fallbackLat: 47.34, fallbackLng: 13.392 },  // 66 events
  { code: 'golling', name: 'Golling', bundesland: 'Salzburg', fallbackLat: 47.592, fallbackLng: 13.167 },  // 59 events
  { code: 'altenmarkt', name: 'Altenmarkt-Zauchensee', bundesland: 'Salzburg', fallbackLat: 47.381, fallbackLng: 13.425 },  // 55 events
  { code: 'hallein', name: 'Hallein', bundesland: 'Salzburg', fallbackLat: 47.687, fallbackLng: 13.098 },  // 51 events
  { code: 'radstadt', name: 'Radstadt', bundesland: 'Salzburg', fallbackLat: 47.382, fallbackLng: 13.461 },  // 49 events
  { code: 'werfen', name: 'Werfen', bundesland: 'Salzburg', fallbackLat: 47.479, fallbackLng: 13.189 },  // 46 events
  { code: 'krimml', name: 'Krimml', bundesland: 'Salzburg', fallbackLat: 47.222, fallbackLng: 12.172 },  // 39 events
  { code: 'kuchl', name: 'Kuchl (Tennengau)', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 37 events
  { code: 'uttendorf', name: 'Uttendorf', bundesland: 'Salzburg', fallbackLat: 47.277, fallbackLng: 12.566 },  // 33 events
  { code: 'annaberg', name: 'Annaberg-Lungoetz', bundesland: 'Salzburg', fallbackLat: 47.536, fallbackLng: 13.41 },  // 23 events
  { code: 'russbach', name: 'Russbach am Pass Gschütt', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 19 events
  { code: 'embach', name: 'Embach (Pinzgau)', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 18 events
  { code: 'elsbethen', name: 'Elsbethen (Salzburg-Umgebung)', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 17 events
  { code: 'viehhofen', name: 'Viehhofen', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 15 events
  { code: 'eben', name: 'Eben im Pongau', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 15 events
  { code: 'stkoloman', name: 'St. Koloman (Tennengau)', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 12 events
  { code: 'groedig', name: 'Grödig (Salzburg-Umgebung)', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 9 events
  { code: 'eugendorf', name: 'Eugendorf', bundesland: 'Salzburg', fallbackLat: 47.867, fallbackLng: 13.13 },  // 8 events
  { code: 'anthering', name: 'Anthering (Flachgau)', bundesland: 'Salzburg', fallbackLat: 47.349, fallbackLng: 13.06 },  // 1 events

  // ── Steiermark ──
  { code: 'oststeiermark', name: 'Oststeiermark', bundesland: 'Steiermark', fallbackLat: 47.18, fallbackLng: 15.9 },  // 634 events
  { code: 'thermenland', name: 'Thermenland Steiermark', bundesland: 'Steiermark', fallbackLat: 46.878, fallbackLng: 16.02 },  // 348 events
  { code: 'dachstein', name: 'Dachstein-Salzkammergut', bundesland: 'Steiermark', fallbackLat: 47.53, fallbackLng: 13.627 },  // 319 events
  { code: 'ausseerland', name: 'Ausseerland-Salzkammergut', bundesland: 'Steiermark', fallbackLat: 47.608, fallbackLng: 13.783 },  // 244 events
  { code: 'tauplitz', name: 'Tauplitz / Tauplitzalm', bundesland: 'Steiermark', fallbackLat: 47.566, fallbackLng: 14.011 },  // 244 events
  { code: 'spielberg', name: 'Spielberg (Red Bull Ring, Murtal)', bundesland: 'Steiermark', fallbackLat: 47.359, fallbackLng: 14.886 },  // 119 events
  { code: 'erzberg', name: 'Erzberg / Eisenerz', bundesland: 'Steiermark', fallbackLat: 47.359, fallbackLng: 14.886 },  // 95 events
  { code: 'gesaeuse', name: 'Gesaeuse', bundesland: 'Steiermark', fallbackLat: 47.577, fallbackLng: 14.627 },  // 83 events
  { code: 'ramsau', name: 'Ramsau am Dachstein', bundesland: 'Steiermark', fallbackLat: 47.421, fallbackLng: 13.643 },  // 39 events

  // ── Tirol ──
  { code: 'innsbruck', name: 'Innsbruck', bundesland: 'Tirol', fallbackLat: 47.26, fallbackLng: 11.395 },  // 331 events
  { code: 'zillertal', name: 'Zillertal', bundesland: 'Tirol', fallbackLat: 47.169, fallbackLng: 11.875 },  // 294 events
  { code: 'osttirol', name: 'Osttirol', bundesland: 'Tirol', fallbackLat: 46.828, fallbackLng: 12.77 },  // 266 events
  { code: 'seefeld', name: 'Seefeld', bundesland: 'Tirol', fallbackLat: 47.33, fallbackLng: 11.188 },  // 232 events
  { code: 'alpbach', name: 'Alpbachtal', bundesland: 'Tirol', fallbackLat: 47.395, fallbackLng: 11.945 },  // 221 events
  { code: 'kufstein', name: 'Kufstein', bundesland: 'Tirol', fallbackLat: 47.583, fallbackLng: 12.166 },  // 209 events
  { code: 'stubaital', name: 'Stubaital', bundesland: 'Tirol', fallbackLat: 47.085, fallbackLng: 11.31 },  // 180 events
  // skip mirror: innsbruckcard (175 events) — duplicate of canonical region
  { code: 'pillerseetal', name: 'Pillerseetal', bundesland: 'Tirol', fallbackLat: 47.449, fallbackLng: 12.582 },  // 168 events
  { code: 'oetztal', name: 'Oetztal', bundesland: 'Tirol', fallbackLat: 47.014, fallbackLng: 10.86 },  // 164 events
  { code: 'zillertalarena', name: 'Zillertal Arena', bundesland: 'Tirol', fallbackLat: 47.26, fallbackLng: 11.395 },  // 148 events
  { code: 'halltirol', name: 'Hall in Tirol', bundesland: 'Tirol', fallbackLat: 47.289, fallbackLng: 11.508 },  // 141 events
  { code: 'imst', name: 'Imst-Gurgltal', bundesland: 'Tirol', fallbackLat: 47.245, fallbackLng: 10.74 },  // 140 events
  { code: 'tvbpitztal', name: 'Pitztal', bundesland: 'Tirol', fallbackLat: 47.014, fallbackLng: 10.764 },  // 136 events
  { code: 'kitzski', name: 'KitzSki / Kitzbühel-Kirchberg', bundesland: 'Tirol', fallbackLat: 47.446, fallbackLng: 12.391 },  // 126 events
  { code: 'lech', name: 'Lech-Zuers', bundesland: 'Tirol', fallbackLat: 47.211, fallbackLng: 10.142 },  // 119 events
  { code: 'reutte', name: 'Reutte-Naturparkregion', bundesland: 'Tirol', fallbackLat: 47.485, fallbackLng: 10.718 },  // 119 events
  { code: 'hochfuegen', name: 'Hochfügen', bundesland: 'Tirol', fallbackLat: 47.255, fallbackLng: 11.842 },  // 118 events
  { code: 'wipptal', name: 'Wipptal', bundesland: 'Tirol', fallbackLat: 47.085, fallbackLng: 11.46 },  // 89 events
  { code: 'kaiserwinkl', name: 'Kaiserwinkl', bundesland: 'Tirol', fallbackLat: 47.625, fallbackLng: 12.3 },  // 87 events
  { code: 'hochpustertal', name: 'Hochpustertal', bundesland: 'Tirol', fallbackLat: 46.74, fallbackLng: 12.42 },  // 74 events
  { code: 'lechtal', name: 'Lechtal', bundesland: 'Tirol', fallbackLat: 47.261, fallbackLng: 10.555 },  // 56 events
  { code: 'serfaus', name: 'Serfaus-Fiss-Ladis', bundesland: 'Tirol', fallbackLat: 47.039, fallbackLng: 10.602 },  // 50 events
  { code: 'arlberg', name: 'Arlberg', bundesland: 'Tirol', fallbackLat: 47.13, fallbackLng: 10.212 },  // 41 events
  { code: 'stanton', name: 'St. Anton am Arlberg', bundesland: 'Tirol', fallbackLat: 47.128, fallbackLng: 10.268 },  // 41 events
  { code: 'galtuer', name: 'Galtür', bundesland: 'Tirol', fallbackLat: 46.969, fallbackLng: 10.184 },  // 39 events
  { code: 'ischgl', name: 'Ischgl-Paznaun', bundesland: 'Tirol', fallbackLat: 47.01, fallbackLng: 10.293 },  // 39 events
  { code: 'kappl', name: 'Kappl (Paznaun)', bundesland: 'Tirol', fallbackLat: 47.073, fallbackLng: 10.382 },  // 39 events
  { code: 'mayrhofen', name: 'Mayrhofen', bundesland: 'Tirol', fallbackLat: 47.16, fallbackLng: 11.862 },  // 27 events
  { code: 'defereggen', name: 'Defereggental', bundesland: 'Tirol', fallbackLat: 47.26, fallbackLng: 11.395 },  // 17 events
  { code: 'kaltenbach', name: 'Kaltenbach (Zillertal)', bundesland: 'Tirol', fallbackLat: 47.295, fallbackLng: 11.873 },  // 14 events

  // ── Vorarlberg ──
  { code: 'bludenz', name: 'Bludenz', bundesland: 'Vorarlberg', fallbackLat: 47.155, fallbackLng: 9.823 },  // 235 events
  { code: 'klostertal', name: 'Klostertal', bundesland: 'Vorarlberg', fallbackLat: 47.13, fallbackLng: 10.08 },  // 68 events
  { code: 'bezau', name: 'Bezau (Bregenzerwald)', bundesland: 'Vorarlberg', fallbackLat: 47.25, fallbackLng: 9.879 },  // 1 events
  { code: 'reuthe', name: 'Reuthe (Bregenzerwald)', bundesland: 'Vorarlberg', fallbackLat: 47.25, fallbackLng: 9.879 },  // 1 events
  { code: 'bizau', name: 'Bizau (Bregenzerwald)', bundesland: 'Vorarlberg', fallbackLat: 47.25, fallbackLng: 9.879 },  // 1 events

  // ── Kärnten ──
  { code: 'kaernten', name: 'Kaernten', bundesland: 'Kärnten', fallbackLat: 46.724, fallbackLng: 14.091 },  // 2403 events
  // skip mirror: kaerntencard (2403 events) — duplicate of canonical region
  // skip mirror: kaerntenevents (2403 events) — duplicate of canonical region
  { code: 'hohetauern', name: 'Hohe Tauern', bundesland: 'Kärnten', fallbackLat: 46.91, fallbackLng: 13.15 },  // 721 events
  { code: 'badkleinkirchheim', name: 'Bad Kleinkirchheim', bundesland: 'Kärnten', fallbackLat: 46.813, fallbackLng: 13.793 },  // 683 events
  { code: 'woerthersee', name: 'Woerthersee', bundesland: 'Kärnten', fallbackLat: 46.627, fallbackLng: 14.138 },  // 637 events
  { code: 'klagenfurt', name: 'Klagenfurt', bundesland: 'Kärnten', fallbackLat: 46.624, fallbackLng: 14.308 },  // 462 events
  { code: 'klopeinersee', name: 'Klopeiner See / Südkärnten', bundesland: 'Kärnten', fallbackLat: 46.724, fallbackLng: 14.091 },  // 255 events
  { code: 'feldamsee', name: 'Feld am See', bundesland: 'Kärnten', fallbackLat: 46.775, fallbackLng: 13.748 },  // 218 events
  { code: 'nationalpark', name: 'Nationalpark Region', bundesland: 'Kärnten', fallbackLat: 46.928, fallbackLng: 13.2 },  // 169 events
  { code: 'weissensee', name: 'Weissensee', bundesland: 'Kärnten', fallbackLat: 46.713, fallbackLng: 13.3 },  // 166 events
  { code: 'nassfeld', name: 'Nassfeld-Pressegger See', bundesland: 'Kärnten', fallbackLat: 46.559, fallbackLng: 13.28 },  // 152 events
  { code: 'villach', name: 'Villach', bundesland: 'Kärnten', fallbackLat: 46.611, fallbackLng: 13.851 },  // 119 events
  { code: 'rosental', name: 'Rosental', bundesland: 'Kärnten', fallbackLat: 46.54, fallbackLng: 14.18 },  // 98 events
  { code: 'lesachtal', name: 'Lesachtal', bundesland: 'Kärnten', fallbackLat: 46.7, fallbackLng: 12.84 },  // 90 events
  { code: 'kirchbach', name: 'Kirchbach im Gailtal', bundesland: 'Kärnten', fallbackLat: 46.724, fallbackLng: 14.091 },  // 55 events
  { code: 'rennweg', name: 'Rennweg am Katschberg', bundesland: 'Kärnten', fallbackLat: 46.724, fallbackLng: 14.091 },  // 23 events
  { code: 'heiligenblut', name: 'Heiligenblut am Großglockner', bundesland: 'Kärnten', fallbackLat: 47.034, fallbackLng: 12.846 },  // 21 events
  { code: 'hochrindl', name: 'Hochrindl (Nockberge)', bundesland: 'Kärnten', fallbackLat: 46.724, fallbackLng: 14.091 },  // 21 events
  { code: 'malta', name: 'Malta (Maltatal Hohe Tauern)', bundesland: 'Kärnten', fallbackLat: 46.724, fallbackLng: 14.091 },  // 9 events
  { code: 'falkert', name: 'Falkert / Nockberge', bundesland: 'Kärnten', fallbackLat: 46.724, fallbackLng: 14.091 },  // 8 events

  // ── Österreich ──
];

// ─────────────────── API configuration ───────────────────

const API_BASE = 'https://webapi.deskline.net';
const DW_SOURCE = 'desklineweb';

/**
 * Fields requested from the API — GraphQL-like field selection.
 *
 * 2026-09-18: Kriterienbaum, Urlaubsthemen, Dauer, Top-Event, Buchbarkeit,
 * Gästekarten, Kurztext (33) und Bild-Metadaten (KI-Flag, Credit) kommen
 * mit; bis dahin flogen sie weg und 52 % der Feratel-Events standen in
 * "Sonstiges" (Auswertung feratel-facets.ts). `dbCode` braucht die
 * Detail-Abfrage (feratel-details.ts).
 */
const EVENT_FIELDS = [
  'id',
  'dbCode',
  'name',
  'date',
  'hasMoreDates',
  'isTopEvent',
  'onlineBookable',
  'startTimeDurations{time,weekDays,duration}',
  'criteria{groupName,items{name}}',
  'holidayThemes{name}',
  'guestCards{name}',
  'location{place,town,regions,country,coordinate{name,long,lat}}',
  'descriptions(types:[32,33]){description,type}',
  // Feratel image size IDs (probed 2026-05-26):
  //   1   = 1 KB (tiny thumb)
  //   2   = 13 KB (small)
  //   5   = 7 KB (small-ish)
  //   10  = 69 KB (large — sharp on hero, ~1200px wide)  ← we pick this
  //   40  = 24 KB (medium)
  //   50  = 60 KB (large alt)
  //   54  = 302 redirect / empty — was our previous default and produced
  //         pixelated hero images because the listing scraper got nothing
  //         usable back. Replaced 2026-05-26.
  //   100 = 69 KB (large, identical to 10)
  'images(count:3,sizes:[10]){urls,copyright,license,author,resolutionX,resolutionY,ai{isAiGenerated}}',
  'urlFriendlyName',
  'mainCriteria{id,name,value}',
  'eventGroups{id,name}',
].join(',');

/** Wie der Infrastruktur-Client (deskline-client.ts): 400 pro Seite ist live
 *  verprobt; mit 50 brauchte SalzburgerLand (2.996 Events) 60 Seiten. */
const PAGE_SIZE = 400;

/** Detail-Aufrufe pro Lauf (siehe feratel-details.ts). */
const DETAIL_BUDGET = Math.max(0, Number(process.env.FERATEL_DETAIL_BUDGET ?? '900') || 0);
/** Cache-Eintraege juenger als das werden nicht aufgefrischt. */
const DETAIL_MIN_AGE_MS = 6 * 60 * 60 * 1000;
/** 3 Worker x 200 ms liefen im ersten Prod-Lauf in 429-Wellen (Retry-After
 *  28 bis 60 s); 2 x 450 ms bleibt unter der Deskline-Burst-Grenze. */
const DETAIL_CONCURRENCY = 2;
const DETAIL_SPACING_MS = 450;
/** Zeitbudget der Detail-Phase (der Stundenlauf hat 15 min, die Liste braucht ~2). */
const DETAIL_TIME_BUDGET_MS = 6 * 60 * 1000;

/**
 * Concurrency for region scraping. 131 regions sequentially × ~3s API + 500ms
 * delay = 450s — blew past Vercel's 300s function timeout. Parallel pool of 6
 * brings worst case to ~80s while staying well under Feratel's 3500 calls/h IP
 * limit (≤6 concurrent × ≤10 pages = ≤60 in-flight requests).
 */
const SCRAPE_CONCURRENCY = 6;

// ─────────────────── Helper functions ───────────────────

/** Generate a session ID in the format the widget uses */
function generateSessionId(): string {
  return `L${Date.now()}`;
}

/** Strip HTML tags from description */
function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Map Bundesland string from API regions to our Bundesland names */
function mapBundesland(regions: string[] | null, configBundesland: string): string {
  if (!regions || regions.length === 0) return configBundesland;

  const regionStr = regions.join(' ').toLowerCase();

  if (regionStr.includes('burgenland')) return 'Burgenland';
  if (regionStr.includes('wien') || regionStr.includes('vienna')) return 'Wien';
  if (regionStr.includes('niederösterreich') || regionStr.includes('niederoesterreich') || regionStr.includes('lower austria')) return 'Niederösterreich';
  if (regionStr.includes('oberösterreich') || regionStr.includes('oberoesterreich') || regionStr.includes('upper austria')) return 'Oberösterreich';
  if (regionStr.includes('salzburg')) return 'Salzburg';
  if (regionStr.includes('tirol') || regionStr.includes('tyrol')) return 'Tirol';
  if (regionStr.includes('vorarlberg')) return 'Vorarlberg';
  if (regionStr.includes('kärnten') || regionStr.includes('kaernten') || regionStr.includes('carinthia')) return 'Kärnten';
  if (regionStr.includes('steiermark') || regionStr.includes('styria')) return 'Steiermark';

  return configBundesland;
}

/**
 * UTC offset (ms) for Europe/Vienna on a given calendar day — resolved via Intl
 * so DST (CET +01:00 / CEST +02:00) is handled correctly without a tz library.
 * `local = UTC + offset`.
 */
function viennaOffsetMs(year: number, month: number, day: number): number {
  const utcNoon = new Date(Date.UTC(year, month, day, 12, 0, 0));
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Europe/Vienna',
    hour12: false,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(utcNoon);
  const get = (t: string) => parseInt(parts.find((p) => p.type === t)?.value || '0', 10);
  const hour = get('hour') === 24 ? 0 : get('hour');
  const viennaAsUtc = Date.UTC(get('year'), get('month') - 1, get('day'), hour, get('minute'), get('second'));
  return viennaAsUtc - utcNoon.getTime();
}

/**
 * The Deskline API returns naive Europe/Vienna wall-clock times with NO offset
 * (e.g. "2026-06-25T19:00:00"). Written straight to a `timestamptz` column,
 * Postgres read them as UTC — shifting every Feratel event +1h (winter) /
 * +2h (summer), so a 19:00 concert showed as 21:00. We resolve the real Vienna
 * offset for that day and emit a proper UTC ISO string ("…T17:00:00.000Z").
 *
 * Returns null when the input already carries a timezone (`Z` / `±HH:MM`) or
 * isn't a parseable naive datetime — the caller then keeps the original string.
 */
export function feratelLocalToUtcIso(raw: string): string | null {
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number);
  const utcMs = Date.UTC(y, mo - 1, d, h, mi, s || 0) - viennaOffsetMs(y, mo - 1, d);
  return new Date(utcMs).toISOString();
}

// ─────────────────── API response types ───────────────────

interface DesklineEvent {
  id: string;
  dbCode?: string | null;
  name: string;
  date: string;
  hasMoreDates?: boolean;
  isTopEvent?: boolean | null;
  onlineBookable?: boolean | null;
  startTimeDurations?: FeratelStartTimeDuration[] | null;
  criteria?: Array<{ groupName?: string | null; items?: Array<{ name?: string | null }> | null }> | null;
  holidayThemes?: Array<{ name?: string | null }> | null;
  guestCards?: Array<{ name?: string | null }> | null;
  location?: {
    place?: string;
    town?: string;
    regions?: string[];
    country?: string;
    coordinate?: {
      name?: string;
      long?: number;
      lat?: number;
    } | null;
  };
  descriptions?: Array<{
    description: string;
    type: number;
  }>;
  images?: FeratelImage[] | null;
  urlFriendlyName?: string;
  mainCriteria?: {
    id: string;
    name: string;
    value: string;
  } | null;
  eventGroups?: Array<{
    id: string;
    name: string;
  }> | null;
}

interface DesklineResponse {
  data: DesklineEvent[];
  paging: {
    pageNo: number;
    pageSize: number;
    pageCount: number;
    totalRecordCount: number;
  };
  links: {
    prev: string | null;
    next: string | null;
  };
}

// ─────────────────── Scraper ───────────────────

export class FeratelScraper extends BaseScraper {
  readonly name = 'feratel-deskline';

  // Larger delay to be respectful — many regions to scrape
  protected delayMs = 500;

  // Obergrenze pro Region gegen Endlos-Pagination. 500 war zu wenig:
  // SalzburgerLand (2.996), Kärnten (1.633) und Burgenland (759) verloren
  // dadurch ~1.440 Events, die in keiner Teilregion vorkommen (2026-09-18).
  private maxEventsPerRegion = 6000;

  // Listen-Rohdaten je Event-Id (Region + dbCode) fuer die Detail-Phase
  private detailKeys = new Map<string, { region: string; dbCode: string }>();

  // Track seen event IDs to deduplicate across regions
  private seenEventIds = new Set<string>();

  async scrape(): Promise<ScrapedEvent[]> {
    const allEvents: ScrapedEvent[] = [];
    const sessionId = generateSessionId();

    // FERATEL_REGIONS=abtenau,annaberg begrenzt den Lauf (Ops/Debug).
    const only = (process.env.FERATEL_REGIONS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    const regions = only.length > 0 ? REGIONS.filter((r) => only.includes(r.code)) : REGIONS;
    this.log(`Starting Feratel Deskline scrape across ${regions.length} regions (parallel, concurrency=${SCRAPE_CONCURRENCY})`);

    // Parallel pool. 128 regions × sequential = >300s timeout on Vercel.
    // Concurrency 6 stays well under Feratel's 3500 calls/h IP limit
    // (worst case ~6 concurrent × 10 pages = 60 in-flight req — fine).
    // seenEventIds Set is safe under Node's single-threaded event loop —
    // any race produces a few extra dupes the DB upsert (PK) handles cleanly.
    let cursor = 0;
    const worker = async (): Promise<void> => {
      while (cursor < regions.length) {
        const idx = cursor++;
        const region = regions[idx];
        try {
          const events = await this.scrapeRegion(region, sessionId);
          allEvents.push(...events);
          this.log(`${region.name}: ${events.length} events (${this.seenEventIds.size} unique total)`);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          this.log(`${region.name}: FEHLER - ${msg}`);
        }
      }
    };

    await Promise.all(Array.from({ length: SCRAPE_CONCURRENCY }, () => worker()));

    this.log(`Feratel scrape complete: ${allEvents.length} events from ${regions.length} regions`);

    try {
      return await this.applyDetails(allEvents, sessionId);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.log(`Detail-Phase uebersprungen: ${msg}`);
      return allEvents;
    }
  }

  /**
   * Detail-Phase: Cache lesen, Budget an Detailseiten auffrischen, Cache
   * schreiben, dann Adresse/Veranstalter/Link/Preis/weitere Termine in die
   * Events mischen (siehe feratel-details.ts). Ohne Supabase-Zugang oder
   * bei DB-Fehlern bleibt es bei den Listendaten.
   */
  private async applyDetails(events: ScrapedEvent[], sessionId: string): Promise<ScrapedEvent[]> {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.SUPABASE_URL;
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key || process.env.FERATEL_DETAILS === 'off') {
      this.log('Detail-Phase aus (kein Supabase-Zugang oder FERATEL_DETAILS=off)');
      return events;
    }
    const supabase = createClient(url, key, { auth: { persistSession: false } });
    const ids = events.map((e) => e.source_id.replace(/^feratel-/, '')).filter((id) => this.detailKeys.has(id));
    const index = await loadDetailCache(supabase, ids);
    const candidates = selectDetailCandidates(ids, index, DETAIL_BUDGET, DETAIL_MIN_AGE_MS);
    this.log(`Detail-Phase: ${index.detail.size} im Cache, ${candidates.length} werden geholt (Budget ${DETAIL_BUDGET})`);

    const fresh: DetailCacheRow[] = [];
    const started = Date.now();
    let cursor = 0;
    let failed = 0;
    const worker = async (): Promise<void> => {
      while (cursor < candidates.length && Date.now() - started < DETAIL_TIME_BUDGET_MS) {
        const id = candidates[cursor++];
        const keyInfo = this.detailKeys.get(id);
        if (!keyInfo) continue;
        const raw = await this.fetchDetail(keyInfo.region, keyInfo.dbCode, id, sessionId);
        if (!raw) {
          failed++;
          continue;
        }
        const detail = extractFeratelDetail(raw);
        fresh.push({ event_id: id, db_code: keyInfo.dbCode, region: keyInfo.region, fetched_at: new Date().toISOString(), detail });
        index.detail.set(id, detail);
        await this.sleep(DETAIL_SPACING_MS);
      }
    };
    await Promise.all(Array.from({ length: DETAIL_CONCURRENCY }, () => worker()));
    if (fresh.length > 0) await saveDetailCache(supabase, fresh);
    this.log(`Detail-Phase: ${fresh.length} aufgefrischt, ${failed} Fehler, ${Math.round((Date.now() - started) / 1000)} s`);

    const out: ScrapedEvent[] = [];
    for (const event of events) {
      const id = event.source_id.replace(/^feratel-/, '');
      const detail = index.detail.get(id);
      if (!detail) {
        out.push(event);
        continue;
      }
      out.push(...mergeFeratelDetail(event, detail));
    }
    return out;
  }

  private async fetchDetail(region: string, dbCode: string, id: string, sessionId: string): Promise<RawDetail | null> {
    const url = `${API_BASE}/${region}/de/events/${dbCode}/${id}?fields=${DETAIL_FIELDS}`;
    for (let attempt = 1; attempt <= 2; attempt++) {
      try {
        const response = await fetch(url, {
          headers: { Accept: 'application/json', 'DW-Source': DW_SOURCE, 'DW-SessionId': sessionId, 'User-Agent': this.userAgent },
        });
        if (response.status === 429) {
          const retryAfter = Math.min(120, parseInt(response.headers.get('Retry-After') || '30', 10) || 30);
          this.log(`Detail 429, warte ${retryAfter}s`);
          await this.sleep(retryAfter * 1000);
          continue;
        }
        if (!response.ok) return null;
        const json = (await response.json()) as { data?: RawDetail } | RawDetail;
        return ('data' in json && json.data && typeof json.data === 'object' ? json.data : json) as RawDetail;
      } catch (err) {
        if (attempt === 2) this.log(`Detail ${id}: ${err instanceof Error ? err.message : String(err)}`);
        await this.sleep(500);
      }
    }
    return null;
  }

  private async scrapeRegion(region: FeratelRegionConfig, sessionId: string): Promise<ScrapedEvent[]> {
    const events: ScrapedEvent[] = [];
    let pageNo = 0;
    let totalPages = 1;

    while (pageNo < totalPages) {
      const url = `${API_BASE}/${region.code}/de/events?fields=${EVENT_FIELDS}&sortingFields=date&pageNo=${pageNo}&pageSize=${PAGE_SIZE}`;

      const response = await this.fetchApi(url, sessionId);
      if (!response) break;

      totalPages = response.paging.pageCount;

      for (const event of response.data) {
        // Deduplicate: skip events we've already seen from another region
        if (this.seenEventIds.has(event.id)) continue;
        this.seenEventIds.add(event.id);

        const parsed = this.parseEvent(event, region);
        if (parsed) {
          events.push(parsed);
          if (event.dbCode) this.detailKeys.set(event.id, { region: region.code, dbCode: event.dbCode });
        }
      }

      // Respect max events per region
      if (events.length >= this.maxEventsPerRegion) {
        this.log(`${region.name}: reached max ${this.maxEventsPerRegion} events, stopping pagination`);
        break;
      }

      pageNo++;

      // Rate limit between pages
      if (pageNo < totalPages) {
        await this.sleep(300);
      }
    }

    return events;
  }

  private async fetchApi(url: string, sessionId: string): Promise<DesklineResponse | null> {
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const response = await fetch(url, {
          headers: {
            'Accept': 'application/json',
            'DW-Source': DW_SOURCE,
            'DW-SessionId': sessionId,
            'User-Agent': this.userAgent,
          },
        });

        if (response.status === 429) {
          // Rate limited — wait and retry
          const retryAfter = parseInt(response.headers.get('Retry-After') || '60', 10);
          this.log(`Rate limited, waiting ${retryAfter}s...`);
          await this.sleep(retryAfter * 1000);
          continue;
        }

        if (!response.ok) {
          const body = await response.text();
          throw new Error(`HTTP ${response.status}: ${body.substring(0, 200)}`);
        }

        return (await response.json()) as DesklineResponse;
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        this.log(`API attempt ${attempt}/${this.maxRetries} failed: ${msg}`);

        if (attempt < this.maxRetries) {
          await this.sleep(this.delayMs * Math.pow(2, attempt - 1));
        }
      }
    }

    return null;
  }

  /**
   * Clean Deskline event titles that contain raw calendar metadata.
   * Some regions return names like:
   *   "8.4.2026Mi.16:00-18:00UhrKids Soul mit Sofie Amelie Mätzler"
   *   "Mi.19:00-UhrNutzung GemeindeInternÖFFENTLICHThis is some text..."
   * Strip date, day, time, visibility, and placeholder prefixes.
   */
  private cleanTitle(raw: string): string {
    let t = raw.trim();

    // Strip leading dates: "8.4.2026" or "30.5.2026"
    t = t.replace(/^\d{1,2}\.\d{1,2}\.\d{4}/g, '');

    // Strip leading day abbreviations: "Mo." "Di." "Mi." "Do." "Fr." "Sa." "So."
    // The trailing period is MANDATORY — without it the pattern would chop the
    // start off any word that begins with a day abbreviation:
    //   "Fronleichnam" → "onleichnam"  (Fr. of "Fronleichnam")
    //   "Frühschoppen" → "ühschoppen"
    //   "Salzburg"     → "lzburg"      (Sa. of "Salzburg")
    //   "Sommerfest"   → "mmerfest"    (So. of "Sommer")
    //   "Mittwochsmesse" → "ttwochsmesse"
    //   "Dorffest"     → "rffest"
    //   "Mondlauf"     → "ndlauf"
    // The Feratel raw titles that actually use this prefix always include the
    // period ("Mi.19:00-Uhr…", "Fr. 19:30 Konzert"), so requiring `\.` is safe.
    t = t.replace(/^(Mo|Di|Mi|Do|Fr|Sa|So)\.\s*/i, '');

    // Strip time ranges: "16:00-18:00Uhr" or "19:00-Uhr" or "14:00Uhr"
    t = t.replace(/\d{1,2}:\d{2}(-\d{1,2}:\d{2})?-?\s*Uhr/gi, '');

    // Strip repeated dates that appear mid-string
    t = t.replace(/\d{1,2}\.\d{1,2}\.\d{4}/g, '');

    // Strip visibility markers: "InternÖFFENTLICH", "ÖFFENTLICH", "Intern"
    t = t.replace(/Intern(?:ÖFFENTLICH|öffentlich)?|ÖFFENTLICH|öffentlich/g, '');

    // Strip "This is some text..." placeholder
    t = t.replace(/This is some text[.…]*/gi, '');

    // Strip "Nutzung Gemeinde" prefix (internal booking label)
    t = t.replace(/^Nutzung\s+Gemeinde\s*/i, '');

    // Clean up leftover whitespace, dots, dashes at start
    t = t.replace(/^[\s.,\-:]+/, '').replace(/\s+/g, ' ').trim();

    return t;
  }

  private parseEvent(event: DesklineEvent, region: FeratelRegionConfig): ScrapedEvent | null {
    if (!event.name || !event.date) return null;

    const title = this.cleanTitle(event.name);
    if (title.length < 3) return null;

    // Parse date — API returns naive Europe/Vienna local time "2026-03-29T16:00:00"
    // (no offset). Convert to a real UTC instant; writing the naive string to the
    // timestamptz column made Postgres misread it as UTC (+1h/+2h shift).
    const startDate = feratelLocalToUtcIso(event.date) ?? event.date;

    // Location (fn-25 B3): `place` ist der Veranstaltungsort, `town` der
    // ausdrücklich genannte Ort. Beides getrennt weitergeben; kein
    // Regionsname und keine Stadt als Ersatz-Venue.
    const loc = event.location;
    const place = loc?.place?.trim();
    const town = loc?.town?.trim();
    const locationName = place || undefined;

    // Koordinaten nur aus der API. Ein Regionsmittelpunkt ist keine
    // Event-Position (vorher landeten 4.247 Live-Events auf ~30 geteilten
    // Fallback-Punkten). Liegt nur ein Ort ohne Venue vor, ist die
    // API-Koordinate ein Ortsmittelpunkt.
    const apiLat = loc?.coordinate?.lat;
    const apiLng = loc?.coordinate?.long;
    const hasApiCoords = typeof apiLat === 'number' && typeof apiLng === 'number' && !(apiLat === 0 && apiLng === 0);
    const lat = hasApiCoords ? apiLat : undefined;
    const lng = hasApiCoords ? apiLng : undefined;
    const coordsPrecision = hasApiCoords ? (place ? 'venue' : 'municipality') : undefined;
    // Deskline liefert Ländernamen („ÖSTERREICH", „DEUTSCHLAND"); die
    // Zeile und der Länderfilter der API erwarten ISO-Codes.
    const country = loc?.country?.trim() ? normalizeCountryCode(loc.country) : undefined;

    // Bundesland — derive from API regions data or use config
    const bundesland = mapBundesland(loc?.regions ?? null, region.bundesland);

    // Description: Langtext (32), sonst Kurztext (33)
    let description: string | undefined;
    const rawDescription = pickFeratelDescription(event.descriptions);
    if (rawDescription) {
      description = stripHtml(rawDescription);
      if (description.length > 1000) {
        description = description.substring(0, 997) + '...';
      }
    }

    // Image URL: erstes Foto, das nicht als KI-generiert markiert ist
    let imageUrl: string | undefined;
    const picked = pickFeratelImage(event.images);
    if (picked) imageUrl = this.cleanImageUrl(picked.url);

    // Endzeit aus der Dauer (naive Wandzeit -> UTC wie das Startdatum)
    const localEnd = feratelLocalEnd(event.date, event.startTimeDurations);
    const endDate = localEnd ? (feratelLocalToUtcIso(localEnd) ?? undefined) : undefined;

    // Source URL — deliberately null.
    //
    // The Deskline API (webapi.deskline.net) requires a `DW-Source: desklineweb`
    // header and is not a user-facing page. Pointing source_url at the API
    // endpoint fails for both humans (404/400 in a browser) and for our
    // enrichment fetcher (which doesn't know about the auth header).
    //
    // Each region has its own user-facing portal (e.g. woerthersee.com,
    // salzkammergut.at, lungau.at) with URL patterns like
    //   /veranstaltungen/<slug>.html?tvbEventId=<id>
    // but the API response doesn't include a direct webUrl/portalUrl field
    // and portal URL patterns differ per region — not worth hard-coding a
    // region→portal mapping here.
    //
    // Downstream effect: the enrichment fetcher sees source_url=null and
    // skips the page-fetch step. Claude still classifies cleanly from
    // title + description + location + organizer metadata.
    //
    // The `urlFriendlyName` slug is dropped intentionally — not useful
    // without a portal domain to pin it to. Referenced here for future
    // work: once we have a region→portal-domain map, we can reconstruct
    // `https://{portal}.at/veranstaltung/{slug}` properly.
    // const slug = event.urlFriendlyName || event.id;
    const sourceUrl: string | null = null;

    // Kategorie: Kriterienbaum der Region (eindeutig -> gesperrt), sonst
    // Vorgabe aus dem Baum bzw. Textheuristik als schwacher Prior
    const criteria: FeratelCriterion[] = (event.criteria ?? []).map((c) => ({
      groupName: c.groupName ?? null,
      items: (c.items ?? []).map((i) => i.name ?? '').filter(Boolean),
    }));
    const fromCriteria = feratelCategoryFromCriteria(criteria, event.mainCriteria?.name ?? null);
    const category = fromCriteria.category ?? categorizeEvent(title + ' ' + (description || ''));

    // Tags: eindeutige Kategorie -> kanonische Tags (werden gespeichert);
    // sonst Rohbegriffe der Quelle als Signal fuer den Klassifizierer
    const facets = feratelFacets({
      holidayThemes: (event.holidayThemes ?? []).map((t) => t.name ?? '').filter(Boolean),
      criteria,
      isTopEvent: event.isTopEvent,
      onlineBookable: event.onlineBookable,
      guestCards: (event.guestCards ?? []).map((g) => g.name ?? '').filter(Boolean),
    });
    const tags: string[] = fromCriteria.unambiguous ? [...fromCriteria.tags] : [];
    if (!fromCriteria.unambiguous) {
      for (const c of criteria) {
        if (c.groupName) tags.push(c.groupName);
        tags.push(...c.items);
      }
      tags.push(...fromCriteria.categories);
      if (event.mainCriteria?.name) tags.push(event.mainCriteria.name);
    }
    for (const group of event.eventGroups ?? []) {
      if (group.name && !fromCriteria.unambiguous) tags.push(group.name);
    }
    tags.push(...facets.rawTags);
    const uniqueTags = [...new Set(tags.map((t) => t.trim()).filter(Boolean))];

    return {
      source_id: `feratel-${event.id}`,
      source_name: 'feratel-deskline',
      source_url: sourceUrl,
      title,
      description,
      start_date: startDate,
      end_date: endDate,
      location_name: locationName,
      city: town || undefined,
      latitude: lat,
      longitude: lng,
      coords_precision: coordsPrecision,
      country,
      bundesland,
      category,
      category_locked: fromCriteria.unambiguous || undefined,
      category_lock_reason: fromCriteria.unambiguous ? 'feratel criteria map' : undefined,
      image_url: imageUrl,
      image_credit: picked?.credit ?? undefined,
      tags: uniqueTags.length > 0 ? uniqueTags : undefined,
      audience: facets.audience,
      setting: facets.setting,
      occasion_tags: facets.occasion_tags,
      price_flags: facets.price_flags,
      language: facets.language ?? undefined,
      is_family_friendly: facets.is_family_friendly ?? undefined,
    };
  }
}

function sameStreetAndZip(a: FeratelAddress, b: FeratelAddress | null): boolean {
  if (!b) return false;
  const key = (s: string | null) => (s ?? '').toLowerCase().replace(/[^a-z0-9äöüß]+/g, '');
  return key(a.street) === key(b.street) && key(a.zip) === key(b.zip) && (key(a.street) !== '' || key(a.zip) !== '');
}

const STREET_WITH_NUMBER = /(?:str\.?|stra(?:ß|ss)e|gasse|weg|platz|allee)\s*\d/i;

/** „Liftstr. 216" und „Liftstraße 216" sind dieselbe Angabe. */
function streetKey(s: string): string {
  return s.toLowerCase().replace(/ß/g, 'ss').replace(/str\.?(?=\s*\d)/g, 'strasse').replace(/[^a-z0-9äöü]+/g, '');
}

/**
 * Privatanschrift statt Veranstaltungsort: Wer einen Termin selbst einträgt,
 * steht in Deskline oft auch als Venue (Typ 32) mit der eigenen Anschrift.
 * Nennt der Ortstext der Liste selbst eine andere Straße mit Hausnummer
 * („vor der Feinspitzerei, Liftstr. 216" neben der Wohnadresse, Prod
 * 2026-12-15), ist die Anschrift der Person nicht der Veranstaltungsort und
 * darf nirgends gespeichert werden, auch nicht als Rohwert der Zeile.
 */
export function isOrganizerHomeAddress(locationName: string | null | undefined, venue: FeratelAddress | null, organizer: FeratelAddress | null): boolean {
  if (!locationName || !venue?.street || venue.company || !venue.name) return false;
  if (!sameStreetAndZip(venue, organizer)) return false;
  return STREET_WITH_NUMBER.test(locationName) && !streetKey(locationName).includes(streetKey(venue.street));
}

/** Liegt die Quellkoordinate im Bundesland der Venue-PLZ statt im genannten? */
function coordsInVenueBundesland(event: ScrapedEvent, venuePlz: string | null): boolean {
  if (typeof event.latitude !== 'number' || typeof event.longitude !== 'number' || !venuePlz) return false;
  const declared = bundeslandToId(event.bundesland);
  const venueBl = getBundeslandFromPLZ(venuePlz);
  if (!declared || !venueBl || venueBl === declared) return false;
  try {
    return bundeslandFromPolygon(event.latitude, event.longitude) === venueBl;
  } catch {
    return false;
  }
}

/**
 * Gehört die Venue-Adresse der Detailseite zum Event? Deskline führt unter
 * Typ 32 teils die Büroadresse des Veranstalters (Prod 2026-10-14:
 * „Europolis Entertainment, Hollergasse 32/6, 1150 Wien" für Konzerte in
 * Klagenfurt und Eisenstadt; mit der PLZ landeten beide in Wien). Die
 * Adresse zählt nur, wenn sie in der Gemeinde des Listen-Orts liegt oder die
 * Liste keinen Ort nennt. Ausnahme Grenzregion (Dachstein West, Katschberg):
 * die Liste nennt den Ort des Tourismusverbands, die Koordinate der Quelle
 * liegt aber im Bundesland der Venue; dann erklärt die Venue die Koordinate.
 * Lässt sich nicht entscheiden, ob die Venue im Ort liegt (Ort nicht in der
 * Stammdatei), zählt eine eigene Venue-Angabe, die Anschrift des
 * Veranstalters aber nicht: sie belegt keinen Veranstaltungsort.
 */
export function feratelVenueBelongsToEvent(event: ScrapedEvent, venue: FeratelAddress, organizer: FeratelAddress | null): boolean {
  const town = event.city?.trim();
  if (!town) return true;
  if (event.country && normalizeCountryCode(event.country) !== 'AT') return true;
  const relation = addressPlaceRelation(town, { postal_code: venue.zip, city: venue.city }, bundeslandToId(event.bundesland));
  if (relation === 'same') return true;
  if (coordsInVenueBundesland(event, austrianPlz(venue.zip))) return true;
  if (relation === 'different') return false;
  return !sameStreetAndZip(venue, organizer);
}

/**
 * Detail-Auszug in ein Listen-Event mischen und die weiteren Termine als
 * eigene Zeilen (`feratel-<id>:<datum>`) anlegen. Der erste Termin ist der
 * Listentermin selbst (gleiche source_id, damit Slug und Verlauf bleiben).
 */
export function mergeFeratelDetail(event: ScrapedEvent, detail: FeratelDetail): ScrapedEvent[] {
  const organizer = detail.organizer;
  // Eine Venue in einem anderen Ort bleibt Veranstalterangabe: Adresse und
  // PLZ bleiben leer, der Resolver nimmt den genannten Ort. Eine früher
  // gespeicherte Adresse fällt mit (address_rejected).
  const venueFits = !detail.venue || feratelVenueBelongsToEvent(event, detail.venue, organizer);
  const venue = venueFits ? detail.venue : null;
  // Der Ort stimmt, die Straße ist die Privatanschrift: nur sie fällt weg.
  const organizerHome = isOrganizerHomeAddress(event.location_name, venue, organizer);
  const extraLines: string[] = [];
  if (detail.meetingPoint) extraLines.push(`Treffpunkt: ${detail.meetingPoint}`);
  if (detail.opening) extraLines.push(`Öffnungszeiten: ${detail.opening}`);
  if (detail.suitableFor) extraLines.push(`Geeignet für: ${detail.suitableFor}`);
  let description = event.description;
  if (extraLines.length > 0) {
    const extra = extraLines.join('\n');
    description = description ? `${description}\n\n${extra}` : extra;
    if (description.length > 1500) description = `${description.slice(0, 1497)}...`;
  }
  const priceFlags = [...(event.price_flags ?? [])];
  const parsedPrice = parseFeratelPrice(detail.price);
  if (parsedPrice && parsedPrice.min === 0 && !priceFlags.includes('freier-eintritt')) priceFlags.push('freier-eintritt');
  if (detail.handicap.length > 0 && !priceFlags.includes('barrierefrei')) priceFlags.push('barrierefrei');

  const base: ScrapedEvent = {
    ...event,
    description,
    source_url: detail.website ?? event.source_url,
    ticket_url: detail.ticketUrl ?? event.ticket_url,
    organizer: organizer?.company ?? organizer?.name ?? event.organizer,
    address: organizerHome ? undefined : venue?.street ?? event.address,
    postal_code: venue?.zip ?? event.postal_code,
    ...(venueFits ? {} : { address_rejected: 'venue_other_town' as const }),
    ...(organizerHome ? { address_rejected: 'organizer_home' as const } : {}),
    city: event.city ?? venue?.city ?? undefined,
    location_name: event.location_name ?? venue?.company ?? undefined,
    price_text: detail.price ?? event.price_text,
    // Zahlen zum Text, damit Preis-Gruppe, price_tier und Kartenfilter
    // zusammenpassen (vorher zeigte ein 69-Euro-Ausflug "Eintritt frei",
    // weil price_tier noch vom alten Enrichment stammte)
    ...(parsedPrice ? { price_min: parsedPrice.min, price_max: parsedPrice.max ?? undefined } : {}),
    price_flags: priceFlags,
  };

  // Termine: Deskline liefert rollierend die naechsten drei. Jeder bekommt
  // eine eigene Zeile mit Datum in der Kennung, auch der Listentermin: die
  // Basiszeile (Kennung ohne Datum) wandert mit dem Listentermin weiter, und
  // ohne eigene Zeile fror der Termin des Listentags ein (Dedup kippte den
  // Primary, Prod 2026-10-09). Der Dedup verbirgt die Basiszeile hinter der
  // Terminzeile (dedup-cluster isWanderingBase).
  const out: ScrapedEvent[] = [base];
  const seenDays = new Set<string>();
  for (const occ of detail.occurrences) {
    const startUtc = feratelLocalToUtcIso(occ.localStart);
    if (!startUtc) continue;
    const day = startUtc.slice(0, 10);
    if (seenDays.has(day)) continue;
    seenDays.add(day);
    const localEnd = feratelLocalEnd(occ.localStart, occ.duration > 0 ? [{ time: occ.localStart.slice(11, 16), duration: occ.duration }] : null);
    out.push({
      ...base,
      source_id: `${event.source_id}:${occ.localStart.slice(0, 10)}`,
      start_date: startUtc,
      end_date: localEnd ? (feratelLocalToUtcIso(localEnd) ?? undefined) : undefined,
    });
  }
  return out;
}
