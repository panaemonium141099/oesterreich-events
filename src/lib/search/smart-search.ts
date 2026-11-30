/**
 * runSmartSearch — die komplette Smart-Suche-Pipeline als aufrufbare
 * Funktion (fn-19 Phase B: Code-Motion aus /api/search/semantic, damit
 * der Concierge-Chat sie als Tool nutzen kann; die Route ist jetzt nur
 * noch eine dünne HTTP-Hülle darüber).
 *
 * Ablauf (MASTERPLAN §6 — KI pro QUERY statt pro Event):
 *   1. Regex-Parser zieht harte Filter (Datum, Preis, Ort) aus der Anfrage
 *   2. EIN Gemini-2.5-Flash-Call übersetzt den Rest in unsere Taxonomie
 *      (Kategorien/Tags/Audiences/Occasions/Vibes + freie Suchbegriffe)
 *      — hart Whitelist-validiert gegen enrichment-taxonomy.ts
 *   3. Parallele indexierte DB-Queries (Kategorie / Facetten-Overlap /
 *      ilike-Textsuche) holen Kandidaten
 *   4. Deterministisches Ranking (smart-query.ts) → top-N
 *
 * fn-18.6 (Epic E9) — zweiter, additiver Retrieval-Pfad für
 * Freizeit-POIs (`poi_activities`):
 *   - `intent.contentTypes` (['event'] | ['activity'] | beides) gated die
 *     Pfade. Enthält es kein 'event', wird fetchCandidates INKLUSIVE
 *     Top-Score-Fallback GAR NICHT aufgerufen und matches bleibt [].
 *   - Der Aktivitäts-Pfad läuft über die SQL-RPC `search_activities`
 *     (indexgestütztes trgm-Ranking auf `name`), NICHT über PostgREST.
 *   - Ort und contentTypes werden DETERMINISTISCH bestimmt
 *     (detectGemeindeInQuery / detectActivityIntent) — das LLM ist nur
 *     Ergänzung, damit die Aktivitäts-Suche auch ohne Gemini funktioniert.
 *
 * Degradation: ohne GEMINI_API_KEY (oder bei Gemini-Fehler/-Timeout)
 * läuft die Suche rein deterministisch weiter (Regex-Filter + Volltext
 * über die Wörter der Query) — schlechter, aber nie kaputt.
 */

import { GoogleGenAI, Type } from '@google/genai';
import OpenAI from 'openai';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { isQuotaExhausted } from '@/lib/search/gemini-error';
import { collapseSeries, pickFallbackTerms } from '@/lib/search/smart-fallback';
import { TtlCache } from '@/lib/search/search-cache';
import { dropsOf, hasDrops, withoutSignals } from '@/lib/search/smart-without';
import {
  parseQuery,
  validateIntent,
  intentHasNoFacets,
  rankCandidates,
  detectActivityIntent,
  detectGemeindeInQuery,
  detectRadiusKm,
  isWasteOrAdminEvent,
  extractActivitySearchTerm,
  rankActivityCandidates,
  emptySearchIntent,
  isBundeslandId,
  CITIES,
  BUNDESLAENDER_KEYS,
  CONTENT_TYPES,
  DEFAULT_ACTIVITY_RADIUS_KM,
  type DetectedLocation,
  type DetectedGemeinde,
  type SearchIntent,
  type ContentType,
  type CandidateEvent,
  type ActivityCandidate,
} from '@/lib/search/smart-query';
import type { ActivitySearchMatch, PublicActivityImage } from '@/lib/activities/public-types';
import { viennaDayStart, viennaToday } from '@/lib/utils/event-time';
import {
  PRIMARY_CATEGORIES,
  TAGS,
  AUDIENCES,
  VIBES,
  OCCASIONS,
} from '@/lib/category-classifier/enrichment-taxonomy';
import { SITE_COUNTRY } from '@/lib/site-country';
import { REGION_COLUMN } from '@/lib/site/region-filter';

const INTENT_MODEL = 'gemini-2.5-flash';
/**
 * Derselbe Schalter wie Chat und Concierge (CONCIERGE_PROVIDER). Bis
 * 2026-10-23 hing der Intent fest an Gemini: bei mehr als ~10 Suchen pro
 * Minute lief der Free-Tier-Key ins Ratenlimit, der Fehler wurde nur in
 * Development geloggt, und die Beispiel-Chips der UI lieferten still null
 * Treffer. Jetzt: Primär-Anbieter aus der Env, der andere als Reserve.
 */
const INTENT_PROVIDER: 'gemini' | 'openai' =
  process.env.CONCIERGE_PROVIDER === 'openai' ? 'openai' : 'gemini';
const OPENAI_INTENT_MODEL = 'gpt-4o-mini';
const INTENT_TIMEOUT_MS = 4000;
const INTENT_BACKUP_TIMEOUT_MS = 3000;
/** Kandidaten pro Retrieval-Pfad — klein genug für die Micro-Instanz,
 *  groß genug dass das Ranking echte Auswahl hat. */
const CANDIDATES_PER_PATH = 60;
/** POI-Shortlist aus der RPC (vor dem Description-Sekundär-Scoring). */
const ACTIVITY_SHORTLIST = 24;
/** Wie viele POIs maximal in `activityMatches` landen. */
const ACTIVITY_RESULT_LIMIT = 8;

const EVENT_COLS =
  'id, title, description, start_date, end_date, location_name, postal_code, address, district, bundesland, latitude, longitude, category, tags, image_url, price_text, price_tier, slug, audience, vibe, occasion_tags, is_student_friendly, is_family_friendly, duration_type, event_score';

/** Wird geworfen, wenn Supabase-Env fehlt oder das Retrieval stirbt —
 *  die Route mappt das auf 503, der Chat-Tool-Pfad auf ein leeres
 *  Ergebnis mit Fehler-Notiz ans Modell. */
export class SmartSearchUnavailableError extends Error {}

export interface SmartSearchPayload {
  query: string;
  parsed: {
    embedded_text: string;
    after_date: string | null;
    before_date: string | null;
    max_price_tier: string | null;
    signals: string[];
    location_district: string | null;
    location_bundesland: string | null;
    content_types: ContentType[];
    /**
     * Ehrliche Leere (2026-10-23): konkrete Suchbegriffe, für die der
     * Text-Pfad im Filterfenster nichts fand. `matches` enthält dann nur
     * Beifang aus Kategorie/Facetten ("oldtimer treffen niederösterreich"
     * zeigte Kleidungstausch und Jahreshauptversammlung, als wäre es ein
     * Treffer). Die UI sagt es so, statt es als Treffer zu verkaufen.
     */
    unmatched_terms: string[];
  };
  matches: SmartMatch[];
  count: number;
  activityMatches: ActivitySearchMatch[];
}

/**
 * Serien (derselbe Titel am selben Ort an mehreren Tagen) sind EINE Karte:
 * der nächste Termin plus `series_count`/`series_dates` der übrigen.
 * "Weihnachtsmarkt Salzburg" belegte vorher sechs von acht Plätzen mit zwei
 * Märkten an je drei Tagen.
 */
export type SmartMatch = CandidateEvent & {
  series_count?: number;
  series_dates?: string[];
};

export interface SmartSearchOptions {
  /** fn-19 Phase B: Chat-Tools erzwingen ihren Pfad explizit, statt ihn
   *  aus der Query zu erraten. Die /api/search/semantic-Route nutzt das
   *  NICHT — ihr Verhalten bleibt exakt wie vorher. */
  forceContentTypes?: ContentType[];
  /**
   * Erkannte Angaben, die nicht gelten sollen (Schlüssel der
   * „Verstanden“-Chips, siehe smart-without.ts). Die Anfrage bleibt, wie
   * sie getippt wurde; nur diese Filter fallen weg.
   */
  without?: string[];
}

/**
 * Die Deutung einer Anfrage, 15 Minuten je Instanz. Gelesen wird nur, wenn
 * eine Angabe entfernt wird (`without`): dieselbe Anfrage wurde dann eben
 * erst gedeutet, und jedes Entfernen kostete sonst einen weiteren
 * Modell-Aufruf aus dem geteilten Kontingent.
 */
const intentCache = new TtlCache<{ intent: SearchIntent; provider: 'gemini' | 'openai' }>(15 * 60_000);

// ────────────────────────────────────────────────────────────────────
// Intent-Extraktion — ein Gemini-Call pro Suche (~0,02 Cent), ersetzt
// sowohl das Query-Embedding als auch den separaten Location-AI-Call
// der alten Route. Whitelist-Guard: validateIntent() verwirft alles,
// was nicht wörtlich im Taxonomie-Vokabular steht.
// ────────────────────────────────────────────────────────────────────

function buildIntentSystemInstruction(): string {
  const locationVocab = [
    ...new Set([...Object.keys(CITIES), ...Object.keys(BUNDESLAENDER_KEYS)]),
  ].join(', ');
  return `Du übersetzt eine österreichische Freizeit-Suchanfrage in strukturierte Facetten. Die Datenbank enthält ZWEI Bestände: Veranstaltungen (events) und dauerhafte Freizeit-Ziele/POIs (activities: Bäder, Thermen, Sommerrodelbahnen, Klettersteige, Hochseilgärten, Museen, Aussichtstürme, Erlebniswege …).

Erlaubte categories (max 3, exakte Schreibweise): ${PRIMARY_CATEGORIES.join(' | ')}
Erlaubte tags (max 8): ${TAGS.join(', ')}
Erlaubte audiences (max 3): ${AUDIENCES.join(', ')}
Erlaubte occasions (max 3): ${OCCASIONS.join(', ')}
Erlaubte vibes (max 3): ${VIBES.join(', ')}
Erlaubte contentTypes: ${CONTENT_TYPES.join(', ')}
Erlaubte locations (Städte/Bundesländer): ${locationVocab}

Regeln:
- Wähle NUR Werte aus den Listen oben, in exakt dieser Schreibweise. Nichts erfinden.
- contentTypes: ["event"] wenn nach Veranstaltungen/Terminen gefragt wird (Default). ["activity"] wenn nach einem ORT/einer Einrichtung gefragt wird, die dauerhaft existiert — "wo kann ich mountaincart fahren", "was tun bei Regen in Graz", "Ausflugsziel mit Kindern", "Therme in der Nähe". Beides, wenn wirklich beides gemeint sein kann.
- searchTerms: 1-4 konkrete Suchwörter für die Volltextsuche (Künstler, Genre, Eventart, POI-Art) — NUR wenn die Anfrage konkrete Begriffe enthält, die über die Facetten hinausgehen (z.B. Band-Name, "Flohmarkt", "Krampuslauf", "Mountaincart", "Hochseilgarten"). Allgemeine Wörter wie "Event", "etwas", "cool" weglassen.
- location: erwähnter Ort als EIN Wert aus der Location-Liste (Tippfehler korrigieren: "eisenstad" → eisenstadt, "burgnland" → burgenland). Kein Ort erwähnt oder unbekannt → null.
- Interpretiere Absichten: "saufen gehen" → Nightlife & Party + ausgehen; "was mit Kindern" → Familie & Kinder + family-Tags; "romantisch" → date-night.
- Lieber wenige treffende Facetten als viele lose.`;
}

function intentUserPrompt(query: string, intentText: string): string {
  return `Suchanfrage: "${query}"\nKern-Intent (Datum/Preis-Wörter bereits entfernt): "${intentText}"`;
}

/**
 * Intent-Fehler IMMER loggen (Prod eingeschlossen): bis 2026-10-23 stand
 * hier `if (NODE_ENV === 'development')`, und niemand sah, dass der
 * Gemini-Pfad bei Last ausfiel. Ein erschöpftes Kontingent und ein
 * Ratenlimit sind Betriebszustände, keine Entwickler-Details.
 */
function logIntentFailure(provider: string, e: unknown): void {
  const status = (e as { status?: unknown })?.status;
  const kind = isQuotaExhausted(e) ? 'quota/rate-limit' : 'error';
  const msg = e instanceof Error ? e.message.slice(0, 200) : String(e).slice(0, 200);
  console.error(`[smart-search/intent] ${provider} ${kind}${status ? ` (status ${status})` : ''}: ${msg}`);
}

async function extractIntentViaGemini(
  query: string,
  intentText: string,
  geminiKey: string,
): Promise<SearchIntent | null> {
  const ai = new GoogleGenAI({ apiKey: geminiKey });
  try {
    const resp = await ai.models.generateContent({
      model: INTENT_MODEL,
      contents: intentUserPrompt(query, intentText),
      config: {
        systemInstruction: buildIntentSystemInstruction(),
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            categories: { type: Type.ARRAY, items: { type: Type.STRING } },
            tags: { type: Type.ARRAY, items: { type: Type.STRING } },
            audiences: { type: Type.ARRAY, items: { type: Type.STRING } },
            occasions: { type: Type.ARRAY, items: { type: Type.STRING } },
            vibes: { type: Type.ARRAY, items: { type: Type.STRING } },
            searchTerms: { type: Type.ARRAY, items: { type: Type.STRING } },
            location: { type: Type.STRING, nullable: true },
            contentTypes: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
        },
        thinkingConfig: { thinkingBudget: 0 },
        maxOutputTokens: 400,
        temperature: 0,
      },
    });
    const text = resp.text;
    if (!text) return null;
    return validateIntent(JSON.parse(text));
  } catch (e) {
    logIntentFailure('gemini', e);
    return null;
  }
}

/** Gleiche Anweisung, gleiches Schema, OpenAI im JSON-Modus. */
async function extractIntentViaOpenAI(
  query: string,
  intentText: string,
  openaiKey: string,
): Promise<SearchIntent | null> {
  try {
    const client = new OpenAI({ apiKey: openaiKey });
    const resp = await client.chat.completions.create({
      model: OPENAI_INTENT_MODEL,
      messages: [
        { role: 'system', content: buildIntentSystemInstruction() + '\nAntworte als JSON-Objekt mit den Feldern categories, tags, audiences, occasions, vibes, searchTerms (Arrays aus Strings), location (String oder null), contentTypes (Array).' },
        { role: 'user', content: intentUserPrompt(query, intentText) },
      ],
      response_format: { type: 'json_object' },
      max_tokens: 400,
      temperature: 0,
    });
    const text = resp.choices[0]?.message?.content;
    if (!text) return null;
    return validateIntent(JSON.parse(text));
  } catch (e) {
    logIntentFailure('openai', e);
    return null;
  }
}

function withTimeout<T>(p: Promise<T | null>, ms: number, label: string): Promise<T | null> {
  return Promise.race([
    p,
    new Promise<null>(resolve => setTimeout(() => {
      console.error(`[smart-search/intent] ${label} timeout after ${ms} ms`);
      resolve(null);
    }, ms)),
  ]);
}

/**
 * Primär-Anbieter laut CONCIERGE_PROVIDER, der andere als Reserve, jeder
 * mit eigenem Timeout. Liefert den Intent und den Anbieter, der ihn
 * geliefert hat (Signal `intent:provider:<name>`).
 */
export async function extractIntent(
  query: string,
  intentText: string,
  keys: { gemini?: string; openai?: string },
  provider: 'gemini' | 'openai' = INTENT_PROVIDER,
): Promise<{ intent: SearchIntent; provider: 'gemini' | 'openai' } | null> {
  const order: Array<'gemini' | 'openai'> = provider === 'openai' ? ['openai', 'gemini'] : ['gemini', 'openai'];
  let first = true;
  for (const p of order) {
    const key = p === 'openai' ? keys.openai : keys.gemini;
    if (!key) continue;
    const timeout = first ? INTENT_TIMEOUT_MS : INTENT_BACKUP_TIMEOUT_MS;
    first = false;
    const intent = await withTimeout(
      p === 'openai' ? extractIntentViaOpenAI(query, intentText, key) : extractIntentViaGemini(query, intentText, key),
      timeout,
      p,
    );
    if (intent) return { intent, provider: p };
  }
  return null;
}

/** Intent-Location (String vom LLM) → DetectedLocation via Whitelist. */
function resolveIntentLocation(loc: string | null): DetectedLocation | null {
  if (!loc) return null;
  if (CITIES[loc]) return CITIES[loc];
  if (BUNDESLAENDER_KEYS[loc]) return { districts: null, bundesland: BUNDESLAENDER_KEYS[loc] };
  return null;
}

// ────────────────────────────────────────────────────────────────────
// Kandidaten-Retrieval — normale indexierte Queries statt pgvector
// ────────────────────────────────────────────────────────────────────

interface HardFilters {
  afterIso: string;
  beforeIso: string | null;
  districts: string[] | null;
  bundesland: string | null;
  priceTiers: string[] | null;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function baseQuery(supabase: SupabaseClient<any>, hard: HardFilters) {
  // Land IMMER mitfiltern: Anfragen ohne erkannten Ort (und der
  // Fallback) haben sonst weder Land noch Bundesland als Filter, und
  // DE/CH-Events aus dem Eventim-Feed (bundesland NULL) würden Kandidaten.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let q = (supabase.from('events') as any)
    .select(EVENT_COLS)
    .eq('visibility', 'public')
    .eq('country', SITE_COUNTRY)
    .in('publish_status', ['published', 'published_low_confidence'])
    .gte('start_date', hard.afterIso);
  if (hard.beforeIso) q = q.lte('start_date', hard.beforeIso);
  // bundesland IMMER mitfiltern, auch wenn districts gesetzt sind: auf
  // district existiert kein Index — ohne den bundesland-Filter walkt der
  // Planner alle ~90k Zukunfts-Events (gemessen: statement timeout bei
  // "konzert in graz"). MIT bundesland nutzt er den Composite-Index
  // idx_events_bundesland_start_date und district wird zum billigen
  // Restfilter über wenige tausend Zeilen. Trade-off: Events mit
  // korrektem district aber NULL-bundesland fallen raus (~100/Stadt) —
  // behoben durch die Bundesland-Normalisierung in MASTERPLAN §10.4.
  // .in() quotet Werte mit Leerzeichen/Klammern ('graz (stadt)') sicher.
  if (hard.bundesland) q = q.eq(REGION_COLUMN, hard.bundesland);
  if (hard.districts) q = q.in('district', hard.districts);
  if (hard.priceTiers) q = q.in('price_tier', hard.priceTiers);
  return q;
}

/**
 * Ergebnis eines PostgREST-Aufrufs entpacken: Fehler LOGGEN statt still
 * zu schlucken (ein fehlgeschlagener Pfad soll die anderen nicht killen,
 * aber sichtbar sein), dann data oder [].
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function takeData(r: any, label: string): CandidateEvent[] {
  if (r?.error) console.error(`[smart-search] ${label} failed:`, r.error);
  return (r?.data ?? []) as CandidateEvent[];
}

/**
 * WICHTIG zur Sortierung (empirisch gemessen, 2026-07-07):
 * `event_score DESC NULLS LAST` — und das `nullsFirst:false` ist hier
 * KEIN Versehen, sondern der Kern des Plans: es bricht absichtlich die
 * Sortier-Richtung des Index `idx_events_score_desc` (DESC NULLS FIRST),
 * damit der Planner ihn NICHT für einen "index-ordered scan with filter"
 * wählt. Beide index-kompatiblen Varianten (Score-Index-Walk sowie
 * ORDER BY start_date über den Datums-Index) sind auf der Micro-Instanz
 * live in den 8s-Statement-Timeout gelaufen (Code 57014), weil der
 * Planner dabei die ganze Tabelle in Index-Reihenfolge walkt und jede
 * Zeile gegen die selektiven Filter prüft. Mit gebrochener Richtung
 * nimmt er stattdessen Bitmap-Scans über die selektiven Filter
 * (bundesland/district + start_date + ilike) und macht einen billigen
 * Top-60-Sort über wenige tausend Rest-Zeilen — gemessen: Millisekunden.
 * NICHT "optimieren", ohne mit EXPLAIN auf Produktionsdaten zu messen.
 */
const SCORE_ORDER = { ascending: false, nullsFirst: false } as const;

async function fetchCandidates(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  hard: HardFilters,
  intent: SearchIntent,
): Promise<{ candidates: CandidateEvent[]; textHits: number | null }> {
  const paths: Array<Promise<CandidateEvent[]>> = [];
  /** Treffer des Text-Pfads; null, wenn er nicht lief (keine Suchbegriffe). */
  let textHits: number | null = null;

  // Pfad A: Kategorie-Treffer, zeitlich nächste zuerst
  if (intent.categories.length > 0) {
    paths.push(
      baseQuery(supabase, hard)
        .in('category', intent.categories)
        .order('event_score', SCORE_ORDER)
        .limit(CANDIDATES_PER_PATH)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .then((r: any) => takeData(r, 'path-category')),
    );
  }

  // Pfad B: Facetten-Overlap (tags / occasions / audiences / vibes) in
  // EINER Query via or(...ov...). Alle Facetten-Werte sind kebab-case
  // aus der Taxonomie-Whitelist — keine Sonderzeichen, kein Injection-
  // Risiko in der or-Syntax.
  const ovParts: string[] = [];
  if (intent.tags.length > 0) ovParts.push(`tags.ov.{${intent.tags.join(',')}}`);
  if (intent.occasions.length > 0) ovParts.push(`occasion_tags.ov.{${intent.occasions.join(',')}}`);
  if (intent.audiences.length > 0) ovParts.push(`audience.ov.{${intent.audiences.join(',')}}`);
  if (intent.vibes.length > 0) ovParts.push(`vibe.ov.{${intent.vibes.join(',')}}`);
  if (ovParts.length > 0) {
    paths.push(
      baseQuery(supabase, hard)
        .or(ovParts.join(','))
        .order('event_score', SCORE_ORDER)
        .limit(CANDIDATES_PER_PATH)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .then((r: any) => takeData(r, 'path-facets')),
    );
  }

  // Pfad C: Volltext als ilike-Klauseln INNERHALB der gefilterten Query.
  // Bewusst NICHT die search_event_ids-RPC: die cappt global auf 250 ids
  // BEVOR Orts-/Datumsfilter greifen — bei "konzert in wien" enthielt der
  // Cap dann 0 Wien-Events (Kandidaten-Pool-Overshoot; dasselbe Problem
  // hatte die alte pgvector-Route dokumentiert und in der RPC gelöst).
  // Hier drehen wir es um: harte Filter zuerst (bundesland+start_date
  // Indizes), pro Suchbegriff eine AND-verknüpfte or(ilike)-Klausel.
  // searchTerms sind via validateIntent() zeichensicher (keine %,(),{}
  // — kein Injection- oder Pattern-Risiko in or-Syntax/ilike).
  if (intent.searchTerms.length > 0) {
    let q = baseQuery(supabase, hard);
    for (const raw of intent.searchTerms.slice(0, 4)) {
      // "Techno-Party" soll "Techno Party", "Techno-Party" und "Technoparty"
      // treffen: Bindestrich und Leerzeichen im Begriff werden zum Joker.
      const term = raw.replace(/[-\s]+/g, '%');
      q = q.or(`title.ilike.%${term}%,location_name.ilike.%${term}%,category.ilike.%${term}%`);
    }
    paths.push(
      q
        .order('event_score', SCORE_ORDER)
        .limit(CANDIDATES_PER_PATH)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .then((r: any) => {
          const rows = takeData(r, 'path-text');
          textHits = rows.length;
          return rows.map(ev => ({ ...ev, _textHit: true }));
        }),
    );
  }

  // Fallback: gar kein Signal → zeitlich nächste Events im Filter-Fenster,
  // damit der User nie eine leere Seite ohne Grund sieht (der Concierge
  // ordnet das Ergebnis ein).
  if (paths.length === 0) {
    paths.push(
      baseQuery(supabase, hard)
        .order('event_score', SCORE_ORDER)
        .limit(CANDIDATES_PER_PATH)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        .then((r: any) => takeData(r, 'path-nextup')),
    );
  }

  const settled = await Promise.all(paths);
  return { candidates: settled.flat(), textHits };
}

// ────────────────────────────────────────────────────────────────────
// fn-18.6 — Aktivitäts-Pfad (poi_activities), komplett NEBEN dem
// Event-Pfad. Kein gemeinsamer Query-Builder, kein Datumsfilter (POIs
// haben kein Datum), eigene Fehlerbehandlung: ein toter Aktivitäts-Pfad
// darf die Event-Ergebnisse nie mitreißen.
// ────────────────────────────────────────────────────────────────────

interface ActivityFilters {
  /** trgm-Suchbegriff für `name`; null → Filter-only-Zweig der RPC. */
  searchTerm: string | null;
  /** Deterministischer Regen-Filter (Task-1-Feld, keine freie Tag-Deutung). */
  setting: 'indoor' | null;
  bundesland: string | null;
  gemeinde: DetectedGemeinde | null;
  tags: string[];
}

async function fetchActivityMatches(
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  supabase: SupabaseClient<any>,
  filters: ActivityFilters,
  intent: SearchIntent,
): Promise<ActivitySearchMatch[]> {
  const radiusKm = filters.gemeinde?.radiusKm ?? DEFAULT_ACTIVITY_RADIUS_KM;
  const { data, error } = await supabase.rpc('search_activities', {
    q: filters.searchTerm,
    tag_filter: filters.tags.length > 0 ? filters.tags : null,
    setting_filter: filters.setting,
    bundesland_filter: filters.bundesland,
    center_lat: filters.gemeinde?.lat ?? null,
    center_lng: filters.gemeinde?.lng ?? null,
    radius_km: filters.gemeinde ? radiusKm : null,
    max_results: ACTIVITY_SHORTLIST,
  });
  if (error) {
    console.error('[smart-search] search_activities failed:', error);
    return [];
  }

  let rows = (data ?? []) as ActivityCandidate[];

  // fn-19: 0 Treffer im Orts-Radius → einmal bundeslandweit nachfassen
  // (deterministisch, eine zusätzliche indexierte RPC nur im Leerfall).
  // Befund Eisenstadt-Date: die Naturparks lagen alle knapp außerhalb
  // des 15-km-Radius, obwohl das Bundesland 4 davon hat.
  if (rows.length === 0 && filters.gemeinde?.bundesland) {
    const { data: retryData, error: retryErr } = await supabase.rpc('search_activities', {
      q: filters.searchTerm,
      tag_filter: filters.tags.length > 0 ? filters.tags : null,
      setting_filter: filters.setting,
      bundesland_filter: filters.gemeinde.bundesland,
      center_lat: null,
      center_lng: null,
      radius_km: null,
      max_results: ACTIVITY_SHORTLIST,
    });
    if (retryErr) {
      console.error('[smart-search] search_activities bundesland-retry failed:', retryErr);
    } else {
      rows = (retryData ?? []) as ActivityCandidate[];
    }
  }

  // Sekundär-Scoring über die Description passiert HIER, auf der bereits
  // geladenen Shortlist — es gibt bewusst keinen description-Index.
  const ranked = rankActivityCandidates(
    rows, intent, filters.searchTerm, ACTIVITY_RESULT_LIMIT, radiusKm,
  );

  return ranked.map(a => ({
    id: a.id,
    slug: a.slug,
    name: a.name,
    description_short: a.description_short,
    tags: a.tags ?? [],
    setting: a.setting,
    town: a.town,
    gemeinde_slug: a.gemeinde_slug,
    bundesland: a.bundesland,
    images: (a.images as PublicActivityImage[] | null) ?? null,
    price_hint: a.price_hint,
    online_bookable: a.online_bookable,
    distance_km: a.distance_km,
    _similarity: a._similarity,
  }));
}

// ────────────────────────────────────────────────────────────────────

export async function runSmartSearch(
  rawQuery: string,
  limit: number,
  opts: SmartSearchOptions = {},
): Promise<SmartSearchPayload> {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // Anon-Key-Fallback für lokale Dev-Setups ohne Service-Key: es werden
  // ohnehin nur published+public Events gelesen, mit Anon-Key greift
  // zusätzlich RLS — strikt sicherer, nur ggf. weniger Treffer.
  const supabaseKey =
    process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) {
    throw new SmartSearchUnavailableError('Server misconfigured');
  }

  // 1. Regex-Pass: Datum, Preis, Ort (schneller deterministischer Pfad)
  const { text: intentText, filters } = parseQuery(rawQuery);

  // 1a. Entfernte Angaben: Zeitraum, Preis und Ort des Parsers fallen weg,
  //     samt ihren Signalen (aus denen die „Verstanden“-Chips entstehen).
  const drops = dropsOf(opts.without);
  if (drops.date) {
    filters.afterDate = null;
    filters.beforeDate = null;
  }
  if (drops.price) filters.maxPriceTier = null;
  if (drops.ort) filters.location = null;
  filters.keywordSignals = withoutSignals(filters.keywordSignals, drops);

  // 1b. Deterministische Aktivitäts-Signale + Gemeinde — laufen VOR dem
  //     Pfad-Gating und unabhängig vom LLM (Pflicht, Epic E9: sonst
  //     landen Aktivitäts-Queries im No-AI-Fallback doch im Event-Pfad).
  const detectedSignals = detectActivityIntent(rawQuery);
  const activitySignals = drops.setting ? { ...detectedSignals, indoor: false } : detectedSignals;
  const detectedGemeinde = drops.ort ? null : detectGemeindeInQuery(rawQuery);
  // fn-19: "umkreis 20 km" übersteuert den Default-Radius (15 km bzw.
  // City-Hub-Wert) — der User weiß besser als die Map, wie weit er fährt.
  const radiusOverride = drops.ort ? null : detectRadiusKm(rawQuery);
  const gemeinde: DetectedGemeinde | null = detectedGemeinde
    ? { ...detectedGemeinde, radiusKm: radiusOverride ?? detectedGemeinde.radiusKm }
    : null;

  // 2. Intent via LLM (ersetzt Embedding + separaten Location-Call).
  //    Primär-Anbieter laut CONCIERGE_PROVIDER, der andere als Reserve,
  //    je mit Timeout: eine hängende API darf die Suche nicht bis zum
  //    Function-Timeout blockieren — nach Ablauf degradiert die Suche in
  //    den deterministischen Volltext-Fallback (und sagt es im Signal).
  const intentKey = rawQuery.trim().toLowerCase();
  const remembered = hasDrops(drops) ? intentCache.get(intentKey) : null;
  const extracted = remembered
    ? structuredClone(remembered)
    : await extractIntent(rawQuery, intentText, {
        gemini: process.env.GEMINI_API_KEY,
        openai: process.env.OPENAI_API_KEY,
      });
  if (extracted && !remembered) intentCache.set(intentKey, structuredClone(extracted));
  let intent: SearchIntent | null = extracted?.intent ?? null;
  let intentSource: 'ai' | 'fallback' = 'ai';

  // 2b. Pfad-Gating (Epic E9). Deterministik gewinnt — gleiche Politik wie
  //     beim Ort. `activityOnly` heißt: Event-Retrieval inkl.
  //     Top-Score-Fallback wird gar nicht erst aufgerufen.
  if (intent) {
    if (activitySignals.activityOnly) {
      intent.contentTypes = ['activity'];
    } else if (activitySignals.isActivity && !intent.contentTypes.includes('activity')) {
      intent.contentTypes = [...intent.contentTypes, 'activity'];
    }
  }

  if (!intent) {
    intentSource = 'fallback';
    intent = emptySearchIntent();
    intent.contentTypes = activitySignals.activityOnly
      ? ['activity']
      : activitySignals.isActivity
        ? ['event', 'activity']
        : ['event'];
  }
  // Entfernte Angaben, die aus der Deutung kommen: Ausflugsziele und
  // einzelne Kategorien. Vor dem Text-Fallback, damit eine Anfrage, der so
  // die letzte Facette fehlt, wieder nach ihren Wörtern sucht.
  if (drops.content) intent.contentTypes = ['event'];
  if (drops.categories.size > 0) {
    intent.categories = intent.categories.filter(c => !drops.categories.has(c));
  }

  // Deterministischer Text-Fallback: die Wörter des gestrippten
  // Intent-Texts gehen als AND-verknüpfte Suchbegriffe in die
  // ilike-Suche (max 2, Auswahl in smart-fallback.ts — jedes Wort ist ein
  // Pflicht-Match, zu viele oder zu allgemeine Wörter würgen das Ergebnis).
  // Bedingung ist bewusst intentHasNoFacets() und NICHT intentIsEmpty():
  // sonst verlöre eine Event-Query mit Aktivitäts-Vokabular ("wandern in
  // tirol") ihre Suchbegriffe, nur weil contentTypes 'activity' enthält.
  if (intentHasNoFacets(intent) && intentText.length >= 3) {
    intent.searchTerms = pickFallbackTerms(intentText);
  }

  // fn-19 Phase B: Tool-Aufrufe des Chat legen den Pfad explizit fest.
  // NACH Gating/Fallback angewandt, damit weder Heuristik noch LLM das
  // Tool-Kommando überstimmen können.
  if (opts.forceContentTypes && opts.forceContentTypes.length > 0) {
    intent.contentTypes = [...opts.forceContentTypes];
  }

  if (intentSource === 'ai') {
    filters.keywordSignals.push('intent:ai');
    if (extracted) filters.keywordSignals.push(`intent:provider:${extracted.provider}`);
  } else {
    filters.keywordSignals.push('intent:fallback');
  }
  intent.categories.forEach(c => filters.keywordSignals.push(`category:${c}`));
  intent.tags.forEach(t => filters.keywordSignals.push(`tag:${t}`));
  intent.audiences.forEach(a => filters.keywordSignals.push(`audience:${a}`));
  intent.occasions.forEach(o => filters.keywordSignals.push(`occasion:${o}`));

  // Ort: Regex gewinnt (deterministisch); AI ergänzt nur bei Regex-Miss
  // (Tippfehler-Fälle) — Whitelist-Guard via resolveIntentLocation.
  if (!filters.location && !drops.ort) {
    const aiLoc = resolveIntentLocation(intent.location);
    if (aiLoc) {
      filters.location = aiLoc;
      if (aiLoc.districts) filters.keywordSignals.push(`location:district:${aiLoc.districts.join('|')}:ai`);
      if (aiLoc.bundesland) filters.keywordSignals.push(`location:bundesland:${aiLoc.bundesland}:ai`);
    }
  }

  // 3. Kandidaten holen (parallel, indexierte Queries)
  const supabase = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
  // Future-only: nie past events durchsuchen. Default = heute 00:00 Wien.
  const today = viennaDayStart(viennaToday());
  const hard: HardFilters = {
    afterIso: (filters.afterDate ?? today).toISOString(),
    beforeIso: filters.beforeDate?.toISOString() ?? null,
    districts: filters.location?.districts ?? null,
    bundesland: filters.location?.bundesland ?? null,
    priceTiers:
      filters.maxPriceTier === 'gratis' ? ['gratis']
      : filters.maxPriceTier === 'günstig' ? ['gratis', 'günstig']
      : null,
  };

  // 3b. Aktivitäts-Filter (deterministisch, LLM nur ergänzend).
  //     Bundesland: NUR kanonische IDs aus der SoT BUNDESLAND_IDS —
  //     `poi_activities.bundesland` trägt exakt diese lowercase-Werte.
  const locBundesland = filters.location?.bundesland ?? null;
  const activityBundesland: string | null =
    gemeinde?.bundesland ?? (isBundeslandId(locBundesland) ? locBundesland : null);
  const activityRestText = gemeinde?.restText ?? intentText;
  const activityFilters: ActivityFilters = {
    searchTerm: extractActivitySearchTerm(activityRestText, intent.searchTerms),
    setting: activitySignals.indoor ? 'indoor' : null,
    // Ohne Ortsbezug wäre ein reiner Bundesland-Filter zu grob nur dann,
    // wenn gar kein Bundesland erkannt wurde — dann bleibt er null.
    bundesland: gemeinde ? null : activityBundesland,
    gemeinde,
    tags: intent.tags,
  };
  const wantEvents = intent.contentTypes.includes('event');
  const wantActivities = intent.contentTypes.includes('activity');
  if (wantActivities) filters.keywordSignals.push('content:activity');
  if (gemeinde) filters.keywordSignals.push(`location:gemeinde:${gemeinde.slug}`);
  if (radiusOverride) filters.keywordSignals.push(`radius:${radiusOverride}km`);
  if (activityFilters.setting) filters.keywordSignals.push(`setting:${activityFilters.setting}`);

  // 3c. Retrieval. Beide Pfade parallel, aber JEDER nur wenn sein
  //     contentType gesetzt ist — bei ['activity'] wird fetchCandidates
  //     (inkl. Top-Score-Fallback) nachweislich nicht aufgerufen.
  let candidates: CandidateEvent[] = [];
  let textHits: number | null = null;
  let activityMatches: ActivitySearchMatch[] = [];
  try {
    const [ev, act] = await Promise.all([
      wantEvents
        ? fetchCandidates(supabase, hard, intent)
        : Promise.resolve({ candidates: [] as CandidateEvent[], textHits: null }),
      wantActivities
        ? fetchActivityMatches(supabase, activityFilters, intent)
        : Promise.resolve([] as ActivitySearchMatch[]),
    ]);
    // fn-19: Müll-/Amtstermine der Gemeinde-Kalender raus aus der
    // Freizeit-Suche ("Sperrmüll Rechnitz" war Top-Samstag-Treffer).
    candidates = ev.candidates.filter(c => !isWasteOrAdminEvent((c as { title?: string | null }).title));
    textHits = ev.textHits;
    activityMatches = act;
  } catch (e) {
    console.error('[smart-search] candidate fetch failed:', e);
    throw new SmartSearchUnavailableError('search unavailable');
  }

  // 4. Ranken, Serien zusammenfassen, Payload. `matches`/`count` bleiben
  //    event-only (alter Contract), `activityMatches` ist additiv. Das
  //    Ranking bekommt Luft (4× limit), damit nach dem Zusammenfassen von
  //    Serien noch `limit` verschiedene Karten übrig sind.
  const ranked = wantEvents
    ? collapseSeries(rankCandidates(candidates, intent, limit * 4)).slice(0, limit)
    : [];
  // Ehrliche Leere: der Text-Pfad lief für konkrete Begriffe und fand
  // nichts — dann sind alle `matches` Beifang aus Kategorie/Facetten.
  const unmatchedTerms = textHits === 0 ? [...intent.searchTerms] : [];

  return {
    query: rawQuery,
    parsed: {
      // Key heißt aus UI-Kompat-Gründen weiterhin embedded_text —
      // inhaltlich ist es der extrahierte Kern-Intent-Text.
      embedded_text: intentText,
      after_date: filters.afterDate?.toISOString() ?? null,
      before_date: filters.beforeDate?.toISOString() ?? null,
      max_price_tier: filters.maxPriceTier,
      signals: filters.keywordSignals,
      location_district: filters.location?.districts?.join(',') ?? null,
      location_bundesland: filters.location?.bundesland ?? null,
      content_types: intent.contentTypes as ContentType[],
      unmatched_terms: unmatchedTerms,
    },
    matches: ranked,
    count: ranked.length,
    activityMatches,
  };
}
